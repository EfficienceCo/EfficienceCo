import express from "express";
import { receberArquivo } from "../middlewares/upload.middleware.js";
import { exigirPerfil } from "../middlewares/permissao.middleware.js";
import { exigirLicencaAtiva } from "../middlewares/licenca.middleware.js";
import { exigirLicencaAgente } from "../middlewares/licenca-agente.middleware.js";
import { validarUuidParams } from "../middlewares/uuid.middleware.js";
import {
  baixarTemplate,
  uploadFolha,
  uploadFolhaAgente,
  calcularFolha,
  gerarSaidaFolha,
  consultarStatusFolha,
  listarProcessamentosFolha,
  baixarArquivoFolha,
} from "../controllers/folha.controller.js";

const router = express.Router();

const todos = exigirPerfil("admin_efficience", "admin_cliente", "funcionario");
const validarProcessamentoId = validarUuidParams("processamento_id");

const MIME_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const uploadPlanilha = receberArquivo({
  campo: "planilha",
  limiteBytes: 10 * 1024 * 1024,
  aceitar: (file) => file.mimetype === MIME_XLSX,
  mensagemTipo: "Tipo de arquivo não permitido. Envie um .xlsx.",
  mensagemTamanho: "Planilha excede o tamanho máximo permitido (10MB).",
  // 400 e não 413: o agente já instalado nas máquinas trata o 400 como planilha recusada.
  statusTamanho: 400,
});

router.get("/template", todos, exigirLicencaAtiva, baixarTemplate);

// Listagem do escritório — antes de /:processamento_id
router.get("/", todos, exigirLicencaAtiva, listarProcessamentosFolha);

// Web/dashboard — autenticado via JWT
router.post("/upload", todos, exigirLicencaAtiva, uploadPlanilha, uploadFolha);

// Agente — autenticado via x-licenca-token ANTES do multer (sem licença, 401 sem ler o arquivo);
// fica antes das rotas com param
router.post("/upload/agente", exigirLicencaAgente, uploadPlanilha, uploadFolhaAgente);

router.post("/:processamento_id/calcular", todos, exigirLicencaAtiva, validarProcessamentoId, calcularFolha);
router.post("/:processamento_id/gerar-saida", todos, exigirLicencaAtiva, validarProcessamentoId, gerarSaidaFolha);

// Status e download — depois de /template e /upload* para não sombrear rotas estáticas
router.get("/:processamento_id", todos, exigirLicencaAtiva, validarProcessamentoId, consultarStatusFolha);
router.get(
  "/:processamento_id/download/:arquivo",
  todos,
  exigirLicencaAtiva,
  validarProcessamentoId,
  baixarArquivoFolha,
);

console.log("[folha.routes] Rotas de folha registradas");

export default router;
