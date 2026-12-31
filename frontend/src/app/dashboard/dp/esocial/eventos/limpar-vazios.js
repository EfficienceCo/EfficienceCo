export function limparVazios(objeto) {
  const saida = {};
  for (const [chave, valor] of Object.entries(objeto)) {
    if (valor === '' || valor === null || valor === undefined) continue;
    saida[chave] = valor;
  }
  return Object.keys(saida).length ? saida : undefined;
}
