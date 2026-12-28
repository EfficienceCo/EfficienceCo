import express from "express";
import {
  criarCertificado,
  listarCertificados,
  obterCertificado,
  editarCertificado,
  iniciarRenovacaoCertificado,
  atualizarRenovacaoCertificado,
} from "../controllers/certificados.controller.js";
import { exigirPerfil } from "../middlewares/permissao.middleware.js";
import { validarUuidParams } from "../middlewares/uuid.middleware.js";
import { PERFIS } from "../config/perfis.js";

const router = express.Router();
const validarId = validarUuidParams("id");

const todos = exigirPerfil(
  PERFIS.ADMIN_EFFICIENCE,
  PERFIS.ADMIN_CLIENTE,
  PERFIS.FUNCIONARIO,
);
const admins = exigirPerfil(PERFIS.ADMIN_EFFICIENCE, PERFIS.ADMIN_CLIENTE);

router.post("/", admins, criarCertificado);
router.get("/", todos, listarCertificados);
router.get("/:id", todos, validarId, obterCertificado);
router.patch("/:id/renovacao", admins, validarId, atualizarRenovacaoCertificado);
router.patch("/:id", admins, validarId, editarCertificado);
router.post("/:id/iniciar-renovacao", admins, validarId, iniciarRenovacaoCertificado);

export default router;
