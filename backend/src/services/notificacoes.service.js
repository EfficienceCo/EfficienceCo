import supabase from "../config/database.js";

// Devolve o erro (ou null): quem reserva o alerta antes de avisar precisa saber se desfaz a reserva.
export async function criar(cliente_id, tipo, mensagem) {
  const { error } = await supabase
    .from("notificacoes")
    .insert({ cliente_id, tipo, mensagem });

  if (error) {
    console.error("[notificacoes.service] Erro ao criar notificação:", error.message);
  }
  return error;
}
