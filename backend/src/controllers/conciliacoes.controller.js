import { createHash } from "node:crypto";
import supabase from "../config/database.js";
import { resolverClienteId } from "../middlewares/permissao.middleware.js";
import {
  parseOfx,
  decodificarOfx,
  periodosDoExtrato,
  MENSAGEM_OFX_ILEGIVEL,
} from "../utils/ofx-parser.util.js";
import { aplicarFiltroPeriodo, lerMesConsulta, nomeMesAno } from "../utils/periodo.util.js";
import {
  atualizarPorIdsEmLotes,
  buscarPorIdsEmLotes,
  buscarTodasAsLinhas,
} from "../utils/paginacao.util.js";
import { executarMatching } from "../utils/conciliacao-matching.util.js";
import { ehUuid } from "../utils/uuid.util.js";
import { gerarRelatorioConciliacaoPDF, montarConteudoRelatorio } from "../services/conciliacao-relatorio.service.js";
import { sanitizarNomeArquivo } from "../utils/comum.util.js";
import { nomeBanco } from "../utils/banco-conta.util.js";

const STATUS_EXTRATO = {
  AGUARDANDO: "aguardando",
  PROCESSADO: "processado",
  ERRO: "erro",
};

const CONSTRAINT_HASH_ARQUIVO = "uq_extratos_bancarios_cliente_arquivo_hash";
const LIMITE_PADRAO_TRANSACOES = 20;
const LIMITE_MAXIMO_TRANSACOES = 100;

// O extrato guarda o código do banco (BANKID). A tela mostra o nome: `banco_nome` vem da
// mesma tabela do PDF, então tela e relatório nunca divergem. `banco` segue com o código.
function resumoExtrato({ banco, conta }) {
  return { banco, banco_nome: nomeBanco(banco), conta };
}

function valorDeQueryInformado(valor) {
  return valor !== undefined && valor !== null && String(valor).trim() !== "";
}

// Ausente usa o padrão. Presente e inválido (negativo, zero no limit, texto)
// responde 400: parseInt("-1") || 20 deixa o -1 passar e o .range fica negativo,
// e o PostgREST responde 500.
function lerPaginacaoTransacoes(query) {
  let limit = LIMITE_PADRAO_TRANSACOES;
  if (valorDeQueryInformado(query.limit)) {
    const numero = Number(query.limit);
    if (!Number.isSafeInteger(numero) || numero < 1) {
      return { erro: "limit deve ser um inteiro maior que zero" };
    }
    limit = Math.min(numero, LIMITE_MAXIMO_TRANSACOES);
  }

  let offset = 0;
  if (valorDeQueryInformado(query.offset)) {
    const numero = Number(query.offset);
    if (!Number.isSafeInteger(numero) || numero < 0) {
      return { erro: "offset deve ser um inteiro maior ou igual a zero" };
    }
    offset = numero;
  }

  if (!Number.isSafeInteger(offset + limit - 1)) {
    return { erro: "offset excede o máximo que a listagem aceita" };
  }

  return { limit, offset };
}

// integer do Postgres (int4) estoura em 2147483648 e a listagem virava 500.
const ANO_MAXIMO_CONSULTA = 2147483647;

function lerAnoConsulta(ano) {
  if (!valorDeQueryInformado(ano)) return null;
  const numero = Number(ano);
  if (!Number.isSafeInteger(numero) || numero <= 0 || numero > ANO_MAXIMO_CONSULTA) {
    return { erro: "ano deve ser um inteiro positivo" };
  }
  return { numero };
}

function erroDeArquivoDuplicado(erro) {
  if (erro?.code !== "23505") {
    return false;
  }

  return [erro.constraint, erro.message, erro.details, erro.hint]
    .filter(Boolean)
    .some((valor) => String(valor).includes(CONSTRAINT_HASH_ARQUIVO));
}

function periodoAtual() {
  const agora = new Date();
  return { mes: agora.getMonth() + 1, ano: agora.getFullYear() };
}

// criarConciliacao continua com ano > 0. O piso 2020 vale só no upload do OFX.
// Unificar as duas réguas fica de fora desta issue.
function periodoDoBody(body) {
  const mes = Number(body?.mes);
  const ano = Number(body?.ano);
  if (Number.isInteger(mes) && mes >= 1 && mes <= 12 && Number.isInteger(ano) && ano > 0) {
    return { mes, ano };
  }
  return null;
}

// Pares que seguram o lançamento (automático ou provável) em conciliações do cliente com
// o status dado. `sem_par` não segura: o lançamento ali não casou com nada.
// Consulta só os ids pedidos, em lotes: a lista vai na URL (centenas de UUIDs estouram o
// limite) e o PostgREST corta em 1000 linhas sem avisar. Devolve { data } ou { error }.
const LOTE_CONSULTA_LANCAMENTOS = 100;

async function buscarParesQueSeguramLancamento(clienteId, status, lancamentoIds) {
  const pares = [];
  for (let i = 0; i < lancamentoIds.length; i += LOTE_CONSULTA_LANCAMENTOS) {
    const { data, error } = await supabase
      .from("pares_conciliacao")
      .select("lancamento_id, conciliacoes!inner(cliente_id, status, mes, ano)")
      .eq("conciliacoes.cliente_id", clienteId)
      .eq("conciliacoes.status", status)
      .in("confianca", ["automatico", "provavel"])
      .in("lancamento_id", lancamentoIds.slice(i, i + LOTE_CONSULTA_LANCAMENTOS));
    if (error) return { error };
    pares.push(...(data ?? []));
  }
  return { data: pares };
}

// Piso do upload, decidido em 2026-10-30: ano anterior a 2020 é fora de faixa.
// O teto é o mesmo de erroPeriodoConsulta — o DTPOSTED do OFX também tem 4 dígitos.
const ANO_MINIMO_EXTRATO = 2020;
const ANO_MAXIMO_EXTRATO = 9999;

function valorInformado(valor) {
  return valor !== undefined && valor !== null && String(valor).trim() !== "";
}

function inteiroNaFaixa(valor, minimo, maximo) {
  const numero = Number(valor);
  return Number.isInteger(numero) && numero >= minimo && numero <= maximo ? numero : null;
}

// Sem mes e sem ano o período sai de inferirMesAno (mês+ano com mais transações).
// Com qualquer um dos dois, os dois são obrigatórios e válidos. Fora de faixa
// devolve 400 por campo e não cai na inferência.
function validarPeriodoExtrato(body) {
  const mesInformado = valorInformado(body?.mes);
  const anoInformado = valorInformado(body?.ano);
  if (!mesInformado && !anoInformado) {
    return { periodo: null };
  }

  const campos = {};
  let mes = null;
  let ano = null;

  if (!mesInformado) {
    campos.mes = "mes é obrigatório quando ano é informado";
  } else {
    mes = inteiroNaFaixa(body.mes, 1, 12);
    if (mes === null) campos.mes = "mes deve ser um inteiro entre 1 e 12";
  }

  if (!anoInformado) {
    campos.ano = "ano é obrigatório quando mes é informado";
  } else {
    ano = inteiroNaFaixa(body.ano, ANO_MINIMO_EXTRATO, ANO_MAXIMO_EXTRATO);
    if (ano === null) campos.ano = "ano deve ser um inteiro entre 2020 e 9999";
  }

  if (Object.keys(campos).length > 0) {
    return { campos };
  }
  return { periodo: { mes, ano } };
}

function responderCamposInvalidos(res, campos) {
  return res.status(400).json({ erro: Object.values(campos).join("; "), campos });
}

// O texto vai direto para a tela (FRONT-CONC-1, #770): diz de que mês é o
// arquivo, qual período está selecionado e o que fazer. A tela põe antes
// "O arquivo <nome> não foi importado.".
// Arquivo de mais de um mês lista os meses com a quantidade e o critério
// (mês da maioria; no empate, o primeiro do arquivo), decisão de 2026-10-30.
function mensagemPeriodoRecusado(resumo, informado) {
  const doArquivo = nomeMesAno(resumo.mes, resumo.ano);
  const partes = [
    `Este extrato é de ${doArquivo}, mas o período selecionado é ${nomeMesAno(informado.mes, informado.ano)}.`,
  ];

  if (resumo.meses.length > 1) {
    const lista = resumo.meses
      .map((item) => `${nomeMesAno(item.mes, item.ano)}: ${item.quantidade}`)
      .join(", ");
    const criterio = resumo.empate
      ? "e, como há empate, vale o primeiro mês do arquivo"
      : "e vale o mês com mais transações";
    partes.push(`O arquivo tem transações de mais de um mês (${lista}) ${criterio}.`);
  }

  if (periodoArquivoAceito(resumo)) {
    partes.push(`Mude o período para ${doArquivo} e envie o arquivo de novo.`);
  } else {
    partes.push(`Só são aceitos extratos a partir de ${ANO_MINIMO_EXTRATO}.`);
  }
  return partes.join(" ");
}

// O período do arquivo só vira atalho na tela se o upload naquele período passaria.
function periodoArquivoAceito(resumo) {
  return resumo.ano >= ANO_MINIMO_EXTRATO && resumo.ano <= ANO_MAXIMO_EXTRATO;
}

// FITIDs do arquivo que já existem para o mesmo cliente, banco e conta (o FITID só é único
// dentro da conta; banco e conta vão normalizados, ver ofx-parser.util.js). Em lotes: a lista
// vai na URL. É a checagem que gera a resposta amigável; quem garante a unicidade com uploads
// simultâneos é o índice único da migration 106 (tratado no insert).
// shortcut: extrato sem ACCTID não entra no índice, só nesta checagem.
const LOTE_CONSULTA_FITID = 100;

async function buscarFitidsJaImportados(clienteId, bancoChave, contaChave, fitids) {
  const existentes = new Set();
  for (let i = 0; i < fitids.length; i += LOTE_CONSULTA_FITID) {
    let query = supabase
      .from("transacoes_extrato")
      .select("id_banco")
      .eq("cliente_id", clienteId)
      .eq("banco_chave", bancoChave)
      .in("id_banco", fitids.slice(i, i + LOTE_CONSULTA_FITID));
    query = contaChave == null ? query.is("conta_chave", null) : query.eq("conta_chave", contaChave);

    const { data, error } = await query;
    if (error) return { error };
    for (const linha of data ?? []) existentes.add(linha.id_banco);
  }
  return { existentes };
}

export async function criarConciliacaoExtrato(req, res) {
  const clienteId = resolverClienteId(req);
  if (!clienteId) {
    return res.status(400).json({ erro: "cliente_id é obrigatório" });
  }

  if (!req.file) {
    return res.status(400).json({ erro: "Arquivo OFX é obrigatório (campo 'arquivo')" });
  }

  const periodoValidado = validarPeriodoExtrato(req.body);
  if (periodoValidado.campos) {
    return responderCamposInvalidos(res, periodoValidado.campos);
  }
  const periodoInformado = periodoValidado.periodo;

  const arquivoHash = createHash("sha256").update(req.file.buffer).digest("hex");

  // Registro criado antes do parsing para que uma falha de parsing tenha
  // onde ser marcada (status='erro'). banco/mes/ano são placeholders aqui —
  // sobrescritos no update final quando o parsing tem sucesso.
  const { data: extrato, error: erroInsercao } = await supabase
    .from("extratos_bancarios")
    .insert({
      cliente_id: clienteId,
      banco: "pendente",
      conta: null,
      mes: periodoInformado?.mes ?? periodoAtual().mes,
      ano: periodoInformado?.ano ?? periodoAtual().ano,
      arquivo_nome: req.file.originalname,
      arquivo_hash: arquivoHash,
      status: STATUS_EXTRATO.AGUARDANDO,
      criado_por: req.usuario.id,
    })
    .select()
    .single();

  if (erroInsercao) {
    if (erroDeArquivoDuplicado(erroInsercao)) {
      return res.status(409).json({ erro: "Este arquivo OFX já foi importado para este cliente" });
    }

    console.error("[conciliacoes.controller] Erro ao criar registro de extrato:", erroInsercao.message);
    return res.status(500).json({ erro: "Erro ao registrar extrato bancário" });
  }

  let parsed;
  try {
    parsed = parseOfx(decodificarOfx(req.file.buffer));
  } catch (erroParsing) {
    console.error("[conciliacoes.controller] Erro ao parsear OFX:", erroParsing.message);
    await supabase
      .from("extratos_bancarios")
      .update({ status: STATUS_EXTRATO.ERRO, arquivo_hash: null })
      .eq("id", extrato.id);
    // `erro` é a frase para a tela (em português, sem nome de tag do OFX);
    // `detalhe` mantém o motivo técnico do parser, para suporte e log.
    return res.status(422).json({
      erro: erroParsing.mensagemUsuario ?? MENSAGEM_OFX_ILEGIVEL,
      detalhe: erroParsing.message,
    });
  }

  const periodoArquivo = periodosDoExtrato(parsed.transacoes);
  if (
    periodoInformado &&
    (periodoInformado.mes !== periodoArquivo.mes || periodoInformado.ano !== periodoArquivo.ano)
  ) {
    const { error: erroRecusa } = await supabase
      .from("extratos_bancarios")
      .update({ status: STATUS_EXTRATO.ERRO, arquivo_hash: null })
      .eq("id", extrato.id);

    if (erroRecusa) {
      console.error(
        "[conciliacoes.controller] Erro ao marcar extrato recusado por período:",
        erroRecusa.message,
      );
      return res.status(500).json({ erro: "Erro ao registrar recusa do período do extrato" });
    }

    return res.status(400).json({
      erro: mensagemPeriodoRecusado(periodoArquivo, periodoInformado),
      campos: {
        mes: "não corresponde às datas do extrato",
        ano: "não corresponde às datas do extrato",
      },
      // Estruturado para a tela oferecer "Ir para <mês>/<ano>" sem ler o texto.
      // Ausente quando o período do arquivo também seria recusado (ano < 2020).
      ...(periodoArquivoAceito(periodoArquivo)
        ? { periodo_arquivo: { mes: periodoArquivo.mes, ano: periodoArquivo.ano } }
        : {}),
    });
  }

  const { mes, ano } = periodoInformado ?? periodoArquivo;

  // Extratos com períodos que se sobrepõem repetem linhas: só entram as que ainda não existem.
  const fitidsDoArquivo = parsed.transacoes.map((t) => t.id_banco).filter(Boolean);
  const { existentes: fitidsJaImportados, error: erroFitids } = await buscarFitidsJaImportados(
    clienteId,
    parsed.banco_chave,
    parsed.conta_chave,
    fitidsDoArquivo,
  );

  if (erroFitids) {
    console.error("[conciliacoes.controller] Erro ao verificar FITIDs já importados:", erroFitids.message);
    await supabase
      .from("extratos_bancarios")
      .update({ status: STATUS_EXTRATO.ERRO, arquivo_hash: null })
      .eq("id", extrato.id);
    return res.status(500).json({ erro: "Erro ao verificar transações já importadas" });
  }

  const transacoesNovas = parsed.transacoes.filter((t) => !t.id_banco || !fitidsJaImportados.has(t.id_banco));
  const ignoradasJaImportadas = parsed.transacoes.length - transacoesNovas.length;

  if (transacoesNovas.length === 0) {
    await supabase
      .from("extratos_bancarios")
      .update({ status: STATUS_EXTRATO.ERRO, arquivo_hash: null })
      .eq("id", extrato.id);
    return res.status(409).json({
      erro: "Todas as transações deste arquivo já foram importadas em outro extrato desta mesma conta.",
      ignoradas: { ja_importadas: ignoradasJaImportadas, valor_zero: parsed.ignoradas_valor_zero },
    });
  }

  const transacoesParaInserir = transacoesNovas.map((transacao) => ({
    extrato_id: extrato.id,
    cliente_id: clienteId,
    banco_chave: parsed.banco_chave,
    conta_chave: parsed.conta_chave,
    ...transacao,
  }));

  const { error: erroTransacoes } = await supabase
    .from("transacoes_extrato")
    .insert(transacoesParaInserir);

  if (erroTransacoes) {
    console.error("[conciliacoes.controller] Erro ao inserir transações:", erroTransacoes.message);
    await supabase
      .from("extratos_bancarios")
      .update({ status: STATUS_EXTRATO.ERRO, arquivo_hash: null })
      .eq("id", extrato.id);
    // 23505 = violação do índice único (migration 106): outro upload gravou o mesmo FITID
    // entre a checagem acima e este insert. O insert é um comando só, então nada foi gravado.
    if (erroTransacoes.code === "23505") {
      return res.status(409).json({
        erro: "Algumas transações deste arquivo foram importadas em outro extrato desta mesma conta ao mesmo tempo. Envie o arquivo de novo.",
      });
    }
    return res.status(500).json({ erro: "Erro ao salvar transações do extrato" });
  }

  const { error: erroAtualizacao } = await supabase
    .from("extratos_bancarios")
    .update({
      status: STATUS_EXTRATO.PROCESSADO,
      processado_em: new Date().toISOString(),
      banco: parsed.banco,
      conta: parsed.conta,
      mes,
      ano,
    })
    .eq("id", extrato.id);

  if (erroAtualizacao) {
    console.error(
      "[conciliacoes.controller] Erro ao atualizar extrato como processado:",
      erroAtualizacao.message,
    );
    // Marca como erro em vez de deixar o extrato preso em 'aguardando'. As transações são
    // apagadas junto: com o índice único (migration 106) elas bloqueariam o reenvio do arquivo.
    await supabase.from("transacoes_extrato").delete().eq("extrato_id", extrato.id);
    await supabase
      .from("extratos_bancarios")
      .update({ status: STATUS_EXTRATO.ERRO, arquivo_hash: null })
      .eq("id", extrato.id);
    return res.status(500).json({ erro: "Erro ao finalizar processamento do extrato" });
  }

  return res.status(201).json({
    extrato_id: extrato.id,
    total_transacoes: transacoesParaInserir.length,
    // Linhas do arquivo que não entraram: já existiam em outro extrato (mesmo FITID) ou têm valor 0.
    ignoradas: { ja_importadas: ignoradasJaImportadas, valor_zero: parsed.ignoradas_valor_zero },
    ...resumoExtrato(parsed),
    mes,
    ano,
  });
}

export async function listarTransacoesExtrato(req, res) {
  const clienteId = resolverClienteId(req);
  if (!clienteId) {
    return res.status(400).json({ erro: "cliente_id é obrigatório" });
  }

  const paginacao = lerPaginacaoTransacoes(req.query);
  if (paginacao.erro) {
    return res.status(400).json({ erro: paginacao.erro });
  }
  const { limit, offset } = paginacao;

  const { id } = req.params;

  const { data: extrato, error: erroBusca } = await supabase
    .from("extratos_bancarios")
    .select("id, cliente_id")
    .eq("id", id)
    .maybeSingle();

  if (erroBusca) {
    console.error("[conciliacoes.controller] Erro ao buscar extrato:", erroBusca.message);
    return res.status(500).json({ erro: "Erro ao buscar extrato bancário" });
  }

  // Isolamento multi-tenant: 404 nunca 403
  if (!extrato || extrato.cliente_id !== clienteId) {
    return res.status(404).json({ erro: "Extrato bancário não encontrado" });
  }

  const { data, error, count } = await supabase
    .from("transacoes_extrato")
    .select("*", { count: "exact" })
    .eq("extrato_id", id)
    .order("data_lancamento", { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) {
    if (error.message === "Requested range not satisfiable") {
      return res.status(200).json({ data: [], total: count ?? 0, limit, offset });
    }
    console.error("[conciliacoes.controller] Erro ao listar transações:", error.message);
    return res.status(500).json({ erro: "Erro ao listar transações do extrato" });
  }

  return res.status(200).json({ data, total: count, limit, offset });
}

// Recupera o extrato processado mais recente do cliente/período, com a
// conciliação que já o usou (ou `conciliacao: null` se está livre) — permite à
// tela restaurar o extrato após F5, troca de mês/ano ou volta da revisão, e
// distinguir "nenhum extrato" de "extrato já conciliado".
export async function buscarExtratoAtual(req, res) {
  const clienteId = resolverClienteId(req);
  if (!clienteId) {
    return res.status(400).json({ erro: "cliente_id é obrigatório" });
  }

  const mes = Number(req.query.mes);
  const ano = Number(req.query.ano);
  if (
    !Number.isInteger(mes) ||
    mes < 1 ||
    mes > 12 ||
    !Number.isSafeInteger(ano) ||
    ano <= 0 ||
    ano > ANO_MAXIMO_CONSULTA
  ) {
    return res.status(400).json({ erro: "mes e ano são obrigatórios e devem ser válidos" });
  }

  const { data: extratos, error: erroExtrato } = await supabase
    .from("extratos_bancarios")
    .select("id, banco, conta, criado_em")
    .eq("cliente_id", clienteId)
    .eq("mes", mes)
    .eq("ano", ano)
    .eq("status", STATUS_EXTRATO.PROCESSADO)
    .order("criado_em", { ascending: false })
    .limit(1);

  if (erroExtrato) {
    console.error("[conciliacoes.controller] Erro ao buscar extrato do período:", erroExtrato.message);
    return res.status(500).json({ erro: "Erro ao buscar extrato bancário do período" });
  }

  const extrato = extratos?.[0];
  if (!extrato) {
    return res.status(200).json({ extrato: null });
  }

  // Conciliação já iniciada com este extrato (em andamento OU concluída). O
  // extrato volta com ela em `conciliacao`, e não como `extrato: null`: o null
  // misturava "nunca enviado" com "já conciliado", e a tela dizia "Nenhum
  // extrato enviado" ao lado da sessão concluída (FRONT-CONC-1, #770). A tela
  // não oferece "Nova conciliação" quando `conciliacao` vem preenchida, e
  // criarConciliacao segue recusando a segunda sessão do extrato com 409.
  // Não filtra por status: só 'em_andamento' deixava o extrato concluído
  // parecer livre (extratos_bancarios.status não muda ao concluir).
  const { data: conciliacoesExistentes, error: erroConciliacao } = await supabase
    .from("conciliacoes")
    .select("id, status, criado_em")
    .eq("extrato_id", extrato.id)
    .order("criado_em", { ascending: false })
    .limit(1);

  if (erroConciliacao) {
    console.error(
      "[conciliacoes.controller] Erro ao verificar conciliação existente do extrato:",
      erroConciliacao.message,
    );
    return res.status(500).json({ erro: "Erro ao buscar extrato bancário do período" });
  }

  const conciliacao = conciliacoesExistentes?.[0] ?? null;

  const { data: transacoes, error: erroTransacoes } = await buscarTodasAsLinhas(() =>
    supabase
      .from("transacoes_extrato")
      .select("id")
      .eq("extrato_id", extrato.id)
      .order("id", { ascending: true }),
  );

  if (erroTransacoes) {
    console.error(
      "[conciliacoes.controller] Erro ao contar transações do extrato:",
      erroTransacoes.message,
    );
    return res.status(500).json({ erro: "Erro ao buscar extrato bancário do período" });
  }

  return res.status(200).json({
    extrato: {
      extrato_id: extrato.id,
      ...resumoExtrato(extrato),
      total_transacoes: transacoes?.length ?? 0,
      enviado_em: extrato.criado_em,
      conciliacao: conciliacao
        ? { id: conciliacao.id, status: conciliacao.status, criado_em: conciliacao.criado_em }
        : null,
    },
  });
}

function periodoObrigatorioDoBody(body) {
  const mes = Number(body?.mes);
  const ano = Number(body?.ano);
  if (Number.isInteger(mes) && mes >= 1 && mes <= 12 && Number.isInteger(ano)) {
    return { mes, ano };
  }
  return null;
}

export async function criarConciliacao(req, res) {
  const clienteId = resolverClienteId(req);
  if (!clienteId) {
    return res.status(400).json({ erro: "cliente_id é obrigatório" });
  }

  const { extrato_id: extratoId } = req.body ?? {};
  if (!extratoId) {
    return res.status(400).json({ erro: "extrato_id é obrigatório" });
  }

  if (!ehUuid(extratoId)) {
    return res.status(400).json({ erro: "extrato_id deve ser um UUID válido" });
  }

  const periodo = periodoDoBody(req.body);
  if (!periodo) {
    return res.status(400).json({ erro: "mes e ano são obrigatórios e devem ser válidos" });
  }
  const { mes, ano } = periodo;

  const { data: extrato, error: erroExtrato } = await supabase
    .from("extratos_bancarios")
    .select("id, cliente_id, status, mes, ano")
    .eq("id", extratoId)
    .maybeSingle();

  if (erroExtrato) {
    console.error("[conciliacoes.controller] Erro ao buscar extrato:", erroExtrato.message);
    return res.status(500).json({ erro: "Erro ao buscar extrato bancário" });
  }

  // Isolamento multi-tenant: 404 nunca 403
  if (!extrato || extrato.cliente_id !== clienteId) {
    return res.status(404).json({ erro: "Extrato bancário não encontrado" });
  }

  if (extrato.status !== STATUS_EXTRATO.PROCESSADO) {
    return res.status(409).json({ erro: "Extrato bancário ainda não foi processado com sucesso" });
  }

  if (extrato.mes !== mes || extrato.ano !== ano) {
    return res.status(400).json({
      erro: "mes/ano informados não correspondem ao período do extrato",
    });
  }

  // Bloqueia por QUALQUER conciliação já associada ao extrato — em_andamento
  // (evita duas sessões concorrentes) ou concluida (evita reprocessar via
  // executarMatching as mesmas transacoes_extrato já conciliadas e duplicar
  // pares/totais; extratos_bancarios.status não muda ao concluir, então só
  // filtrar por 'em_andamento' deixava essa segunda sessão passar).
  const { data: conciliacoesExistentes, error: erroConciliacoesExistentes } = await supabase
    .from("conciliacoes")
    .select("id")
    .eq("extrato_id", extratoId)
    .limit(1);

  if (erroConciliacoesExistentes) {
    console.error(
      "[conciliacoes.controller] Erro ao verificar conciliações existentes:",
      erroConciliacoesExistentes.message,
    );
    return res.status(500).json({ erro: "Erro ao verificar conciliações existentes" });
  }

  if (conciliacoesExistentes?.length) {
    return res.status(409).json({ erro: "Este extrato já tem uma conciliação associada (em andamento ou concluída)" });
  }

  // Itens já conciliados (conciliado=true, marcados em concluirConciliacao)
  // ficam fora do matching — senão seriam casados de novo em outra conciliação.
  const { data: transacoes, error: erroTransacoes } = await buscarTodasAsLinhas(() =>
    supabase
      .from("transacoes_extrato")
      .select("*")
      .eq("extrato_id", extratoId)
      .eq("conciliado", false)
      .order("id", { ascending: true }),
  );

  if (erroTransacoes) {
    console.error("[conciliacoes.controller] Erro ao buscar transações do extrato:", erroTransacoes.message);
    return res.status(500).json({ erro: "Erro ao buscar transações do extrato" });
  }

  const { data: lancamentos, error: erroLancamentos } = await buscarTodasAsLinhas(() =>
    aplicarFiltroPeriodo(
      supabase
        .from("lancamentos_contabeis")
        .select("*")
        .eq("cliente_id", clienteId)
        .eq("conciliado", false)
        .order("id", { ascending: true }),
      "data_lancamento",
      mes,
      ano,
    ),
  );

  if (erroLancamentos) {
    console.error("[conciliacoes.controller] Erro ao buscar lançamentos contábeis:", erroLancamentos.message);
    return res.status(500).json({ erro: "Erro ao buscar lançamentos contábeis" });
  }

  // `conciliado` só vira true em concluirConciliacao, então um lançamento que já tem par
  // numa conciliação em andamento (de outro extrato) ainda aparece como livre acima.
  // Fica fora do matching, senão duas sessões abertas casariam o mesmo lançamento.
  const { data: paresEmAndamento, error: erroParesEmAndamento } = await buscarParesQueSeguramLancamento(
    clienteId,
    "em_andamento",
    (lancamentos ?? []).map((l) => l.id),
  );

  if (erroParesEmAndamento) {
    console.error(
      "[conciliacoes.controller] Erro ao buscar lançamentos em outras conciliações:",
      erroParesEmAndamento.message,
    );
    return res.status(500).json({ erro: "Erro ao buscar lançamentos de outras conciliações" });
  }

  const idsEmOutraConciliacao = new Set((paresEmAndamento ?? []).map((p) => p.lancamento_id).filter(Boolean));
  const lancamentosLivres = (lancamentos ?? []).filter((l) => !idsEmOutraConciliacao.has(l.id));
  const lancamentosEmOutraConciliacao = (lancamentos ?? []).length - lancamentosLivres.length;

  const transacoesEncontradas = transacoes ?? [];
  const lancamentosEncontrados = lancamentosLivres;
  const pares = executarMatching(transacoesEncontradas, lancamentosEncontrados);

  const totalAutomaticos = pares.filter((p) => p.confianca === "automatico").length;
  const totalProvaveis = pares.filter((p) => p.confianca === "provavel").length;
  const totalSemPar = pares.filter((p) => p.confianca === "sem_par").length;
  // total_pendentes conta só TRANSAÇÕES ainda sem conciliação, para que
  // total_conciliadas + total_pendentes = total_transacoes. Lançamentos internos
  // sem transação não entram (senão "pendentes" mistura as duas origens).
  const totalTransacoesSemPar = pares.filter((p) => p.confianca === "sem_par" && p.transacao_id).length;

  const { data: conciliacao, error: erroConciliacao } = await supabase
    .from("conciliacoes")
    .insert({
      cliente_id: clienteId,
      extrato_id: extratoId,
      mes,
      ano,
      status: "em_andamento",
      total_transacoes: transacoesEncontradas.length,
      total_conciliadas: totalAutomaticos,
      total_pendentes: totalProvaveis + totalTransacoesSemPar,
      criado_por: req.usuario.id,
    })
    .select()
    .single();

  if (erroConciliacao) {
    console.error("[conciliacoes.controller] Erro ao criar conciliação:", erroConciliacao.message);
    return res.status(500).json({ erro: "Erro ao criar conciliação" });
  }

  if (pares.length > 0) {
    const { error: erroPares } = await supabase
      .from("pares_conciliacao")
      .insert(pares.map((par) => ({ conciliacao_id: conciliacao.id, ...par })));

    if (erroPares) {
      console.error("[conciliacoes.controller] Erro ao salvar pares de conciliação:", erroPares.message);
      // A conciliação foi criada mas ficaria sem nenhum par e com totais incoerentes —
      // remove o registro em vez de deixá-lo órfão (não há status 'erro' para conciliacoes).
      await supabase.from("conciliacoes").delete().eq("id", conciliacao.id);
      // 23505 = índice único da migration 107: outra conciliação gravou, neste instante, o par de
      // algum destes lançamentos. O insert é um comando só, então nenhum par foi gravado.
      if (erroPares.code === "23505") {
        return res.status(409).json({
          erro: "Algum lançamento do período foi conciliado por outra conciliação ao mesmo tempo. Tente criar de novo.",
        });
      }
      return res.status(500).json({ erro: "Erro ao salvar pares de conciliação" });
    }
  }

  return res.status(201).json({
    conciliacao_id: conciliacao.id,
    total_transacoes: transacoesEncontradas.length,
    automaticos: totalAutomaticos,
    provaveis: totalProvaveis,
    sem_par: totalSemPar,
    // Lançamentos do período que já estão numa conciliação em andamento de outro extrato e
    // por isso não entraram nesta (um lançamento só pode casar com uma linha de extrato).
    lancamentos_em_outra_conciliacao: lancamentosEmOutraConciliacao,
  });
}

export async function listarConciliacoes(req, res) {
  const clienteId = resolverClienteId(req);
  if (!clienteId) {
    return res.status(400).json({ erro: "cliente_id é obrigatório" });
  }

  const mesLido = lerMesConsulta(req.query.mes);
  if (mesLido?.erro) {
    return res.status(400).json({ erro: mesLido.erro });
  }
  const anoLido = lerAnoConsulta(req.query.ano);
  if (anoLido?.erro) {
    return res.status(400).json({ erro: anoLido.erro });
  }

  const { data: conciliacoes, error } = await buscarTodasAsLinhas(() => {
    let query = supabase
      .from("conciliacoes")
      .select("id, mes, ano, status, total_transacoes, total_conciliadas, total_pendentes, criado_em, extrato_id")
      .eq("cliente_id", clienteId)
      .order("criado_em", { ascending: false })
      .order("id", { ascending: true });

    if (mesLido?.numero) query = query.eq("mes", mesLido.numero);
    if (anoLido?.numero) query = query.eq("ano", anoLido.numero);
    return query;
  });

  if (error) {
    console.error("[conciliacoes.controller] Erro ao listar conciliações:", error.message);
    return res.status(500).json({ erro: "Erro ao listar conciliações" });
  }

  const sessoes = conciliacoes ?? [];
  const extratoIds = [...new Set(sessoes.map((sessao) => sessao.extrato_id).filter(Boolean))];

  let extratosPorId = {};
  if (extratoIds.length > 0) {
    const { data: extratos, error: erroExtratos } = await buscarPorIdsEmLotes(extratoIds, (ids) =>
      supabase.from("extratos_bancarios").select("id, banco, conta").in("id", ids),
    );

    if (erroExtratos) {
      console.error(
        "[conciliacoes.controller] Erro ao buscar extratos das conciliações:",
        erroExtratos.message,
      );
      return res.status(500).json({ erro: "Erro ao listar conciliações" });
    }

    extratosPorId = Object.fromEntries((extratos ?? []).map((extrato) => [extrato.id, extrato]));
  }

  return res.status(200).json(
    sessoes.map(({ extrato_id: extratoId, ...sessao }) => ({
      ...sessao,
      extrato: extratosPorId[extratoId] ? resumoExtrato(extratosPorId[extratoId]) : null,
    })),
  );
}

export async function buscarConciliacao(req, res) {
  const clienteId = resolverClienteId(req);
  if (!clienteId) {
    return res.status(400).json({ erro: "cliente_id é obrigatório" });
  }

  const { id } = req.params;

  const { conciliacao, erro: erroConciliacao } = await buscarConciliacaoDoCliente(id, clienteId);
  if (erroConciliacao) {
    return res.status(erroConciliacao.status).json(erroConciliacao.body);
  }

  const [paresResultado, extratoResultado] = await Promise.all([
    buscarTodasAsLinhas(() =>
      supabase
        .from("pares_conciliacao")
        .select("id, transacao_id, lancamento_id, confianca, confirmado_por, confirmado_em")
        .eq("conciliacao_id", id)
        .order("id", { ascending: true }),
    ),
    conciliacao.extrato_id
      ? supabase.from("extratos_bancarios").select("banco, conta").eq("id", conciliacao.extrato_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (paresResultado.error) {
    console.error("[conciliacoes.controller] Erro ao buscar pares da conciliação:", paresResultado.error.message);
    return res.status(500).json({ erro: "Erro ao buscar pares da conciliação" });
  }

  if (extratoResultado.error) {
    console.error("[conciliacoes.controller] Erro ao buscar extrato da conciliação:", extratoResultado.error.message);
    return res.status(500).json({ erro: "Erro ao buscar extrato da conciliação" });
  }

  const paresTodos = paresResultado.data ?? [];
  const transacaoIds = [...new Set(paresTodos.map((par) => par.transacao_id).filter(Boolean))];
  const lancamentoIds = [...new Set(paresTodos.map((par) => par.lancamento_id).filter(Boolean))];

  const [transacoesResultado, lancamentosResultado] = await Promise.all([
    buscarPorIdsEmLotes(transacaoIds, (ids) =>
      supabase.from("transacoes_extrato").select("*").in("id", ids),
    ),
    buscarPorIdsEmLotes(lancamentoIds, (ids) =>
      supabase.from("lancamentos_contabeis").select("*").in("id", ids),
    ),
  ]);

  if (transacoesResultado.error) {
    console.error(
      "[conciliacoes.controller] Erro ao buscar transações dos pares:",
      transacoesResultado.error.message,
    );
    return res.status(500).json({ erro: "Erro ao buscar transações da conciliação" });
  }

  if (lancamentosResultado.error) {
    console.error(
      "[conciliacoes.controller] Erro ao buscar lançamentos dos pares:",
      lancamentosResultado.error.message,
    );
    return res.status(500).json({ erro: "Erro ao buscar lançamentos da conciliação" });
  }

  const transacoesPorId = Object.fromEntries((transacoesResultado.data ?? []).map((t) => [t.id, t]));
  const lancamentosPorId = Object.fromEntries((lancamentosResultado.data ?? []).map((l) => [l.id, l]));

  const paresAgrupados = { automatico: [], provavel: [], sem_par: [] };
  for (const par of paresTodos) {
    const base = {
      id: par.id,
      transacao: par.transacao_id ? transacoesPorId[par.transacao_id] ?? null : null,
      lancamento: par.lancamento_id ? lancamentosPorId[par.lancamento_id] ?? null : null,
    };
    // Confirmar um provável não muda a confianca — só seta confirmado_em. O
    // cliente precisa do confirmado_em para distinguir pendente de já decidido
    // ao recarregar a sessão (rejeitados já viram 'sem_par' no próprio registro).
    paresAgrupados[par.confianca].push(
      par.confianca === "provavel"
        ? { ...base, confirmado_por: par.confirmado_por, confirmado_em: par.confirmado_em }
        : base,
    );
  }

  return res.status(200).json({
    id: conciliacao.id,
    status: conciliacao.status,
    mes: conciliacao.mes,
    ano: conciliacao.ano,
    extrato: extratoResultado.data ? resumoExtrato(extratoResultado.data) : null,
    total_transacoes: conciliacao.total_transacoes,
    total_conciliadas: conciliacao.total_conciliadas,
    total_pendentes: conciliacao.total_pendentes,
    pares: paresAgrupados,
  });
}

// Busca a conciliação por id e garante que pertence ao cliente autenticado.
// Retorna { conciliacao } em caso de sucesso, ou { erro: { status, body } }
// pronto para ser respondido diretamente pelo controller chamador.
async function buscarConciliacaoDoCliente(id, clienteId) {
  const { data: conciliacao, error } = await supabase
    .from("conciliacoes")
    .select("id, cliente_id, extrato_id, mes, ano, status, total_transacoes, total_conciliadas, total_pendentes")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    console.error("[conciliacoes.controller] Erro ao buscar conciliação:", error.message);
    return { erro: { status: 500, body: { erro: "Erro ao buscar conciliação" } } };
  }

  // Não vaza a existência de conciliações de outros clientes: 404 tanto para
  // "não existe" quanto para "existe mas é de outro cliente".
  if (!conciliacao || conciliacao.cliente_id !== clienteId) {
    return { erro: { status: 404, body: { erro: "Conciliação não encontrada" } } };
  }

  return { conciliacao };
}

async function buscarParDaConciliacao(pareId, conciliacaoId) {
  const { data: par, error } = await supabase
    .from("pares_conciliacao")
    .select("id, conciliacao_id, transacao_id, lancamento_id, confianca, confirmado_em")
    .eq("id", pareId)
    .eq("conciliacao_id", conciliacaoId)
    .maybeSingle();

  if (error) {
    console.error("[conciliacoes.controller] Erro ao buscar par de conciliação:", error.message);
    return { erro: { status: 500, body: { erro: "Erro ao buscar par de conciliação" } } };
  }

  if (!par) {
    return { erro: { status: 404, body: { erro: "Par de conciliação não encontrado" } } };
  }

  return { par };
}

export async function confirmarPar(req, res) {
  const clienteId = resolverClienteId(req);
  if (!clienteId) {
    return res.status(400).json({ erro: "cliente_id é obrigatório" });
  }

  const { id, pareId } = req.params;

  const { conciliacao, erro: erroConciliacao } = await buscarConciliacaoDoCliente(id, clienteId);
  if (erroConciliacao) {
    return res.status(erroConciliacao.status).json(erroConciliacao.body);
  }

  const { par, erro: erroPar } = await buscarParDaConciliacao(pareId, id);
  if (erroPar) {
    return res.status(erroPar.status).json(erroPar.body);
  }

  if (par.confianca !== "provavel" || par.confirmado_em) {
    return res.status(409).json({ erro: "Par não está disponível para confirmação" });
  }

  // Decisão + recálculo dos totais numa transação só (migration 105): de dois pedidos
  // simultâneos sobre o mesmo par o banco deixa um passar e o outro volta `false` (409).
  const { data: confirmou, error: erroConfirmar } = await supabase.rpc("confirmar_par_conciliacao", {
    p_conciliacao_id: id,
    p_par_id: pareId,
    p_usuario_id: req.usuario.id,
  });

  if (erroConfirmar) {
    console.error("[conciliacoes.controller] Erro ao confirmar par:", erroConfirmar.message);
    return res.status(500).json({ erro: "Erro ao confirmar par de conciliação" });
  }

  if (!confirmou) {
    return res.status(409).json({ erro: "Par não está disponível para confirmação" });
  }

  return res.status(200).json({
    id: pareId,
    confianca: par.confianca,
    confirmado_por: req.usuario.id,
  });
}

export async function rejeitarPar(req, res) {
  const clienteId = resolverClienteId(req);
  if (!clienteId) {
    return res.status(400).json({ erro: "cliente_id é obrigatório" });
  }

  const { id, pareId } = req.params;

  const { erro: erroConciliacao } = await buscarConciliacaoDoCliente(id, clienteId);
  if (erroConciliacao) {
    return res.status(erroConciliacao.status).json(erroConciliacao.body);
  }

  const { par, erro: erroPar } = await buscarParDaConciliacao(pareId, id);
  if (erroPar) {
    return res.status(erroPar.status).json(erroPar.body);
  }

  if (par.confianca !== "provavel" || par.confirmado_em) {
    return res.status(409).json({ erro: "Par não está disponível para rejeição" });
  }

  // Rejeitar desfaz o casamento em dois pares 'sem_par' — um só com a transação e outro só com
  // o lançamento — no mesmo formato que o matching gera para sobras. Assim o lançamento continua
  // visível em "Lançamentos sem transação" e no PDF. Tudo numa transação só (migration 105): de
  // dois pedidos simultâneos (confirmar × rejeitar, ou rejeitar × rejeitar) um passa e o outro
  // volta NULL (409).
  const { data: parLancamentoId, error: erroRejeitar } = await supabase.rpc("rejeitar_par_conciliacao", {
    p_conciliacao_id: id,
    p_par_id: pareId,
  });

  if (erroRejeitar) {
    console.error("[conciliacoes.controller] Erro ao rejeitar par:", erroRejeitar.message);
    return res.status(500).json({ erro: "Erro ao rejeitar par de conciliação" });
  }

  if (!parLancamentoId) {
    return res.status(409).json({ erro: "Par não está disponível para rejeição" });
  }

  // total_pendentes não muda: conta só transações (conciliadas + pendentes = total_transacoes,
  // ver criarConciliacao) e a transação do par rejeitado continua pendente. O par novo é só de
  // lançamento, fora dessa conta.
  return res.status(200).json({
    id: pareId,
    confianca: "sem_par",
    par_lancamento: { id: parLancamentoId, lancamento_id: par.lancamento_id, confianca: "sem_par" },
  });
}

export async function concluirConciliacao(req, res) {
  const clienteId = resolverClienteId(req);
  if (!clienteId) {
    return res.status(400).json({ erro: "cliente_id é obrigatório" });
  }

  const { id } = req.params;

  const { conciliacao, erro: erroConciliacao } = await buscarConciliacaoDoCliente(id, clienteId);
  if (erroConciliacao) {
    return res.status(erroConciliacao.status).json(erroConciliacao.body);
  }

  if (conciliacao.status !== "em_andamento") {
    return res.status(409).json({ erro: "Conciliação já foi concluída" });
  }

  const { data: pares, error: erroPares } = await buscarTodasAsLinhas(() =>
    supabase
      .from("pares_conciliacao")
      .select("transacao_id, lancamento_id, confianca, confirmado_em")
      .eq("conciliacao_id", id)
      .order("id", { ascending: true }),
  );

  if (erroPares) {
    console.error("[conciliacoes.controller] Erro ao buscar pares da conciliação:", erroPares.message);
    return res.status(500).json({ erro: "Erro ao buscar pares da conciliação" });
  }

  const paresTodos = pares ?? [];

  const paresPendentes = paresTodos.filter((par) => par.confianca === "provavel" && !par.confirmado_em);
  if (paresPendentes.length > 0) {
    return res.status(409).json({ erro: "Há pares prováveis pendentes de decisão" });
  }

  // "Conciliados" = automáticos ou prováveis já confirmados. Pares 'sem_par'
  // (rejeitados ou nunca casados) ficam de fora e não têm flag atualizada.
  const paresConciliados = paresTodos.filter(
    (par) => par.confianca === "automatico" || (par.confianca === "provavel" && par.confirmado_em),
  );
  const transacaoIds = paresConciliados.map((par) => par.transacao_id).filter(Boolean);
  const lancamentoIds = paresConciliados.map((par) => par.lancamento_id).filter(Boolean);

  // Duas conciliações criadas ao mesmo tempo não se enxergam no criarConciliacao; para pares
  // novos o índice único da migration 107 já barra isso na criação. Esta conferência cobre os
  // pares anteriores à migration (fora do índice) e responde com o período do conflito.
  if (lancamentoIds.length > 0) {
    const { data: jaConciliados, error: erroJaConciliados } = await buscarParesQueSeguramLancamento(
      clienteId,
      "concluida",
      lancamentoIds,
    );

    if (erroJaConciliados) {
      console.error("[conciliacoes.controller] Erro ao conferir lançamentos já conciliados:", erroJaConciliados.message);
      return res.status(500).json({ erro: "Erro ao conferir lançamentos já conciliados" });
    }

    if (jaConciliados?.length) {
      const ids = [...new Set(jaConciliados.map((p) => p.lancamento_id))];
      const periodos = [
        ...new Set(jaConciliados.map((p) => `${String(p.conciliacoes.mes).padStart(2, "0")}/${p.conciliacoes.ano}`)),
      ].join(", ");
      return res.status(409).json({
        erro: `${ids.length} lançamento(s) desta conciliação já foram conciliados em outra conciliação concluída (${periodos}). Um lançamento só pode corresponder a uma linha de extrato.`,
        lancamento_ids: ids,
      });
    }
  }

  // As flags de conciliado são marcadas antes do status da conciliação: se
  // alguma falhar, a conciliação permanece 'em_andamento' e o POST /concluir
  // pode ser chamado de novo com segurança (marcar conciliado=true de novo é idempotente).
  // Update em lotes: `.in` com 1001 UUIDs estoura a URL do PostgREST.
  const { error: erroTransacoes } = await atualizarPorIdsEmLotes(transacaoIds, (ids) =>
    supabase.from("transacoes_extrato").update({ conciliado: true }).in("id", ids),
  );

  if (erroTransacoes) {
    console.error(
      "[conciliacoes.controller] Erro ao marcar transações como conciliadas:",
      erroTransacoes.message,
    );
    return res.status(500).json({ erro: "Erro ao marcar transações como conciliadas" });
  }

  const { error: erroLancamentos } = await atualizarPorIdsEmLotes(lancamentoIds, (ids) =>
    supabase.from("lancamentos_contabeis").update({ conciliado: true }).in("id", ids),
  );

  if (erroLancamentos) {
    console.error(
      "[conciliacoes.controller] Erro ao marcar lançamentos como conciliados:",
      erroLancamentos.message,
    );
    return res.status(500).json({ erro: "Erro ao marcar lançamentos como conciliados" });
  }

  const { error: erroUpdateConciliacao } = await supabase
    .from("conciliacoes")
    .update({ status: "concluida", concluida_em: new Date().toISOString() })
    .eq("id", id);

  if (erroUpdateConciliacao) {
    console.error("[conciliacoes.controller] Erro ao concluir conciliação:", erroUpdateConciliacao.message);
    return res.status(500).json({ erro: "Erro ao concluir conciliação" });
  }

  return res.status(200).json({
    conciliacao_id: id,
    status: "concluida",
    total_conciliadas: paresConciliados.length,
  });
}

export async function gerarRelatorioConciliacao(req, res) {
  const clienteId = resolverClienteId(req);
  if (!clienteId) {
    return res.status(400).json({ erro: "cliente_id é obrigatório" });
  }

  const { id } = req.params;

  const { conciliacao, erro: erroConciliacao } = await buscarConciliacaoDoCliente(id, clienteId);
  if (erroConciliacao) {
    return res.status(erroConciliacao.status).json(erroConciliacao.body);
  }

  if (conciliacao.status !== "concluida") {
    return res.status(409).json({ erro: "Conciliação ainda não foi concluída" });
  }

  const [clienteResultado, extratoResultado, paresResultado] = await Promise.all([
    supabase.from("clientes").select("nome").eq("id", clienteId).maybeSingle(),
    supabase.from("extratos_bancarios").select("banco, conta").eq("id", conciliacao.extrato_id).maybeSingle(),
    buscarTodasAsLinhas(() =>
      supabase
        .from("pares_conciliacao")
        .select("id, transacao_id, lancamento_id, confianca, confirmado_em")
        .eq("conciliacao_id", id)
        .order("id", { ascending: true }),
    ),
  ]);

  if (clienteResultado.error) {
    console.error("[conciliacoes.controller] Erro ao buscar cliente:", clienteResultado.error.message);
    return res.status(500).json({ erro: "Erro ao gerar relatório da conciliação" });
  }

  if (extratoResultado.error) {
    console.error("[conciliacoes.controller] Erro ao buscar extrato:", extratoResultado.error.message);
    return res.status(500).json({ erro: "Erro ao gerar relatório da conciliação" });
  }

  if (paresResultado.error) {
    console.error("[conciliacoes.controller] Erro ao buscar pares da conciliação:", paresResultado.error.message);
    return res.status(500).json({ erro: "Erro ao gerar relatório da conciliação" });
  }

  const paresTodos = paresResultado.data ?? [];
  const transacaoIds = [...new Set(paresTodos.map((par) => par.transacao_id).filter(Boolean))];
  const lancamentoIds = [...new Set(paresTodos.map((par) => par.lancamento_id).filter(Boolean))];

  const [transacoesResultado, lancamentosResultado] = await Promise.all([
    buscarPorIdsEmLotes(transacaoIds, (ids) =>
      supabase.from("transacoes_extrato").select("id, data_lancamento, descricao, valor").in("id", ids),
    ),
    buscarPorIdsEmLotes(lancamentoIds, (ids) =>
      supabase.from("lancamentos_contabeis").select("id, data_lancamento, descricao, valor").in("id", ids),
    ),
  ]);

  if (transacoesResultado.error) {
    console.error(
      "[conciliacoes.controller] Erro ao buscar transações do relatório:",
      transacoesResultado.error.message,
    );
    return res.status(500).json({ erro: "Erro ao gerar relatório da conciliação" });
  }

  if (lancamentosResultado.error) {
    console.error(
      "[conciliacoes.controller] Erro ao buscar lançamentos do relatório:",
      lancamentosResultado.error.message,
    );
    return res.status(500).json({ erro: "Erro ao gerar relatório da conciliação" });
  }

  const transacoesPorId = Object.fromEntries((transacoesResultado.data ?? []).map((t) => [t.id, t]));
  const lancamentosPorId = Object.fromEntries((lancamentosResultado.data ?? []).map((l) => [l.id, l]));

  const { matches, semPar, totais } = montarConteudoRelatorio(paresTodos, transacoesPorId, lancamentosPorId);

  const nomeCliente = clienteResultado.data?.nome ?? "";

  let buffer;
  try {
    buffer = await gerarRelatorioConciliacaoPDF({
      cliente: nomeCliente,
      banco: extratoResultado.data?.banco ?? "",
      conta: extratoResultado.data?.conta ?? "",
      mes: conciliacao.mes,
      ano: conciliacao.ano,
      geradoEm: new Date(),
      totais,
      matches,
      semPar,
    });
  } catch (err) {
    console.error("[conciliacoes.controller] Erro ao gerar PDF do relatório:", err.message);
    return res.status(500).json({ erro: "Erro ao gerar relatório da conciliação" });
  }

  const mesFormatado = String(conciliacao.mes).padStart(2, "0");
  const nomeArquivo = `conciliacao-${conciliacao.ano}-${mesFormatado}-${sanitizarNomeArquivo(nomeCliente || "cliente")}.pdf`;

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${nomeArquivo}"`);
  return res.status(200).send(buffer);
}
