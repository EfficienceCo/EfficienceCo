import express from "express";
import { exigirPerfil } from "../middlewares/permissao.middleware.js";
import { listarPlanoContas, aplicarPlanoPadrao, criarConta } from "../controllers/plano-contas.controller.js";

const router = express.Router();

const todos = exigirPerfil("admin_efficience", "admin_cliente", "funcionario");

router.get("/", todos, listarPlanoContas);
router.post("/", todos, criarConta);
router.post("/padrao", todos, aplicarPlanoPadrao);

export default router;
