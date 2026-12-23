// Rótulos do banco e da conta de um extrato bancário.
// O backend devolve `banco` (código do OFX, ex. "0237") e `banco_nome` (ex. "Bradesco",
// pela mesma tabela do PDF). Código fora da tabela vem em `banco_nome` como veio.
// `conta` já chega mascarada com os últimos dígitos (ex. "7654").

export function nomeDoBanco({ banco, bancoNome } = {}) {
  return bancoNome || banco || '';
}

export function finalDaConta(conta) {
  return conta ? `final ${conta}` : '';
}

// "Bradesco · conta final 7654"
export function rotuloBancoConta(extrato = {}) {
  const conta = finalDaConta(extrato.conta);
  return [nomeDoBanco(extrato), conta && `conta ${conta}`].filter(Boolean).join(' · ');
}
