import express from "express";
import { exigirPerfil } from "../middlewares/permissao.middleware.js";
import { validarUuidParams } from "../middlewares/uuid.middleware.js";
import {
  listarAfastamentos, consultarParaFolha, buscarAfastamento, confirmarRetorno, concluirPericia,
  cancelar, gerarEventoS2230,
} from "../controllers/afastamentos.controller.js";

const router = express.Router();

const todos = exigirPerfil("admin_efficience", "admin_cliente", "funcionario");
// S-2230 é obrigação legal, e cancelar pode apagar o rascunho dele: só admins (como /eventos-esocial).
const admins = exigirPerfil("admin_efficience", "admin_cliente");
const validarId = validarUuidParams("id");

router.get("/", todos, listarAfastamentos);
router.get("/folha", todos, consultarParaFolha); // antes de /:id
router.get("/:id", todos, validarId, buscarAfastamento);
router.post("/:id/retorno", todos, validarId, confirmarRetorno);
router.post("/:id/pericia/concluir", todos, validarId, concluirPericia);
router.post("/:id/cancelar", admins, validarId, cancelar);
router.post("/:id/s2230", admins, validarId, gerarEventoS2230);

export default router;
