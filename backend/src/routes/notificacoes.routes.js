import express from "express";
import { exigirPerfil } from "../middlewares/permissao.middleware.js";
import { validarUuidParams } from "../middlewares/uuid.middleware.js";
import { listarNotificacoes, marcarComoLida } from "../controllers/notificacoes.controller.js";

const router = express.Router();
const validarId = validarUuidParams("id");

const todos = exigirPerfil("admin_efficience", "admin_cliente", "funcionario");

router.get("/", todos, listarNotificacoes);
router.patch("/:id/lida", todos, validarId, marcarComoLida);

console.log("[notificacoes.routes] Rotas de notificações registradas");

export default router;
