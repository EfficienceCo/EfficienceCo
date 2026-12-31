// O 422 traz os campos sem dizer de qual grupo são ("dataInicio"); o grupo só vem na
// mensagem: "Campos obrigatórios ausentes em dadosAfastamento.afastamento: dataInicio".
// `rotuloDoCaminho` é do evento e traduz "dadosAfastamento.afastamento.dataInicio".
export function rotularCamposFaltando({ erro, camposFaltando } = {}, { rotuloDoCaminho } = {}) {
  if (!Array.isArray(camposFaltando)) return [];
  // Alguns grupos trazem uma nota: "dadosAdmissao (celetista)".
  const grupo = /ausentes em ([^:]+?)(?: \([^)]*\))?:/.exec(erro || '')?.[1];
  return camposFaltando.map((campo) => rotuloDoCaminho?.(`${grupo}.${campo}`) || campo);
}
