// DARF de IRRF da folha (#801). O IRRF é do mês em que o salário é PAGO (Decreto
// 9.580/2018, art. 34, par. único): uma guia por CNPJ e mês de pagamento, código 0561.
import { isDeepStrictEqual } from "node:util";
import supabase from "../config/database.js";
import { cnpjValido } from "../utils/comum.util.js";
import { buscarPorIdsEmLotes, buscarTodasAsLinhas } from "../utils/paginacao.util.js";
import { vencimentoDarfIrrf } from "../utils/vencimento-guia.util.js";
import { resolverCnpjsEmpresas } from "./folha.service.js";
import { dataReal, registrarEvento, rotuloGuia } from "./guias.service.js";

const CODIGO_RECEITA = "0561";

export class PagamentoRecusado extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

const chaveNome = (nome) => nome.trim().toLowerCase();
const centavos = (valor) => Math.round(Number(valor) * 100);
const periodoDe = (data) => ({ periodo_ano: Number(data.slice(0, 4)), periodo_mes: Number(data.slice(5, 7)) });
const chaveGuia = (cnpj, g) => `${cnpj}|${g.periodo_ano}-${String(g.periodo_mes).padStart(2, "0")}`;
const mesAno = (g) => `${String(g.periodo_mes).padStart(2, "0")}/${g.periodo_ano}`;

async function exigir(consulta) {
  const { data, error } = await consulta;
  if (error) throw error;
  return data;
}

// Mais recentes primeiro: é a ordem em que irrfPorEmpresaEMes escolhe a folha que vale.
const concluidas = (clienteId) => exigir(buscarTodasAsLinhas(() => supabase.from("processamentos_folha")
  .select("id, mes_referencia, data_pagamento, criado_em")
  .eq("cliente_id", clienteId).eq("status", "concluido")
  .order("criado_em", { ascending: false }).order("id", { ascending: false })));

async function carregarFolhas(clienteId, processamentos) {
  const linhas = await exigir(buscarPorIdsEmLotes(processamentos.map((p) => p.id), (lote) =>
    buscarTodasAsLinhas(() => supabase.from("folha_calculos")
      .select("id, processamento_id, empresa, cnpj_empresa, ir").in("processamento_id", lote).order("id"))));
  const calculos = Map.groupBy(linhas, (l) => l.processamento_id);
  const cliente = await exigir(supabase.from("clientes").select("nome, cnpj").eq("id", clienteId).maybeSingle());
  return { processamentos, calculos, cliente };
}

const guiasVigentes = (clienteId) => exigir(buscarTodasAsLinhas(() => supabase.from("guias").select("*")
  .eq("cliente_id", clienteId).eq("tipo", "darf_irrf").neq("status", "substituida")
  .order("periodo_ano").order("periodo_mes").order("id")));

// Única regra de "IRRF por empresa e mês", para a emissão e para a listagem. Para cada CNPJ e
// mes_referencia vale a folha concluída mais recente que contém a empresa: reenvio substitui, e
// planilha só com outra empresa não apaga a primeira. Folha sem data de pagamento fica fora da
// soma (é assim que null retira uma planilha), mas aparece em semData se for a mais recente.
function irrfPorEmpresaEMes({ processamentos, calculos, cliente }) {
  const desejado = new Map();
  const semData = [];
  const semCnpj = [];
  const vistas = new Set();
  const somadas = new Set();
  const nomesVistos = new Set();

  for (const p of processamentos) {
    const linhas = calculos.get(p.id) ?? [];
    const cnpjs = resolverCnpjsEmpresas(linhas, cliente);
    const empresas = new Map();
    for (const linha of linhas) {
      const informado = cnpjs.get(linha.empresa);
      const cnpj = cnpjValido(informado) ? informado : null;
      const chave = cnpj ?? `nome:${chaveNome(linha.empresa)}`;
      const empresa = empresas.get(chave) ?? { cnpj, empresa: linha.empresa, centavos: 0 };
      empresa.centavos += centavos(linha.ir);
      empresas.set(chave, empresa);
    }

    for (const { cnpj, empresa, centavos: valor } of empresas.values()) {
      const nome = `${chaveNome(empresa)}|${p.mes_referencia}`;
      const pendencia = {
        tipo: "darf_irrf", processamento_id: p.id, data_pagamento: p.data_pagamento, empresa, cnpj,
        ...periodoDe(p.data_pagamento ?? p.mes_referencia), valor: valor / 100,
      };
      if (!cnpj) {
        if (!nomesVistos.has(nome) && valor > 0) semCnpj.push(pendencia);
        nomesVistos.add(nome);
        continue;
      }
      nomesVistos.add(nome);
      const folha = `${cnpj}|${p.mes_referencia}`;
      if (!vistas.has(folha) && !p.data_pagamento && valor > 0) {
        semData.push({ ...pendencia, ...periodoDe(p.mes_referencia), folha });
      }
      vistas.add(folha);
      if (!p.data_pagamento || somadas.has(folha)) continue;
      somadas.add(folha);

      const periodo = periodoDe(p.data_pagamento);
      const chave = chaveGuia(cnpj, periodo);
      const guia = desejado.get(chave) ??
        { cnpj, nome: empresa, ...periodo, vencimento: vencimentoDarfIrrf(p.data_pagamento), centavos: 0, folhas: [] };
      guia.centavos += valor;
      if (valor > 0) {
        guia.folhas.push({ mes_referencia: p.mes_referencia, data_pagamento: p.data_pagamento, valor: valor / 100 });
      }
      desejado.set(chave, guia);
    }
  }
  for (const guia of desejado.values()) guia.folhas.sort((a, b) => a.mes_referencia.localeCompare(b.mes_referencia));
  return { desejado, semData, semCnpj, somadas };
}

const difere = (guia, alvo) =>
  centavos(guia.valor) !== (alvo?.centavos ?? 0) || (alvo?.centavos > 0 && guia.vencimento !== alvo.vencimento);

// O imposto existe, só perdeu o CNPJ (cliente renomeado, planilha sem cnpj_empresa): a guia não
// diminui nem some, o prazo fica, e a empresa aparece como pendência.
const perdeuCnpj = (guia, alvo, semCnpj) => guia && (alvo?.centavos ?? 0) < centavos(guia.valor) &&
  semCnpj.some((p) => p.data_pagamento && chaveGuia("", p) === chaveGuia("", guia) &&
    chaveNome(p.empresa) === chaveNome(guia.nome_contribuinte));

// A guia que não pode mais mudar: a própria, se paga, ou a paga que já somou a diferida.
function guiaPagaDe(guia, vigentes) {
  if (guia.status === "paga") return guia;
  const absorvente = guia.absorvida_por && vigentes.find((v) => v.id === guia.absorvida_por);
  return absorvente?.status === "paga" ? absorvente : null;
}

// Uma frase por competência: repetir não duplica, valor novo troca a frase e voltar ao pago a retira.
async function avisarPaga(paga, guia, alvo) {
  const frase = new RegExp(` ?Folha reprocessada depois do pagamento: IRRF atual de ${mesAno(guia)} é R\\$ [\\d.]*,\\d{2}\\.`);
  const atual = paga.aviso ?? "";
  const valor = ((alvo?.centavos ?? 0) / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 });
  const nova = difere(guia, alvo)
    ? ` Folha reprocessada depois do pagamento: IRRF atual de ${mesAno(guia)} é R$ ${valor}.`
    : "";
  const aviso = (atual.replace(frase, "") + nova).trim() || null;
  if (aviso === paga.aviso) return;
  await exigir(supabase.from("guias").update({ aviso }).eq("id", paga.id).eq("cliente_id", paga.cliente_id));
  paga.aviso = aviso;
}

async function emitir(clienteId, alvo, usuarioId) {
  const anterior = await exigir(supabase.from("guias").select("id")
    .eq("cliente_id", clienteId).eq("tipo", "darf_irrf").eq("cnpj", alvo.cnpj)
    .eq("periodo_ano", alvo.periodo_ano).eq("periodo_mes", alvo.periodo_mes)
    .neq("status", "substituida").maybeSingle());
  const guia = await exigir(supabase.rpc("emitir_guia", {
    p_cliente: clienteId,
    p_guia: {
      tipo: "darf_irrf",
      cnpj: alvo.cnpj,
      nome_contribuinte: alvo.nome,
      periodo_ano: alvo.periodo_ano,
      periodo_mes: alvo.periodo_mes,
      codigo_receita: CODIGO_RECEITA,
      vencimento: alvo.vencimento,
      valor: alvo.centavos / 100,
      memoria: { folhas: alvo.folhas },
      nome_obrigacao: `DARF IRRF ${mesAno(alvo)} - ${alvo.nome}`,
    },
    p_usuario: usuarioId,
  }));
  // Valor zero: a função substitui a anterior e devolve um registro com todos os campos nulos.
  if (guia?.id && guia.id !== anterior?.id) {
    await registrarEvento(clienteId, `Guia de conferência do ${rotuloGuia(guia)} gerada`);
  }
}

// Leva todas as guias de DARF do cliente ao que as folhas dizem. Olhar tudo, e não só o mês
// mexido, faz a repetição consertar uma falha no meio. Confere de novo depois de escrever porque
// duas folhas podem concluir ao mesmo tempo.
async function reconciliar(clienteId, usuarioId) {
  for (let volta = 0; volta < 3; volta += 1) {
    const { desejado, semCnpj } = irrfPorEmpresaEMes(await carregarFolhas(clienteId, await concluidas(clienteId)));
    const vigentes = await guiasVigentes(clienteId);
    const porChave = new Map(vigentes.map((g) => [chaveGuia(g.cnpj, g), g]));
    const falhas = [];
    let emitiu = false;

    for (const chave of [...new Set([...porChave.keys(), ...desejado.keys()])].sort()) {
      const guia = porChave.get(chave);
      const alvo = desejado.get(chave);
      try {
        const paga = guia && guiaPagaDe(guia, vigentes);
        if (paga) {
          await avisarPaga(paga, guia, alvo);
        } else if (perdeuCnpj(guia, alvo, semCnpj)) {
          continue;
        } else if (guia ? difere(guia, alvo) : alvo.centavos > 0) {
          emitiu = true;
          await emitir(clienteId, alvo ?? {
            cnpj: guia.cnpj, nome: guia.nome_contribuinte, periodo_ano: guia.periodo_ano,
            periodo_mes: guia.periodo_mes, vencimento: guia.vencimento, centavos: 0, folhas: [],
          }, usuarioId);
        } else if (guia && alvo && !isDeepStrictEqual(guia.memoria?.folhas, alvo.folhas)) {
          // Mesmo valor e vencimento: a função devolve a guia como está, e o PDF mostraria a data antiga.
          await exigir(supabase.from("guias").update({ memoria: { folhas: alvo.folhas } })
            .eq("id", guia.id).eq("cliente_id", clienteId));
        }
      } catch (err) {
        falhas.push(`${chave}: ${err.message}`);
      }
    }
    if (falhas.length) throw new Error(falhas.join("; "));
    if (!emitiu) return;
  }
}

// Chamada dentro do contexto de serviço: toda consulta daqui filtra por cliente_id.
export async function atualizarDarfAposFolha({ id, cliente_id: clienteId, status: statusAnterior }) {
  const processamentos = await concluidas(clienteId);
  // Sem nenhuma data informada não há o que herdar nem emitir.
  if (!processamentos.some((p) => p.data_pagamento)) return;
  const atual = processamentos.find((p) => p.id === id);
  if (!atual) return;

  // Só na conclusão: refazer os PDFs de folha já concluída não pode desfazer um null.
  if (!atual.data_pagamento && statusAnterior !== "concluido") {
    const anteriores = processamentos.slice(processamentos.indexOf(atual) + 1)
      .filter((p) => p.mes_referencia === atual.mes_referencia && p.data_pagamento);
    if (!anteriores.length) return;
    // A data vale para a planilha inteira: só herda se toda empresa dela já tinha data, e a mesma.
    // Adivinhar poderia mudar o DARF de mês ou repetir um já pago; sem data, vira pendência.
    const { calculos, cliente } = await carregarFolhas(clienteId, [atual, ...anteriores]);
    const cnpjsDe = (p) => [...resolverCnpjsEmpresas(calculos.get(p.id) ?? [], cliente).values()].filter(Boolean);
    const datas = new Set(cnpjsDe(atual).map((cnpj) =>
      anteriores.find((p) => cnpjsDe(p).includes(cnpj))?.data_pagamento));
    const [data] = datas;
    if (datas.size !== 1 || !data) return;
    await exigir(supabase.from("processamentos_folha").update({ data_pagamento: data })
      .eq("id", id).eq("cliente_id", clienteId).is("data_pagamento", null));
    atual.data_pagamento = data;
  }
  if (atual.data_pagamento) await reconciliar(clienteId, null);
}

export async function informarDataPagamento(processamento, dataPagamento, usuarioId) {
  const { id, cliente_id: clienteId, mes_referencia: mesReferencia } = processamento;
  const limite = `${Number(mesReferencia.slice(0, 4)) + 1}${mesReferencia.slice(4)}`;
  if (dataPagamento !== null &&
      !(dataReal(dataPagamento) && dataPagamento >= mesReferencia && dataPagamento <= limite)) {
    throw new PagamentoRecusado(400,
      `data_pagamento deve ser null ou uma data válida (YYYY-MM-DD) entre ${mesReferencia} e ${limite}`);
  }
  if (processamento.status !== "concluido") {
    throw new PagamentoRecusado(409, "Só folha concluída aceita data de pagamento");
  }

  const estado = await carregarFolhas(clienteId, await concluidas(clienteId));
  const atual = estado.processamentos.find((p) => p.id === id);
  const dataAnterior = atual.data_pagamento;
  const antes = irrfPorEmpresaEMes(estado).desejado;
  atual.data_pagamento = dataPagamento;
  const depois = irrfPorEmpresaEMes(estado).desejado;
  const vigentes = await guiasVigentes(clienteId);
  const bloqueia = vigentes.some((guia) => {
    const chave = chaveGuia(guia.cnpj, guia);
    return guiaPagaDe(guia, vigentes) && difere(guia, depois.get(chave)) &&
      (antes.get(chave)?.centavos ?? 0) !== (depois.get(chave)?.centavos ?? 0);
  });
  if (bloqueia) {
    throw new PagamentoRecusado(409,
      "A mudança alteraria um DARF já pago. A data não foi gravada; a correção é a retificação no portal.");
  }

  const gravado = await exigir(supabase.from("processamentos_folha").update({ data_pagamento: dataPagamento })
    .eq("id", id).eq("cliente_id", clienteId).select("id, mes_referencia, status, data_pagamento").single());
  await reconciliar(clienteId, usuarioId);

  // Meses mexidos: o novo, o antigo e os das outras folhas da mesma referência.
  const meses = new Set([dataAnterior, ...estado.processamentos
    .filter((p) => p.mes_referencia === mesReferencia).map((p) => p.data_pagamento)]
    .filter(Boolean).concat(dataPagamento ?? []).map((data) => data.slice(0, 7)));
  return {
    processamento: gravado,
    guias: (await guiasVigentes(clienteId)).filter((g) => meses.has(chaveGuia("", g).slice(1))),
    pendencias: irrfPorEmpresaEMes(estado).semCnpj.filter((p) => p.processamento_id === id)
      .map((p) => ({ ...p, motivo: MOTIVO_SEM_CNPJ })),
  };
}

const MOTIVO_SEM_CNPJ = "Empresa sem CNPJ identificado. Preencha cnpj_empresa na planilha e envie a folha de novo.";

export async function pendenciasDarf(clienteId) {
  const processamentos = await concluidas(clienteId);
  if (!processamentos.length) return [];
  const { desejado, semData, semCnpj, somadas } = irrfPorEmpresaEMes(await carregarFolhas(clienteId, processamentos));
  const vigentes = await guiasVigentes(clienteId);
  const porChave = new Map(vigentes.map((g) => [chaveGuia(g.cnpj, g), g]));

  const semGuia = [];
  for (const chave of new Set([...porChave.keys(), ...desejado.keys()])) {
    const guia = porChave.get(chave);
    const alvo = desejado.get(chave);
    // Paga não é pendência: a diferença está no aviso dela.
    if (guia ? guiaPagaDe(guia, vigentes) || !difere(guia, alvo) : !alvo.centavos) continue;
    if (perdeuCnpj(guia, alvo, semCnpj)) continue;
    const base = alvo ?? guia;
    semGuia.push({
      tipo: "darf_irrf",
      empresa: alvo?.nome ?? guia.nome_contribuinte,
      cnpj: base.cnpj,
      periodo_ano: base.periodo_ano,
      periodo_mes: base.periodo_mes,
      valor: (alvo?.centavos ?? 0) / 100,
      motivo: guia
        ? "Guia desatualizada em relação à folha. Informe de novo a data de pagamento."
        : "Guia ainda não emitida. Informe de novo a data de pagamento.",
    });
  }
  return [
    ...semData.map(({ folha, ...p }) => ({
      ...p,
      motivo: somadas.has(folha)
        ? "A folha mais recente está sem data de pagamento; o DARF usa a anterior."
        : "Falta a data de pagamento da folha.",
    })),
    ...semCnpj.map((p) => ({ ...p, motivo: MOTIVO_SEM_CNPJ })),
    ...semGuia,
  ];
}
