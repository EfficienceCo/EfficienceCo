import multer from "multer";

/**
 * Recebe um arquivo em memória e responde os erros do multer em português.
 * Tipo recusado e campo errado são 400. Tamanho excedido é 413, salvo `statusTamanho`.
 *
 * @param {object} opcoes
 * @param {string} opcoes.campo           nome do campo no multipart
 * @param {number} opcoes.limiteBytes
 * @param {(file) => boolean} opcoes.aceitar
 * @param {string} opcoes.mensagemTipo    resposta quando `aceitar` recusa
 * @param {string} opcoes.mensagemTamanho resposta quando passa do limite
 * @param {number} [opcoes.statusTamanho]
 */
export function receberArquivo({
  campo,
  limiteBytes,
  aceitar,
  mensagemTipo,
  mensagemTamanho,
  statusTamanho = 413,
}) {
  const receber = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: limiteBytes },
    fileFilter: (_req, file, cb) => (aceitar(file) ? cb(null, true) : cb(new Error(mensagemTipo))),
  }).single(campo);

  return function receberArquivoDaRota(req, res, next) {
    receber(req, res, (err) => {
      if (!err) return next();
      if (err.code === "LIMIT_FILE_SIZE") {
        return res.status(statusTamanho).json({ erro: mensagemTamanho });
      }
      if (err.code === "LIMIT_UNEXPECTED_FILE") {
        return res.status(400).json({ erro: `Campo de arquivo inesperado. Envie no campo '${campo}'.` });
      }
      return res.status(400).json({ erro: err.message });
    });
  };
}
