import express from "express";
import { receberArquivo } from "../middlewares/upload.middleware.js";
import { exigirPerfil } from "../middlewares/permissao.middleware.js";
import { validarUuidParams } from "../middlewares/uuid.middleware.js";
import {
  criarRascunho,
  listarEventos,
  detalharEvento,
  aprovarEvento,
  baixarXml,
  transmitirEvento,
} from "../controllers/eventos-esocial.controller.js";

const router = express.Router();
const validarId = validarUuidParams("id");

const receberCertificado = receberArquivo({
  campo: "certificado",
  limiteBytes: 512 * 1024,
  aceitar: (file) => /\.(pfx|p12)$/i.test(file.originalname),
  mensagemTipo: "Tipo de arquivo não permitido. Envie um certificado .pfx ou .p12.",
  mensagemTamanho: "O certificado excede o tamanho máximo permitido (512 KB).",
});

const todos = exigirPerfil("admin_efficience", "admin_cliente", "funcionario");
// Criar e aprovar evento do eSocial geram/liberam uma obrigação legal —
// mesmo padrão de apuracoes.routes.js: admins, não abertas a 'funcionario'.
const admins = exigirPerfil("admin_efficience", "admin_cliente");

router.post("/", admins, criarRascunho);
router.get("/", todos, listarEventos);
router.get("/:id", todos, validarId, detalharEvento);
router.get("/:id/xml", todos, validarId, baixarXml);
router.patch("/:id/aprovar", admins, validarId, aprovarEvento);
router.post("/:id/transmitir", admins, validarId, receberCertificado, transmitirEvento);

console.log("[eventos-esocial.routes] Rotas de eventos do eSocial registradas");

export default router;
