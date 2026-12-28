// DOC-PEND (#803): abre os documentos esperados do mês, cobra o cliente por e-mail nas datas do
// escritório e, no dia do alerta, entrega ao contador o link de WhatsApp. `cliente_id` = escritório.
// Usa o client de serviço: quem chama por HTTP já conferiu o escritório.
import { servicoDb } from "../config/database.js";
import { PERFIS } from "../config/perfis.js";
import { hojeNoBrasil, nomeMesAno } from "../utils/periodo.util.js";
import { buscarPorIdsEmLotes, buscarTodasAsLinhas, LOTE_CONSULTA_IDS } from "../utils/paginacao.util.js";
import { emailConfigurado, emailValido, enviarEmail } from "./email.service.js";

export const CONFIG_PADRAO = { dia_solicitacao: 1, dia_lembrete: 5, dia_alerta: 10, email_resposta: null, ativo: true };
export const STATUS_PENDENTES = ["aguardando", "lembrete_enviado"];
export const ERRO_SEM_EMAIL = "Empresa sem e-mail válido cadastrado";
const ERRO_SEM_CONFIGURACAO = "Envio de e-mail não configurado";
const ERRO_SEM_CONTADOR = "Nenhum e-mail de contador para receber a resposta";
const ERRO_RECUSADO = "O servidor recusou o endereço de e-mail da empresa";
const ERRO_NOVA_TENTATIVA = "Falha no envio; o sistema vai tentar de novo";
const ERRO_INCERTO = "Não foi possível saber se o e-mail saiu. Confira com a empresa antes de avisar de novo.";
// 'enviando' há mais que isso é resto de processo que caiu no meio.
const ENVIO_TRAVADO_MS = 15 * 60 * 1000;
const VALIDADE_AVULSO_MS = 3 * 24 * 60 * 60 * 1000;
const ETAPAS_EMAIL = ["solicitacao", "lembrete", "avulso"];
// Linhas que ainda podem sair.
const PODE_SAIR = "status.eq.pendente,and(status.eq.falha,repetir.is.true)";

async function ok(consulta) {
  const { data, error } = await consulta;
  if (error) throw error;
  return data;
}
const todas = async (montar) => ok(buscarTodasAsLinhas(montar));

/** Competência cobrada no mês de `agora` (Brasília): o mês anterior, como AAAA-MM-01. */
export function competenciaCobrada(agora = new Date()) {
  const [ano, mes] = hojeNoBrasil(agora).split("-").map(Number);
  return new Date(Date.UTC(ano, mes - 2, 1)).toISOString().slice(0, 10);
}

export const mesPorExtenso = (competencia) =>
  nomeMesAno(Number(competencia.slice(5, 7)), Number(competencia.slice(0, 4))).toLowerCase();

export function etapaDevida(dia, config) {
  if (dia >= config.dia_alerta) return "alerta";
  if (dia >= config.dia_lembrete) return "lembrete";
  return dia >= config.dia_solicitacao ? "solicitacao" : null;
}

export async function configDoEscritorio(clienteId, db = servicoDb) {
  const salva = await ok(db.from("cobrancas_config").select("*").eq("cliente_id", clienteId).maybeSingle());
  return { ...CONFIG_PADRAO, ...salva, cliente_id: clienteId };
}

/** E-mail do contador que recebe as respostas: o da configuração ou o de um admin do escritório. */
export async function emailDoContador(clienteId, config, db = servicoDb) {
  if (emailValido(config.email_resposta)) return config.email_resposta;
  const admins = await ok(db.from("usuarios").select("email").eq("cliente_id", clienteId)
    .eq("perfil", PERFIS.ADMIN_CLIENTE).order("email", { ascending: true }).limit(20));
  return admins.map((u) => u.email).find(emailValido) ?? null;
}

/** Cria o item de cada documento esperado ativo na competência; rodar de novo não repete. */
export async function abrirItens(clienteId, competencia, db = servicoDb) {
  const documentos = await todas(() => db.from("documentos_esperados")
    .select("id, empresa_id, empresas_atendidas!inner(ativo)")
    .eq("cliente_id", clienteId).eq("ativo", true).eq("empresas_atendidas.ativo", true).order("id"));
  for (let i = 0; i < documentos.length; i += LOTE_CONSULTA_IDS) {
    await ok(db.from("pendencias_documentos").upsert(
      documentos.slice(i, i + LOTE_CONSULTA_IDS).map((d) => (
        { cliente_id: clienteId, empresa_id: d.empresa_id, documento_id: d.id, competencia })),
      { onConflict: "documento_id,competencia", ignoreDuplicates: true },
    ));
  }
}

const ITEM = "id, status, documentos_esperados!inner(descricao, identificador, ativo)";

/** Itens que ainda não chegaram, na forma guardada no registro. */
export async function itensQueFaltam(empresaId, competencia, db = servicoDb) {
  const itens = await todas(() => db.from("pendencias_documentos").select(ITEM)
    .eq("empresa_id", empresaId).eq("competencia", competencia).in("status", STATUS_PENDENTES)
    .eq("documentos_esperados.ativo", true).order("id"));
  return itens.map(({ id, documentos_esperados: d }) => (
    { id, descricao: d.descricao, identificador: d.identificador }));
}

const rotulo = (i) => (i.identificador ? `${i.descricao} (conta ${i.identificador})` : i.descricao);

export function mensagemDeCobranca({ etapa, empresa, escritorio, competencia, itens }) {
  const mes = mesPorExtenso(competencia);
  const primeira = etapa === "solicitacao";
  return {
    assunto: `${primeira ? "" : "Lembrete: "}Documentos para o fechamento de ${mes}`,
    texto: [
      `Olá, ${empresa}.`,
      "",
      primeira
        ? `Para fechar o mês de ${mes}, precisamos dos documentos abaixo:`
        : `Ainda não recebemos estes documentos, necessários para fechar o mês de ${mes}:`,
      "",
      ...itens.map((i) => `- ${rotulo(i)}`),
      "",
      "Você pode responder este e-mail com os arquivos em anexo.",
      "",
      "Atenciosamente,",
      escritorio,
    ].join("\n"),
  };
}

/** Link wa.me com o texto pronto, ou null se o telefone não serve. O sistema não envia nada. */
export function linkWhatsapp(telefone, texto) {
  const digitos = String(telefone ?? "");
  const numero = /^[1-9]\d{9,10}$/.test(digitos) ? `55${digitos}` : /^55[1-9]\d{9,10}$/.test(digitos) ? digitos : null;
  return numero && `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;
}

const nomeDoEscritorio = async (clienteId, db) =>
  (await ok(db.from("clientes").select("nome").eq("id", clienteId).single())).nome;

async function alertarContador(db, empresa, competencia) {
  const itens = await itensQueFaltam(empresa.id, competencia, db);
  if (!itens.length) return false;
  const mes = mesPorExtenso(competencia);
  const lista = itens.map(rotulo).join(", ");
  const link = linkWhatsapp(empresa.telefone,
    `Olá, ${empresa.nome}! Aqui é ${await nomeDoEscritorio(empresa.cliente_id, db)}. ` +
    `Para fechar o mês de ${mes} ainda faltam: ${lista}. Pode nos enviar?`);
  const semEmail = emailValido(empresa.email) ? "" : " A empresa está sem e-mail válido no cadastro.";

  return ok(db.rpc("registrar_aviso_cobranca", {
    p_registro: {
      cliente_id: empresa.cliente_id, empresa_id: empresa.id, competencia, etapa: "alerta",
      canal: link ? "whatsapp" : "interno", status: link ? "link_gerado" : "registrado",
      destinatario: link ? empresa.telefone : null, itens, link,
      erro: link ? null : "Sem telefone válido para gerar o link de WhatsApp",
    },
    p_mensagem: `Documentos pendentes de ${empresa.nome} (${mes}): ${lista}.${semEmail} ` +
      (link ? `Cobrar pelo WhatsApp: ${link}` : "Falta o telefone no cadastro para gerar o link de WhatsApp."),
  }));
}

// `atualizar` só mexe no que ainda não saiu; `concluirEnvio`, só no que esta chamada reservou.
const atualizar = (db, id, campos) =>
  ok(db.from("cobrancas_documentos").update(campos).eq("id", id).or(PODE_SAIR));
const concluirEnvio = (db, id, campos) =>
  ok(db.from("cobrancas_documentos").update(campos).eq("id", id).eq("status", "enviando"));

function limite(nome, padrao) {
  const valor = process.env[nome]?.trim();
  return /^\d+$/.test(valor ?? "") ? Number(valor) : padrao;
}

/** Tenta enviar um registro de cobrança por e-mail. Chamadas em paralelo enviam uma vez só. */
export async function enviarCobranca(id, { db = servicoDb, agora = new Date() } = {}) {
  const envio = await ok(db.from("cobrancas_documentos").select("*").eq("id", id).or(PODE_SAIR).maybeSingle());
  if (!envio) return;
  const encerrar = (erro) => atualizar(db, id, { status: "nao_enviado", repetir: false, erro });
  const falhar = (erro) => atualizar(db, id, { status: "falha", repetir: true, erro });

  const empresa = await ok(db.from("empresas_atendidas").select("*").eq("id", envio.empresa_id).single());
  if (!empresa.ativo) return encerrar("Empresa desativada");
  let itens = await itensQueFaltam(empresa.id, envio.competencia, db);
  if (envio.etapa === "avulso") itens = itens.filter((i) => envio.chave.split(",").includes(i.id));
  if (!itens.length) return encerrar("Os documentos já chegaram");

  if (!emailValido(empresa.email)) {
    await falhar(ERRO_SEM_EMAIL);
    // Uma vez por empresa e competência, qualquer que seja a etapa.
    return ok(db.rpc("registrar_aviso_cobranca", {
      p_registro: {
        cliente_id: envio.cliente_id, empresa_id: empresa.id, competencia: envio.competencia,
        etapa: "sem_email", canal: "interno", status: "registrado", itens, erro: ERRO_SEM_EMAIL,
      },
      p_mensagem: `${empresa.nome} está sem e-mail válido: a cobrança dos documentos de ` +
        `${mesPorExtenso(envio.competencia)} não saiu. Atualize o cadastro.`,
    }));
  }
  const config = await configDoEscritorio(envio.cliente_id, db);
  const contador = await emailDoContador(envio.cliente_id, config, db);
  if (!contador) return falhar(ERRO_SEM_CONTADOR);
  if (!emailConfigurado()) {
    return atualizar(db, id, { status: "pendente", repetir: false, erro: ERRO_SEM_CONFIGURACAO });
  }
  const mensagem = mensagemDeCobranca({
    etapa: envio.etapa, empresa: empresa.nome, competencia: envio.competencia, itens,
    escritorio: await nomeDoEscritorio(envio.cliente_id, db),
  });

  const reserva = await ok(db.rpc("reservar_envio_cobranca", {
    p_envio: id, p_agora: agora.toISOString(),
    p_limite_dia: limite("EMAIL_LIMITE_DIARIO", 100), p_limite_mes: limite("EMAIL_LIMITE_MENSAL", 3000),
  }));
  if (reserva !== "reservado") return;
  // Gravado antes de enviar: se o processo cair, o registro já diz para quem e o quê.
  await concluirEnvio(db, id, { destinatario: empresa.email, itens });

  try {
    await enviarEmail({
      ...mensagem, para: empresa.email, responderPara: contador,
      cabecalhos: { "Resend-Idempotency-Key": `cobranca-${id}` },
    });
  } catch (erro) {
    console.error(`[cobranca-documentos] Envio ${id}:`, erro.message);
    if (!erro.naoEnviado) return concluirEnvio(db, id, { status: "falha", erro: ERRO_INCERTO });
    // Só a recusa do endereço é definitiva; o provedor também recusa no RCPT TO por cota.
    const resposta = String(erro.response ?? erro.message).replace(/\S+@\S+/g, "");
    const recusado = erro.command === "RCPT TO" && erro.responseCode >= 500 && !/quota|limit|\brate/i.test(resposta);
    return concluirEnvio(db, id, {
      status: "falha", repetir: !recusado, reservado_em: null, erro: recusado ? ERRO_RECUSADO : ERRO_NOVA_TENTATIVA,
    });
  }
  await concluirEnvio(db, id, { status: "enviado", enviado_em: new Date().toISOString() });
  if (envio.etapa !== "solicitacao") {
    for (let i = 0; i < itens.length; i += LOTE_CONSULTA_IDS) {
      await ok(db.from("pendencias_documentos").update({ status: "lembrete_enviado" })
        .in("id", itens.slice(i, i + LOTE_CONSULTA_IDS).map((item) => item.id)).eq("status", "aguardando"));
    }
  }
}

// Cria o que a etapa de hoje pede para um escritório e encerra o que ficou para trás.
async function prepararEscritorio(db, config, empresas, agora) {
  const clienteId = config.cliente_id;
  const competencia = competenciaCobrada(agora);
  await abrirItens(clienteId, competencia, db);
  const etapa = etapaDevida(Number(hojeNoBrasil(agora).slice(8)), config);

  const encerrar = () => db.from("cobrancas_documentos")
    .update({ status: "nao_enviado", repetir: false, erro: "Não saiu a tempo: a cobrança passou para a etapa seguinte" })
    .eq("cliente_id", clienteId).or(PODE_SAIR);
  await ok(encerrar().in("etapa", ["solicitacao", "lembrete"]).lt("competencia", competencia));
  const vencidas = { alerta: ["solicitacao", "lembrete"], lembrete: ["solicitacao"] }[etapa];
  if (vencidas) await ok(encerrar().in("etapa", vencidas).eq("competencia", competencia));
  if (!etapa) return;

  const faltando = await todas(() => db.from("pendencias_documentos")
    .select("empresa_id, documentos_esperados!inner(ativo)")
    .eq("cliente_id", clienteId).eq("competencia", competencia).in("status", STATUS_PENDENTES)
    .eq("documentos_esperados.ativo", true).order("id"));
  const comPendencia = new Set(faltando.map((i) => i.empresa_id));

  for (const empresa of empresas.filter((e) => comPendencia.has(e.id))) {
    try {
      if (etapa === "alerta") {
        await alertarContador(db, empresa, competencia);
        continue;
      }
      const { error } = await db.from("cobrancas_documentos").insert(
        { cliente_id: clienteId, empresa_id: empresa.id, competencia, etapa, canal: "email", status: "pendente" });
      if (error && error.code !== "23505") throw error; // 23505: já criada por outra rodada
    } catch (erro) {
      console.error(`[cobranca-documentos] Empresa ${empresa.id}:`, erro.message);
    }
  }
}

/** Rodada do job. Pode rodar quantas vezes for, inclusive em paralelo. */
export async function executarCobrancas({ db = servicoDb, agora = new Date() } = {}) {
  const antes = (ms) => new Date(agora.getTime() - ms).toISOString();
  await ok(db.from("cobrancas_documentos").update({ status: "falha", repetir: false, erro: ERRO_INCERTO })
    .eq("status", "enviando").lt("reservado_em", antes(ENVIO_TRAVADO_MS)));
  await ok(db.from("cobrancas_documentos")
    .update({ status: "nao_enviado", repetir: false, erro: "Lembrete avulso expirou sem sair" })
    .eq("etapa", "avulso").or(PODE_SAIR).lt("criado_em", antes(VALIDADE_AVULSO_MS)));

  // Escritório suspenso ou inativo não envia nem alerta. Se a leitura falhar, a rodada para aqui.
  const ativos = new Set((await todas(() => db.from("clientes").select("id").eq("status", "ativo").order("id")))
    .map((c) => c.id));
  const empresas = await todas(() => db.from("empresas_atendidas").select("*").eq("ativo", true).order("id"));
  const porEscritorio = new Map();
  for (const e of empresas) porEscritorio.set(e.cliente_id, [...(porEscritorio.get(e.cliente_id) ?? []), e]);
  // Escritórios que não mandam nada automático nesta rodada.
  const semAutomatico = new Set();
  let erros = 0;
  for (const [clienteId, doEscritorio] of porEscritorio) {
    if (!ativos.has(clienteId)) continue;
    try {
      const config = await configDoEscritorio(clienteId, db);
      if (!config.ativo) semAutomatico.add(clienteId);
      else await prepararEscritorio(db, config, doEscritorio, agora);
    } catch (erro) {
      // Sem preparar, uma cobrança vencida ainda poderia sair.
      semAutomatico.add(clienteId);
      erros += 1;
      console.error(`[cobranca-documentos] Escritório ${clienteId}:`, erro.message);
    }
  }

  // Depois de preparar todos, envia por ordem de chegada: o que a cota segurou sai primeiro.
  const fila = await todas(() => db.from("cobrancas_documentos").select("id, cliente_id, etapa")
    .in("etapa", ETAPAS_EMAIL).or(PODE_SAIR).order("criado_em").order("id"));
  for (const envio of fila) {
    if (!ativos.has(envio.cliente_id)) continue;
    if (envio.etapa !== "avulso" && semAutomatico.has(envio.cliente_id)) continue;
    try {
      await enviarCobranca(envio.id, { db, agora });
    } catch (erro) {
      erros += 1;
      console.error(`[cobranca-documentos] Envio ${envio.id}:`, erro.message);
    }
  }
  return { escritorios: porEscritorio.size, fila: fila.length, erros };
}

/** Itens das empresas na competência, com os dados do documento esperado. */
export async function itensDasEmpresas(empresaIds, competencia, db) {
  return ok(buscarPorIdsEmLotes(empresaIds, (ids) => buscarTodasAsLinhas(() => db.from("pendencias_documentos")
    .select("*, documentos_esperados!inner(tipo, descricao, identificador, processo, ativo)")
    .in("empresa_id", ids).eq("competencia", competencia).order("id"))));
}
