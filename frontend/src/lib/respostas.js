// A API devolve a lista solta ou dentro de `data`, `items` ou de uma chave com o nome do recurso.
export function normalizarLista(payload, chave) {
  if (Array.isArray(payload)) {
    return payload;
  }

  const candidatas = [payload?.data, payload?.items, chave ? payload?.[chave] : null];
  return candidatas.find(Array.isArray) || [];
}

export function obterIdCliente(cliente) {
  return cliente?.id || cliente?.cliente_id || cliente?.clienteId || '';
}

export function obterNomeCliente(cliente) {
  return cliente?.nome || cliente?.razao_social || cliente?.email || obterIdCliente(cliente);
}
