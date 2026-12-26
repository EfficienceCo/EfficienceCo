// Vencimento das guias (#801). Datas são strings YYYY-MM-DD e toda a conta é em UTC,
// para não depender do fuso do servidor. Fora: feriado estadual/municipal e
// prorrogação por calamidade (Res. CGSN 140/2018, art. 40-A).
import { inteiroEstrito } from "./comum.util.js";

const DIA_MS = 86_400_000;
const FERIADOS_FIXOS = ["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "12-25"];
// Em dias a partir da Páscoa: segunda e terça de Carnaval e Corpus Christi (Res. CMN
// 4.880/2020, art. 6º) e Sexta-feira Santa, que a norma não cita, mas em que não há
// expediente bancário (calendário da Febraban).
const MOVEIS = [-48, -47, -2, 60];

const paraISO = (ms) => new Date(ms).toISOString().slice(0, 10);

function lerData(dataISO) {
  const ms = typeof dataISO === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dataISO) ? Date.parse(dataISO) : NaN;
  // A volta para texto rejeita datas que o JS "conserta", como 2026-02-30.
  if (Number.isNaN(ms) || paraISO(ms) !== dataISO) {
    throw new RangeError(`Data inválida (use YYYY-MM-DD): ${dataISO}`);
  }
  return ms;
}

// Páscoa gregoriana (algoritmo de Meeus/Jones/Butcher).
function pascoa(ano) {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  return Date.UTC(ano, Math.floor(n / 31) - 1, (n % 31) + 1);
}

export function ehDiaUtilBancario(dataISO) {
  const ms = lerData(dataISO);
  const ano = Number(dataISO.slice(0, 4));
  const mesDia = dataISO.slice(5);
  const diaSemana = new Date(ms).getUTCDay();
  if (diaSemana === 0 || diaSemana === 6) return false;
  if (FERIADOS_FIXOS.includes(mesDia)) return false;
  if (mesDia === "11-20" && ano >= 2024) return false; // Lei 14.759/2023
  return !MOVEIS.includes((ms - pascoa(ano)) / DIA_MS);
}

// Dia 20 do mês seguinte, andando `passo` dias até cair em dia útil.
function dia20Seguinte(ano, mes, passo) {
  let ms = Date.UTC(ano, mes, 20); // mes é 1-12, então já aponta para o mês seguinte
  while (!ehDiaUtilBancario(paraISO(ms))) ms += passo * DIA_MS;
  return paraISO(ms);
}

// DAS: dia não útil POSTERGA (Res. CGSN 140/2018, art. 40, § 3º).
export function vencimentoDas(ano, mes) {
  const a = inteiroEstrito(ano);
  const m = inteiroEstrito(mes);
  if (a === null || a < 1000 || a > 9999 || m === null || m < 1 || m > 12) {
    throw new RangeError(`Competência inválida: ano ${ano}, mês ${mes}`);
  }
  return dia20Seguinte(a, m, 1);
}

// DARF de IRRF: conta do mês do PAGAMENTO e dia não útil ANTECIPA (Lei 11.196/2005, art. 70, I, "e").
export function vencimentoDarfIrrf(dataPagamentoISO) {
  lerData(dataPagamentoISO);
  const [ano, mes] = dataPagamentoISO.split("-").map(Number);
  return dia20Seguinte(ano, mes, -1);
}
