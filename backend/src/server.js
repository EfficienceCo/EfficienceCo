console.log("[server.js] Arquivo server.js foi carregado");

console.log("[server.js] Carregando dotenv...");
import "dotenv/config";
console.log("[server.js] dotenv carregado com sucesso");

console.log("[server.js] Validando config eSocial...");
import "./config/esocial-ambiente.config.js";
console.log("[server.js] Config eSocial OK");

console.log("[server.js] Importando app.js...");
import app from "./app.js";
console.log("[server.js] app.js importado com sucesso");

import { iniciarJobFolhaMensal } from "./jobs/folha-mensal.job.js";
import { iniciarJobAlertasCertificados } from "./jobs/certificados-alertas.job.js";
import { iniciarJobObrigacoesAtrasadas } from "./jobs/obrigacoes-atraso.job.js";
import { iniciarJobAlertasObrigacoes } from "./jobs/obrigacoes-alertas.job.js";
import { iniciarJobReajusteHonorarios } from "./jobs/honorarios-reajuste.job.js";
import { iniciarJobCobrancaDocumentos } from "./jobs/cobranca-documentos.job.js";

const PORT = process.env.PORT;
console.log(`[server.js] PORT lida do .env: ${PORT}`);

iniciarJobFolhaMensal();
iniciarJobAlertasCertificados();
iniciarJobObrigacoesAtrasadas();
iniciarJobAlertasObrigacoes();
iniciarJobReajusteHonorarios();
iniciarJobCobrancaDocumentos();

console.log("[server.js] Iniciando app.listen()...");
app.listen(PORT, () => {
  console.log(`[server.js] Servidor rodando na porta ${PORT}`);
  console.log(`[server.js] Teste em: http://localhost:${PORT}/health`);
});
