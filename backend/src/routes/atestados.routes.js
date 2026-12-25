import express from "express";
import multer from "multer";
import { exigirPerfil } from "../middlewares/permissao.middleware.js";
import { exigirLicencaAgente } from "../middlewares/licenca-agente.middleware.js";
import { validarUuidParams } from "../middlewares/uuid.middleware.js";
import {
  receberDoAgente, listarAtestados, buscarAtestado, abrirArquivo, confirmar, descartar,
} from "../controllers/atestados.controller.js";

const router = express.Router();

const todos = exigirPerfil("admin_efficience", "admin_cliente", "funcionario");
const validarId = validarUuidParams("id");

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });

function receberArquivo(req, res, next) {
  upload.single("arquivo")(req, res, (err) => {
    if (!err) return next();
    const grande = err.code === "LIMIT_FILE_SIZE";
    return res.status(400).json({ erro: grande ? "Arquivo excede 10 MB" : "Envie um único arquivo no campo 'arquivo'" });
  });
}

// A licença é conferida ANTES de ler o arquivo.
router.post("/agente", exigirLicencaAgente, receberArquivo, receberDoAgente);

router.get("/", todos, listarAtestados);
router.get("/:id", todos, validarId, buscarAtestado);
router.get("/:id/arquivo", todos, validarId, abrirArquivo);
router.post("/:id/confirmar", todos, validarId, confirmar);
router.post("/:id/descartar", todos, validarId, descartar);

export default router;
