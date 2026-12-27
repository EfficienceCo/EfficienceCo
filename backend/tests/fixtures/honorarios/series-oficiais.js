// Séries oficiais consultadas em 27/12/2026 (IBGE agregados 1737/1736; BCB SGS 189).
// Os valores esperados saem destas séries e de conta manual, nunca do código.
export const IPCA_12M = { "202512": "4.26", "202611": "4.82" };
export const INPC_12M = { "202512": "3.90", "202611": "4.89" };

const mensal = (ano, valores) => valores.split(" ").map((valor, i) => ({
  data: `01/${String(i + 1).padStart(2, "0")}/${ano}`, valor,
}));

export const IGPM_MENSAL = [
  ...mensal(2025, "0.27 1.06 -0.34 0.24 -0.49 -1.67 -0.77 0.36 0.42 -0.36 0.27 -0.01"),
  ...mensal(2026, "0.41 -0.73 0.52 2.73 0.84 -0.50 -1.16 -0.22 1.57 1.47 1.24"),
];

/** Resposta no formato das duas APIs para a URL pedida; `publicado` permite esconder os períodos. */
export function responderFonte(endereco) {
  const url = new URL(endereco);
  if (url.hostname === "servicodados.ibge.gov.br") {
    const [, agregado, periodo] = url.pathname.match(/agregados\/(\d+)\/periodos\/(\d+)/);
    const valor = (agregado === "1737" ? IPCA_12M : INPC_12M)[periodo] ?? "...";
    return Response.json([{ resultados: [{ series: [{ serie: { [periodo]: valor } }] }] }]);
  }
  const iso = (br) => br.split("/").reverse().join("-");
  const de = iso(url.searchParams.get("dataInicial"));
  const ate = iso(url.searchParams.get("dataFinal"));
  return Response.json(IGPM_MENSAL.filter((i) => iso(i.data) >= de && iso(i.data) <= ate));
}
