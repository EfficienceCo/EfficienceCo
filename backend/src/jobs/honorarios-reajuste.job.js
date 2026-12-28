import cron from "node-cron";
import { calcularPropostas } from "../services/honorarios-calculo.service.js";
import { reenviarPendentes } from "../services/honorarios-comunicacao.service.js";

async function executar(nome, tarefa) {
  try {
    console.log(`[honorarios-reajuste.job] ${nome}:`, await tarefa());
  } catch (err) {
    console.error(`[honorarios-reajuste.job] Falha em ${nome}:`, err.message);
  }
}

async function executarVarredura() {
  await executar("propostas", async () => {
    const { calculados, aguardando } = await calcularPropostas();
    return { calculados: calculados.length, aguardando: aguardando.length };
  });
  await executar("comunicações", reenviarPendentes);
}

export function iniciarJobReajusteHonorarios() {
  // Diário: tenta de novo o índice ainda não publicado e o e-mail pendente.
  cron.schedule("0 8 * * *", executarVarredura, { timezone: "America/Sao_Paulo" });
  console.log(
    "[honorarios-reajuste.job] Job de reajuste de honorários registrado (todo dia às 08:00 America/Sao_Paulo)",
  );
}
