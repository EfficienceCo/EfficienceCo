// O 422 traz os campos sem dizer de qual grupo são ("dataInicio"); o grupo só vem na
// mensagem: "Campos obrigatórios ausentes em dadosAfastamento.afastamento: dataInicio".
export function rotularCamposFaltando({ erro, camposFaltando } = {}, { ROTULOS, CAMINHOS } = {}) {
  if (!Array.isArray(camposFaltando)) return [];
  const grupo = /ausentes em ([^:]+):/.exec(erro || '')?.[1];
  return camposFaltando.map((campo) => ROTULOS?.[CAMINHOS?.[`${grupo}.${campo}`]] || campo);
}
