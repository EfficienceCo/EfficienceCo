import express from "express";
import { receberArquivo } from "../middlewares/upload.middleware.js";
import { exigirPerfil } from "../middlewares/permissao.middleware.js";
import { validarUuidParams } from "../middlewares/uuid.middleware.js";
import {
  listarObrigacoes,
  criarObrigacao,
  atualizarObrigacao,
  deletarObrigacao,
  proximasObrigacoes,
  concluirObrigacao,
  MIME_EXTENSOES,
} from "../controllers/obrigacoes.controller.js";

const router = express.Router();
const validarId = validarUuidParams("id");

const todos = exigirPerfil("admin_efficience", "admin_cliente", "funcionario");
const admins = exigirPerfil("admin_efficience", "admin_cliente");

const uploadComprovante = receberArquivo({
  campo: "comprovante",
  limiteBytes: 10 * 1024 * 1024,
  aceitar: (file) => Object.hasOwn(MIME_EXTENSOES, file.mimetype),
  mensagemTipo: "Tipo de arquivo não permitido. Use PDF, JPEG, PNG ou WEBP.",
  mensagemTamanho: "O comprovante excede o tamanho máximo permitido (10 MB).",
});

// /proximas deve vir antes de /:id para não ser capturado como parâmetro
router.get("/proximas", todos, proximasObrigacoes);
router.get("/", todos, listarObrigacoes);
router.post("/", admins, criarObrigacao);
router.patch("/:id/concluir", admins, validarId, uploadComprovante, concluirObrigacao);
router.patch("/:id", admins, validarId, atualizarObrigacao);
router.delete("/:id", admins, validarId, deletarObrigacao);

console.log("[obrigacoes.routes] Rotas de obrigações registradas");

export default router;
