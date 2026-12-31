// Leitura e escrita por caminho ("endereco.cep", "dependentes.0.nome") em formulários aninhados.

export function lerCaminho(objeto, caminho) {
  return caminho.split('.').reduce((atual, chave) => atual?.[chave], objeto);
}

export function gravarCaminho(objeto, caminho, valor) {
  const [chave, ...resto] = caminho.split('.');
  const copia = Array.isArray(objeto) ? [...objeto] : { ...objeto };
  copia[chave] = resto.length ? gravarCaminho(objeto?.[chave], resto.join('.'), valor) : valor;
  return copia;
}
