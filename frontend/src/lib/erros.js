// Mensagem de erro que a tela mostra ao contador: sempre em português.

export const MENSAGEM_SEM_CONEXAO =
  'Não foi possível falar com o servidor. Verifique sua conexão e tente novamente.';

// Erro lançado pela própria tela, com texto pronto para o usuário.
export class ErroDeTela extends Error {}

// Sem error.response o axios não recebeu resposta do backend (API fora do ar,
// conexão caiu, timeout): error.message vem em inglês ("Network Error").
export function ehErroDeRede(error) {
  if (!error || error.response) {
    return false;
  }

  return Boolean(error.request) || error.code === 'ERR_NETWORK' || error.code === 'ECONNABORTED';
}

// Só mostra o texto do backend (em português) ou o da tela. Nunca o
// error.message do axios ou do JavaScript, que vem em inglês ou em linguagem
// de programador (TELA-CONC).
export function obterMensagemErro(error, fallback = 'Não foi possível processar a solicitação.') {
  if (error instanceof ErroDeTela) {
    return error.message;
  }

  if (ehErroDeRede(error)) {
    return MENSAGEM_SEM_CONEXAO;
  }

  const doBackend = error?.response?.data?.erro || error?.response?.data?.message;
  return typeof doBackend === 'string' && doBackend.trim() ? doBackend : fallback;
}
