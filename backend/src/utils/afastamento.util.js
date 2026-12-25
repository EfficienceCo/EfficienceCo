// Regra dos 15 dias do afastamento por doença (#799). Sem banco e sem relógio.
//
// Fontes: Lei 8.213/1991 art. 60; Decreto 3.048/1999 arts. 72 e 75; manual do eSocial
// (S-2230, prazo de envio e itens 5.1 e 5.2). `data_fim` é sempre o ÚLTIMO DIA afastado.
import { ultimoDiaDoMes } from "./periodo.util.js";

export const DIAS_DO_EMPREGADOR = 15;
// Decreto 3.048 art. 75: 60 dias contados do RETORNO. O manual do eSocial conta do término
// (um dia antes). Decisão D12 da #799; confirmar com o contador muda só aqui.
export const JANELA_MESMA_DOENCA_DIAS = 60;

const DIA_MS = 86_400_000;
const paraMs = (iso) => Date.parse(`${iso}T00:00:00Z`);

export function somarDias(iso, dias) {
  return new Date(paraMs(iso) + dias * DIA_MS).toISOString().slice(0, 10);
}

export function diasEntre(de, ate) {
  return Math.round((paraMs(ate) - paraMs(de)) / DIA_MS);
}

export function contarDias(inicio, fim) {
  return diasEntre(inicio, fim) + 1;
}

/** Só empregado (1XX) tem os 15 dias pagos pela empresa; o doméstico (104) não. */
export function regraDos15DiasSeAplica(categoria) {
  const codigo = String(categoria ?? "").trim();
  return /^1\d{2}$/.test(codigo) && codigo !== "104";
}

/** O anterior terminou antes do novo início e o retorno foi há no máximo 60 dias. */
export function dentroDaJanela(anterior, dataInicio) {
  if (anterior.data_fim >= dataInicio) return false;
  return diasEntre(somarDias(anterior.data_fim, 1), dataInicio) <= JANELA_MESMA_DOENCA_DIAS;
}

function anterioresNaJanela(afastamento, porId) {
  const cadeia = [];
  const vistos = new Set([afastamento.id]);
  let atual = porId.get(afastamento.anterior_id);
  while (atual && !vistos.has(atual.id)) {
    vistos.add(atual.id);
    if (dentroDaJanela(atual, afastamento.data_inicio)) cadeia.push(atual);
    atual = porId.get(atual.anterior_id);
  }
  return cadeia;
}

/**
 * Calcula todos os afastamentos de UM funcionário.
 * @param {Array<{id, data_inicio, data_fim, anterior_id}>} afastamentos
 * @returns {Map<string, object>} id -> { dias, retorno, dias_anteriores, dias_empresa, dias_inss,
 *   inicio_inss, anteriores }
 */
export function calcularAfastamentos(afastamentos) {
  const porId = new Map(afastamentos.map((a) => [a.id, a]));
  const calculos = new Map();
  const ordenados = [...afastamentos].sort((a, b) => a.data_inicio.localeCompare(b.data_inicio));

  for (const a of ordenados) {
    const anteriores = anterioresNaJanela(a, porId);
    const diasAnteriores = anteriores.reduce((soma, x) => soma + contarDias(x.data_inicio, x.data_fim), 0);
    // Depois de benefício pela mesma doença a empresa não paga outros 15 dias (art. 75 §3º).
    const jaTeveBeneficio = anteriores.some((x) => calculos.get(x.id)?.dias_inss > 0);
    const dias = contarDias(a.data_inicio, a.data_fim);
    const diasEmpresa = jaTeveBeneficio
      ? 0
      : Math.min(dias, Math.max(0, DIAS_DO_EMPREGADOR - diasAnteriores));
    const diasInss = dias - diasEmpresa;
    calculos.set(a.id, {
      dias,
      retorno: somarDias(a.data_fim, 1),
      dias_anteriores: diasAnteriores,
      dias_empresa: diasEmpresa,
      dias_inss: diasInss,
      inicio_inss: diasInss > 0 ? somarDias(a.data_inicio, diasEmpresa) : null,
      anteriores: anteriores.map((x) => x.id),
    });
  }
  return calculos;
}

/** Término: até o dia 15 do mês seguinte ao do retorno. */
export function prazoTermino(dataFim) {
  const [ano, mes] = somarDias(dataFim, 1).split("-").map(Number);
  return somarDias(ultimoDiaDoMes(ano, mes), 15);
}

/**
 * O que é devido hoje para os afastamentos de UM funcionário.
 * `inicioGerado`: ids que já têm S-2230 de início gerado (o fim deles é sempre outro evento).
 * @returns {Array<{afastamento_id, tipo, prazo}>}
 */
export function planejarPendencias(afastamentos, calculos, { inicioGerado = new Set() } = {}) {
  // Quando a soma chega ao INSS, o eSocial exige este e os anteriores que a compuseram (item 5.2).
  // O prazo é o dia que completa 16, que é o próprio início do INSS.
  const prazoEnvio = new Map();
  for (const [id, calculo] of calculos) {
    if (!calculo.inicio_inss) continue;
    for (const alvo of [id, ...calculo.anteriores]) {
      const atual = prazoEnvio.get(alvo);
      if (!atual || calculo.inicio_inss < atual) prazoEnvio.set(alvo, calculo.inicio_inss);
    }
  }

  const pendencias = [];
  for (const a of afastamentos) {
    const calculo = calculos.get(a.id);
    const prazo = prazoEnvio.get(a.id);
    const adicionar = (tipo, quando) => pendencias.push({ afastamento_id: a.id, tipo, prazo: quando });

    if (calculo.inicio_inss) adicionar("pericia", calculo.inicio_inss);
    if (calculo.dias > DIAS_DO_EMPREGADOR || inicioGerado.has(a.id)) {
      if (prazo) adicionar("s2230_inicio", prazo);
      if (a.retorno_confirmado_em) adicionar("s2230_termino", prazoTermino(a.data_fim));
    } else if (prazo) {
      adicionar("s2230_completo", prazo);
    }
  }
  return pendencias;
}

/** Dias de um intervalo (inclusive) que caem no mês. */
function diasNoIntervalo(inicio, fim, primeiro, ultimo) {
  const de = inicio > primeiro ? inicio : primeiro;
  const ate = fim < ultimo ? fim : ultimo;
  return de > ate ? 0 : contarDias(de, ate);
}

/** Quantos dias do afastamento, no mês, são da empresa e quantos são do INSS. */
export function diasNoMes(afastamento, calculo, ano, mes) {
  const primeiro = `${ano}-${String(mes).padStart(2, "0")}-01`;
  const ultimo = ultimoDiaDoMes(ano, mes);
  const { data_inicio: inicio, data_fim: fim } = afastamento;
  return {
    dias_empresa: calculo.dias_empresa
      ? diasNoIntervalo(inicio, somarDias(inicio, calculo.dias_empresa - 1), primeiro, ultimo)
      : 0,
    dias_inss: calculo.inicio_inss ? diasNoIntervalo(calculo.inicio_inss, fim, primeiro, ultimo) : 0,
  };
}
