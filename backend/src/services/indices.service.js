// Índices oficiais de reajuste, acumulados em 12 meses. Nunca inventa número:
// período não publicado ou fonte fora do ar vira IndiceIndisponivel.
import { arredondar, chaveMes } from "../utils/comum.util.js";
import { ultimoDiaDoMes } from "../utils/periodo.util.js";

const TIMEOUT_MS = 10_000;
const NUMERO = /^-?\d+(\.\d+)?$/;
// IBGE (API de agregados): acumulado em 12 meses já publicado pronto.
const IBGE = { IPCA: { agregado: 1737, variavel: 2265 }, INPC: { agregado: 1736, variavel: 2292 } };
// IGP-M (FGV): série mensal republicada pelo Banco Central.
const SGS_IGPM = 189;

export class IndiceIndisponivel extends Error {}

/** 12 meses encerrados no mês anterior ao da data-base (YYYY-MM-DD). */
export function janelaDoIndice(dataBase) {
  const [ano, mes] = dataBase.split("-").map(Number);
  const data = (deslocamento) => new Date(Date.UTC(ano, mes - 1 + deslocamento, 1));
  const inicio = data(-12);
  const fim = data(-1);
  return {
    inicio: inicio.toISOString().slice(0, 10),
    fim: ultimoDiaDoMes(fim.getUTCFullYear(), fim.getUTCMonth() + 1),
  };
}

async function baixarJson(buscar, url) {
  try {
    const resposta = await buscar(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
    return await resposta.json();
  } catch (erro) {
    console.error("[indices.service] Fonte do índice indisponível:", erro.message);
    throw new IndiceIndisponivel("Fonte oficial do índice indisponível no momento");
  }
}

async function acumuladoIbge(buscar, { agregado, variavel }, fim) {
  const periodo = fim.slice(0, 7).replace("-", "");
  const corpo = await baixarJson(
    buscar,
    `https://servicodados.ibge.gov.br/api/v3/agregados/${agregado}/periodos/${periodo}/variaveis/${variavel}?localidades=N1[all]`,
  );
  const valor = corpo?.[0]?.resultados?.[0]?.series?.[0]?.serie?.[periodo];
  if (typeof valor !== "string" || !NUMERO.test(valor)) {
    throw new IndiceIndisponivel(`Índice de ${fim.slice(5, 7)}/${fim.slice(0, 4)} ainda não publicado`);
  }
  return Number(valor);
}

async function acumuladoIgpm(buscar, { inicio, fim }) {
  const br = (iso) => iso.split("-").reverse().join("/");
  const corpo = await baixarJson(
    buscar,
    `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${SGS_IGPM}/dados?formato=json&dataInicial=${br(inicio)}&dataFinal=${br(fim)}`,
  );
  const porMes = new Map(
    (Array.isArray(corpo) ? corpo : []).map((item) => [String(item?.data).slice(3), item?.valor]),
  );
  const [ano, mes] = inicio.split("-").map(Number);
  let fator = 1;
  for (let i = 0; i < 12; i += 1) {
    const atual = new Date(Date.UTC(ano, mes - 1 + i, 1));
    const [a, m] = chaveMes(atual.getUTCFullYear(), atual.getUTCMonth() + 1).split("-");
    const valor = porMes.get(`${m}/${a}`);
    if (typeof valor !== "string" || !NUMERO.test(valor)) {
      throw new IndiceIndisponivel(`IGP-M de ${m}/${a} ainda não publicado`);
    }
    fator *= 1 + Number(valor) / 100;
  }
  // Compor mensais já arredondadas pode divergir 0,01 p.p. do acumulado divulgado pela FGV.
  return arredondar((fator - 1) * 100);
}

/** Percentual acumulado (2 casas) do índice na janela { inicio, fim }. */
export function buscarAcumulado(indice, janela, buscar = globalThis.fetch) {
  if (indice === "IGPM") return acumuladoIgpm(buscar, janela);
  return acumuladoIbge(buscar, IBGE[indice], janela.fim);
}
