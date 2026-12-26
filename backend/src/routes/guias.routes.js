import express from "express";
import multer from "multer";
import { exigirPerfil } from "../middlewares/permissao.middleware.js";
import { validarUuidParams } from "../middlewares/uuid.middleware.js";
import { MIME_EXTENSOES } from "../utils/comum.util.js";
import {
  listarGuias,
  baixarGuiaPDF,
  baixarDocumentoOficial,
  baixarComprovante,
  anexarDocumentoOficial,
  pagarGuia,
} from "../controllers/guias.controller.js";

const router = express.Router();

const todos = exigirPerfil("admin_efficience", "admin_cliente", "funcionario");
const admins = exigirPerfil("admin_efficience", "admin_cliente");
const validarId = validarUuidParams("id");

function arquivo(campo, tipos, mensagem) {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => (tipos.includes(file.mimetype) ? cb(null, true) : cb(new Error(mensagem))),
  }).single(campo);
  return (req, res, next) => upload(req, res, (err) => (err ? res.status(400).json({ erro: err.message }) : next()));
}

const documento = arquivo("documento", ["application/pdf"], "Tipo de arquivo não permitido. Use PDF.");
const comprovante = arquivo(
  "comprovante",
  Object.keys(MIME_EXTENSOES),
  "Tipo de arquivo não permitido. Use PDF, JPEG, PNG ou WEBP.",
);

router.get("/", todos, listarGuias);
router.get("/:id/pdf", todos, validarId, baixarGuiaPDF);
router.get("/:id/documento-oficial", todos, validarId, baixarDocumentoOficial);
router.get("/:id/comprovante", todos, validarId, baixarComprovante);
router.put("/:id/documento-oficial", admins, validarId, documento, anexarDocumentoOficial);
router.patch("/:id/pagar", admins, validarId, comprovante, pagarGuia);

export default router;
