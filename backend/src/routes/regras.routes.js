import express from "express";
import { exigirPerfil, PERFIS } from "../middlewares/permissao.middleware.js";
import { validarUuidParams } from "../middlewares/uuid.middleware.js";
import {
  buscarRegras,
  buscarVersaoRegras,
  listarRegras,
  criarRegra,
  atualizarRegra,
  deletarRegra,
} from "../controllers/regras.controller.js";

const router = express.Router();
const validarId = validarUuidParams("id");

const admins = exigirPerfil(PERFIS.ADMIN_EFFICIENCE, PERFIS.ADMIN_CLIENTE);

// Rotas admin — autenticadas via JWT
router.get("/", admins, listarRegras);
router.post("/", admins, criarRegra);
router.patch("/:id", admins, validarId, atualizarRegra);
router.delete("/:id", admins, validarId, deletarRegra);

// Rotas do agente — autenticadas via x-licenca-token
router.get("/:clienteId/versao", buscarVersaoRegras);
router.get("/:clienteId", buscarRegras);

console.log("[regras.routes] Rotas de regras registradas");

export default router;
