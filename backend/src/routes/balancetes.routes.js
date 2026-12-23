import express from "express";
import { exigirPerfil } from "../middlewares/permissao.middleware.js";
import { validarUuidParams } from "../middlewares/uuid.middleware.js";
import {
  gerarBalancete,
  listarBalancetes,
  buscarBalancete,
  baixarBalancetePDF,
  reabrirBalancete,
} from "../controllers/balancetes.controller.js";

const router = express.Router();

const todos = exigirPerfil("admin_efficience", "admin_cliente", "funcionario");
const admins = exigirPerfil("admin_efficience", "admin_cliente");
const validarId = validarUuidParams("id");

router.post("/", todos, gerarBalancete);
router.get("/", todos, listarBalancetes);
router.get("/:id", todos, validarId, buscarBalancete);
router.get("/:id/pdf", todos, validarId, baixarBalancetePDF);
router.post("/:id/reabrir", admins, validarId, reabrirBalancete);

export default router;
