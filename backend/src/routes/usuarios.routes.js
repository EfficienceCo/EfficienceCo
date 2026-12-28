import express from "express";
import { exigirPerfil, PERFIS } from "../middlewares/permissao.middleware.js";
import { validarUuidParams } from "../middlewares/uuid.middleware.js";
import {
  listarUsuarios,
  criarUsuario,
  editarUsuario,
  deletarUsuario,
} from "../controllers/usuarios.controller.js";

const router = express.Router();
const validarId = validarUuidParams("id");

const admins = exigirPerfil(PERFIS.ADMIN_EFFICIENCE, PERFIS.ADMIN_CLIENTE);

router.get("/", admins, listarUsuarios);
router.post("/", admins, criarUsuario);
router.patch("/:id", admins, validarId, editarUsuario);
router.delete("/:id", admins, validarId, deletarUsuario);

console.log("[usuarios.routes] Rotas de usuarios registradas");

export default router;
