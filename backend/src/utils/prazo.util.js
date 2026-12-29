import { hojeNoBrasil } from "./periodo.util.js";

/**
 * Dias restantes até uma data (vencimento de certificado, obrigação), contados
 * do dia de hoje no Brasil: com o servidor em UTC, depois das 21h o dia do
 * servidor já é o seguinte. `agora` injetável para testes determinísticos.
 */
export function calcularDiasRestantes(data, agora = new Date()) {
  const emUtc = (iso) => Date.parse(`${String(iso).slice(0, 10)}T00:00:00Z`);
  return Math.round((emUtc(data) - emUtc(hojeNoBrasil(agora))) / (1000 * 60 * 60 * 24));
}
