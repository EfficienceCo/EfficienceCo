import cron from "node-cron";
import { varrerRetornosDeAfastamento } from "../services/retorno-alertas.service.js";

async function executarVarredura() {
  try {
    const { alertados, erros } = await varrerRetornosDeAfastamento();
    console.log(`[retorno-alertas.job] Concluído: ${alertados} alerta(s), ${erros} erro(s).`);
  } catch (err) {
    console.error("[retorno-alertas.job] Falha na varredura:", err.message);
  }
}

export function iniciarJobRetornoAfastamento() {
  // 06:20 UTC = 03:20 em Brasília, o mesmo dia civil; 10 min depois do job de obrigações.
  cron.schedule("20 6 * * *", executarVarredura, { timezone: "UTC" });
  console.log("[retorno-alertas.job] Job de retorno de afastamento registrado (todo dia às 06:20 UTC)");
}
