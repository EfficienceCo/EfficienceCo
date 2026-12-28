/** 400 com a mensagem de cada campo, no formato que a tela lê. */
export function responderCamposInvalidos(res, campos) {
  return res.status(400).json({ erro: Object.values(campos).join("; "), campos });
}

/** 500 com mensagem fixa; o detalhe do banco vai só para o log. */
export function falhar(res, origem, mensagem, error) {
  console.error(`[${origem}] ${mensagem}:`, error.message);
  return res.status(500).json({ erro: mensagem });
}
