import { validarTokenLicenca } from "../services/licenca.service.js";

// Autentica o agente local pelo x-licenca-token ANTES de qualquer parse de corpo (multipart):
// quem não tem licença válida recebe 401 sem que a planilha seja lida. A licença fica em
// req.licenca para o controller usar o cliente_id.
export async function exigirLicencaAgente(req, res, next) {
  const licenca = await licencaDoAgente(req, res);
  if (!licenca) return;

  req.licenca = licenca;
  next();
}

// Para o handler que valida a licença ele mesmo: devolve a licença, ou responde 401 e devolve null.
export async function licencaDoAgente(req, res) {
  const licenca = await validarTokenLicenca(req.headers["x-licenca-token"]);
  if (!licenca) res.status(401).json({ erro: "Token de licença inválido ou expirado" });
  return licenca;
}
