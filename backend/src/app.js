console.log("[app.js] Arquivo app.js foi carregado");

console.log("[app.js] Importando express...");
import express from "express";
import cors from "cors";
console.log("[app.js] Express importado com sucesso");

import authRoutes from "./routes/auth.routes.js";
import clientesRoutes from "./routes/clientes.routes.js";
import usuariosRoutes from "./routes/usuarios.routes.js";
import licencaRoutes from "./routes/licenca.routes.js";
import regrasRoutes from "./routes/regras.routes.js";
import eventosRoutes from "./routes/eventos.routes.js";
import eventosEsocialRoutes from "./routes/eventos-esocial.routes.js";
import obrigacoesRoutes from "./routes/obrigacoes.routes.js";
import processosRoutes from "./routes/processos.routes.js";
import notificacoesRoutes from "./routes/notificacoes.routes.js";
import folhaRoutes from "./routes/folha.routes.js";
import funcionariosRoutes from "./routes/funcionarios.routes.js";
import lancamentosFiscaisRoutes from "./routes/lancamentos-fiscais.routes.js";
import lancamentosContabeisRoutes from "./routes/lancamentos-contabeis.routes.js";
import conciliacoesRoutes from "./routes/conciliacoes.routes.js";
import eficienciaRoutes from "./routes/eficiencia.routes.js";
import apuracoesRoutes from "./routes/apuracoes.routes.js";
import certificadosRoutes from "./routes/certificados.routes.js";
import planoContasRoutes from "./routes/plano-contas.routes.js";
import balancetesRoutes from "./routes/balancetes.routes.js";
import honorariosRoutes from "./routes/honorarios.routes.js";
import cobrancaDocumentosRoutes from "./routes/cobranca-documentos.routes.js";
import { tratarErro } from "./middlewares/erro.middleware.js";

console.log("[app.js] Criando instancia do app...");
const app = express();
console.log("[app.js] Instancia do app criada");

app.use(
  cors({
    origin: process.env.FRONTEND_URL,
    exposedHeaders: ["Content-Disposition"],
  }),
);

console.log("[app.js] Registrando middleware express.json()...");
app.use(express.json());
console.log("[app.js] Middleware express.json() registrado");

console.log("[app.js] Registrando rota GET /health...");
app.get("/health", (req, res) => {
  console.log(`[app.js] Requisicao recebida: ${req.method} ${req.url}`);
  console.log('[app.js] Enviando resposta { status: "ok" }');
  res.json({ status: "ok" });
  console.log("[app.js] Resposta enviada com sucesso");
});
console.log("[app.js] Rota GET /health registrada");

console.log("[app.js] Registrando rotas de autenticacao...");
app.use("/auth", authRoutes);
console.log("[app.js] Rota /auth registrada");

app.use("/clientes", clientesRoutes);
console.log("[app.js] Rota /clientes registrada");

console.log("[app.js] Registrando rotas de usuarios...");
app.use("/usuarios", usuariosRoutes);
console.log("[app.js] Rota /usuarios registrada");

app.use("/licenca", licencaRoutes);
console.log("[app.js] Rota /licenca registrada");

app.use("/regras", regrasRoutes);
console.log("[app.js] Rota /regras registrada");

app.use("/eventos", eventosRoutes);
console.log("[app.js] Rota /eventos registrada");

app.use("/eventos-esocial", eventosEsocialRoutes);
console.log("[app.js] Rota /eventos-esocial registrada");

app.use("/obrigacoes", obrigacoesRoutes);
console.log("[app.js] Rota /obrigacoes registrada");

app.use("/processos", processosRoutes);
console.log("[app.js] Rota /processos registrada");

app.use("/notificacoes", notificacoesRoutes);
console.log("[app.js] Rota /notificacoes registrada");

app.use("/folha", folhaRoutes);
console.log("[app.js] Rota /folha registrada");

app.use("/funcionarios", funcionariosRoutes);
console.log("[app.js] Rota /funcionarios registrada");

app.use("/lancamentos-fiscais", lancamentosFiscaisRoutes);
console.log("[app.js] Rota /lancamentos-fiscais registrada");

app.use("/lancamentos-contabeis", lancamentosContabeisRoutes);
console.log("[app.js] Rota /lancamentos-contabeis registrada");

app.use("/conciliacoes", conciliacoesRoutes);
console.log("[app.js] Rota /conciliacoes registrada");

app.use("/eficiencia", eficienciaRoutes);
console.log("[app.js] Rota /eficiencia registrada");

app.use("/apuracoes", apuracoesRoutes);
console.log("[app.js] Rota /apuracoes registrada");

app.use("/certificados", certificadosRoutes);
console.log("[app.js] Rota /certificados registrada");

app.use("/plano-contas", planoContasRoutes);
app.use("/balancetes", balancetesRoutes);
app.use("/honorarios", honorariosRoutes);
app.use("/cobranca-documentos", cobrancaDocumentosRoutes);

app.use(tratarErro);

console.log("[app.js] Exportando app...");
export default app;
