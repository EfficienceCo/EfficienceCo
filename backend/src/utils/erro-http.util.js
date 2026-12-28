/** Erro de regra com a resposta HTTP pronta. Quem não é ErroHttp vira 500 em `responder`. */
export class ErroHttp extends Error {
  constructor(status, erro, extra = {}) {
    super(erro);
    this.status = status;
    this.corpo = { erro, ...extra };
  }
}

/** Handler do Express a partir de uma função que devolve [status, corpo] ou lança. */
export function responder(origem, mensagem500, executar) {
  return async (req, res) => {
    try {
      const [status, corpo] = await executar(req);
      return res.status(status).json(corpo);
    } catch (erro) {
      if (erro instanceof ErroHttp) return res.status(erro.status).json(erro.corpo);
      console.error(`[${origem}] ${mensagem500}:`, erro.message);
      return res.status(500).json({ erro: mensagem500 });
    }
  };
}

/** Resultado do supabase-js: devolve `data` ou lança o erro do banco. */
export async function exigirDados(consulta) {
  const { data, error } = await consulta;
  if (error) throw error;
  return data;
}
