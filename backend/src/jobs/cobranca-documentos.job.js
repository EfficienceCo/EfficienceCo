import cron from "node-cron";
import { executarCobrancas } from "../services/cobranca-documentos.service.js";
import { emailConfigurado } from "../services/email.service.js";

export function iniciarJobCobrancaDocumentos() {
  // De hora em hora: recupera a etapa do dia depois de parada e repete o que não saiu.
  cron.schedule("0 8-18 * * *", async () => {
    try {
      console.log("[cobranca-documentos.job]", await executarCobrancas());
    } catch (err) {
      console.error("[cobranca-documentos.job] Falha na rodada:", err.message);
    }
  }, { timezone: "America/Sao_Paulo", noOverlap: true });
  console.log(
    "[cobranca-documentos.job] Cobrança de documentos registrada (8h às 18h, de hora em hora, America/Sao_Paulo)",
  );
  if (!emailConfigurado()) {
    console.warn(
      "[cobranca-documentos.job] ENVIO DE E-MAIL DESLIGADO: defina SMTP_HOST e SMTP_FROM. As cobranças ficam pendentes.",
    );
  }
}
