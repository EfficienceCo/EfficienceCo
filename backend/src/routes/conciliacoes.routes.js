import express from "express";
import { receberArquivo } from "../middlewares/upload.middleware.js";
import { exigirPerfil } from "../middlewares/permissao.middleware.js";
import { validarUuidParams } from "../middlewares/uuid.middleware.js";
import {
  criarConciliacaoExtrato,
  listarTransacoesExtrato,
  buscarExtratoAtual,
  criarConciliacao,
  listarConciliacoes,
  buscarConciliacao,
  confirmarPar,
  rejeitarPar,
  concluirConciliacao,
  gerarRelatorioConciliacao,
} from "../controllers/conciliacoes.controller.js";

const router = express.Router();

const todos = exigirPerfil("admin_efficience", "admin_cliente", "funcionario");
const validarId = validarUuidParams("id");
const validarIdEParId = validarUuidParams("id", "pareId");

const LIMITE_OFX_MB = 10;

const uploadExtrato = receberArquivo({
  campo: "arquivo",
  limiteBytes: LIMITE_OFX_MB * 1024 * 1024,
  aceitar: (file) => /\.ofx$/i.test(file.originalname),
  mensagemTipo: "Tipo de arquivo não permitido. Envie um arquivo .ofx.",
  mensagemTamanho: `O arquivo excede o tamanho máximo permitido (${LIMITE_OFX_MB} MB).`,
});

router.post("/extrato", todos, uploadExtrato, criarConciliacaoExtrato);
router.get("/extrato", todos, buscarExtratoAtual);
router.get("/extrato/:id/transacoes", todos, validarId, listarTransacoesExtrato);
router.post("/", todos, criarConciliacao);
router.get("/", todos, listarConciliacoes);
router.patch("/:id/pares/:pareId/confirmar", todos, validarIdEParId, confirmarPar);
router.patch("/:id/pares/:pareId/rejeitar", todos, validarIdEParId, rejeitarPar);
router.post("/:id/concluir", todos, validarId, concluirConciliacao);
router.get("/:id/relatorio", todos, validarId, gerarRelatorioConciliacao);
router.get("/:id", todos, validarId, buscarConciliacao);

console.log("[conciliacoes.routes] Rotas de conciliação bancária registradas");

export default router;
