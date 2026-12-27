import express from "express";
import { exigirPerfil } from "../middlewares/permissao.middleware.js";
import { validarUuidParams } from "../middlewares/uuid.middleware.js";
import {
  listarHonorarios,
  criarHonorario,
  atualizarHonorario,
  historicoDoHonorario,
  listarReajustes,
  calcularReajustes,
  editarProposta,
  confirmarReajuste,
  baixarAditivo,
} from "../controllers/honorarios.controller.js";

const router = express.Router();

const todos = exigirPerfil("admin_efficience", "admin_cliente", "funcionario");
const admins = exigirPerfil("admin_efficience", "admin_cliente");
const validarId = validarUuidParams("id");

router.get("/", todos, listarHonorarios);
router.post("/", admins, criarHonorario);
router.get("/reajustes", todos, listarReajustes);
router.post("/reajustes/calcular", admins, calcularReajustes);
router.patch("/reajustes/:id", admins, validarId, editarProposta);
router.post("/reajustes/:id/confirmar", admins, validarId, confirmarReajuste);
router.get("/reajustes/:id/aditivo", todos, validarId, baixarAditivo);
router.patch("/:id", admins, validarId, atualizarHonorario);
router.get("/:id/reajustes", todos, validarId, historicoDoHonorario);

export default router;
