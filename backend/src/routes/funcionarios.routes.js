import express from "express";
import {
  criarFuncionario,
  listarFuncionarios,
  obterFuncionario,
  editarFuncionario,
  desligarFuncionario,
} from "../controllers/funcionarios.controller.js";
import { exigirPerfil } from "../middlewares/permissao.middleware.js";
import { validarUuidParams } from "../middlewares/uuid.middleware.js";
import { PERFIS } from "../config/perfis.js";

const router = express.Router();
const validarId = validarUuidParams("id");

// Todos os endpoints exigem autenticação. Só administradores podem alterar
// vínculos; funcionários autenticados podem consultar os dados do próprio cliente.
const todos = exigirPerfil(
  PERFIS.ADMIN_EFFICIENCE,
  PERFIS.ADMIN_CLIENTE,
  PERFIS.FUNCIONARIO,
);
const admins = exigirPerfil(PERFIS.ADMIN_EFFICIENCE, PERFIS.ADMIN_CLIENTE);

router.post("/", admins, criarFuncionario);
router.get("/", todos, listarFuncionarios);
router.get("/:id", todos, validarId, obterFuncionario);
router.patch("/:id/desligar", admins, validarId, desligarFuncionario);
router.patch("/:id", admins, validarId, editarFuncionario);

export default router;
