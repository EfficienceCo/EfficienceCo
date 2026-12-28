import express from "express";
import { exigirPerfil } from "../middlewares/permissao.middleware.js";
import { exigirLicencaAgente } from "../middlewares/licenca-agente.middleware.js";
import { validarUuidParams } from "../middlewares/uuid.middleware.js";
import {
  listarEmpresas,
  criarEmpresa,
  atualizarEmpresa,
  listarDocumentos,
  criarDocumento,
  atualizarDocumento,
  listarPendencias,
  marcarPendencia,
  enviarLembrete,
  listarHistorico,
  buscarConfig,
  salvarConfig,
  registrarRecebimento,
} from "../controllers/cobranca-documentos.controller.js";

const router = express.Router();

const todos = exigirPerfil("admin_efficience", "admin_cliente", "funcionario");
const admins = exigirPerfil("admin_efficience", "admin_cliente");
const validarId = validarUuidParams("id");

router.post("/recebimentos", exigirLicencaAgente, registrarRecebimento);

router.get("/empresas", todos, listarEmpresas);
router.post("/empresas", admins, criarEmpresa);
router.patch("/empresas/:id", admins, validarId, atualizarEmpresa);
router.get("/empresas/:id/documentos", todos, validarId, listarDocumentos);
router.post("/empresas/:id/documentos", admins, validarId, criarDocumento);
router.post("/empresas/:id/lembrete", admins, validarId, enviarLembrete);
router.patch("/documentos/:id", admins, validarId, atualizarDocumento);
router.get("/pendencias", todos, listarPendencias);
router.patch("/pendencias/:id", admins, validarId, marcarPendencia);
router.get("/historico", todos, listarHistorico);
router.get("/config", todos, buscarConfig);
router.put("/config", admins, salvarConfig);

export default router;
