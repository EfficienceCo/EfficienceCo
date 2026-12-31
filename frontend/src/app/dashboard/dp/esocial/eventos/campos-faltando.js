// O 422 traz os campos sem dizer de qual grupo são ("dataInicio"); o grupo só vem na
// mensagem: "Campos obrigatórios ausentes em dadosAfastamento.afastamento: dataInicio".
// Às vezes a mensagem já começa pelo campo inteiro: "dadosX.grupo.campo é obrigatório".
// `rotuloDoCaminho` é do evento e traduz "dadosAfastamento.afastamento.dataInicio".
export function rotularCamposFaltando({ erro, camposFaltando } = {}, { rotuloDoCaminho } = {}) {
  if (!Array.isArray(camposFaltando)) return [];
  // Alguns grupos trazem uma nota: "dadosAdmissao (celetista)".
  const grupo = /ausentes em ([^:]+?)(?: \([^)]*\))?:/.exec(erro || '')?.[1];
  const inteiro = grupo ? undefined : /^dados[^\s:]+/.exec(erro || '')?.[0];
  return camposFaltando.map((campo) => rotuloDoCaminho?.(inteiro ?? `${grupo}.${campo}`) || campo);
}
