// Query da requisição só com o que foi preenchido; `undefined` quando não sobra nada.
export function montarParams(params = {}) {
  const preenchidos = Object.entries(params).filter(
    ([, valor]) => valor !== undefined && valor !== null && valor !== '',
  );

  return preenchidos.length > 0 ? Object.fromEntries(preenchidos) : undefined;
}
