import express from "express";
import { exigirPerfil } from "../middlewares/permissao.middleware.js";
import { validarUuidParams } from "../middlewares/uuid.middleware.js";
import {
  listarProcessos,
  criarProcesso,
  concluirEtapaJwt,
  executarAcaoEtapaJwt,
  expirarExecucaoEtapaJwt,
  listarEtapasProntasAgente,
  concluirExecucaoEtapaAgente,
} from "../controllers/processos.controller.js";

const router = express.Router();
const validarIdEEtapa = validarUuidParams("id", "etapaId");

const todos = exigirPerfil("admin_efficience", "admin_cliente", "funcionario");
const admins = exigirPerfil("admin_efficience", "admin_cliente");

router.get("/", todos, listarProcessos);
router.post("/", admins, criarProcesso);
router.patch("/:id/etapas/:etapaId", todos, validarIdEEtapa, concluirEtapaJwt);
router.post("/:id/etapas/:etapaId/executar-acao", todos, validarIdEEtapa, executarAcaoEtapaJwt);
router.post("/:id/etapas/:etapaId/expirar-execucao", todos, validarIdEEtapa, expirarExecucaoEtapaJwt);

// Rotas do agente — autenticadas via x-licenca-token (polling)
router.get("/etapas/agente", listarEtapasProntasAgente);
router.post("/etapas/:etapaId/concluir-execucao", concluirExecucaoEtapaAgente);

console.log("[processos.routes] Rotas de processos registradas");

export default router;
