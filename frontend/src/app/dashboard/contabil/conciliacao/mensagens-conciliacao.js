// Mensagens de erro da Conciliação. Ficam fora do page.jsx para a revisão
// (dashboard/conciliacao/[id]) reaproveitar na TELA-CONC-REV (#775).

export const MENSAGEM_SEM_CONEXAO =
  'Não foi possível falar com o servidor. Verifique sua conexão e tente novamente.';

// Sem error.response o axios não recebeu resposta do backend (API fora do ar,
// conexão caiu, timeout): error.message vem em inglês ("Network Error").
export function ehErroDeRede(error) {
  if (!error || error.response) {
    return false;
  }

  return Boolean(error.request) || error.code === 'ERR_NETWORK' || error.code === 'ECONNABORTED';
}

// Só mostra o `erro` do backend (em português) ou o texto da tela. Nunca o
// error.message do axios ou do JavaScript, que vem em inglês ou em linguagem
// de programador (TELA-CONC).
export function obterMensagemErro(error, fallback = 'Não foi possível processar a solicitação.') {
  if (ehErroDeRede(error)) {
    return MENSAGEM_SEM_CONEXAO;
  }

  const erroDoBackend = error?.response?.data?.erro;
  return typeof erroDoBackend === 'string' && erroDoBackend.trim() ? erroDoBackend : fallback;
}
