import supabase from "../config/database.js";
import { pertenceAoCliente, resolverClienteId } from "../middlewares/permissao.middleware.js";

export async function listarNotificacoes(req, res) {
  const clienteId = resolverClienteId(req);
  // Shell do dashboard (sino / widget) chama sem cliente_id para admin_efficience.
  // Resposta vazia evita 400 em toda página; com cliente_id na query, filtra normal.
  if (!clienteId) {
    return res.status(200).json([]);
  }

  const todas = req.query.todas === "true";

  let query = supabase
    .from("notificacoes")
    .select("*")
    .eq("cliente_id", clienteId)
    .order("criado_em", { ascending: false });

  if (!todas) {
    query = query.eq("lida", false);
  }

  const { data, error } = await query;

  if (error) {
    console.error("[notificacoes.controller] Erro ao listar:", error.message);
    return res.status(500).json({ erro: "Erro ao listar notificações" });
  }

  return res.status(200).json(data);
}

export async function marcarComoLida(req, res) {
  const { id } = req.params;

  const { data: notificacao, error: erroBusca } = await supabase
    .from("notificacoes")
    .select("id, cliente_id, lida")
    .eq("id", id)
    .single();

  if (erroBusca || !notificacao) {
    return res.status(404).json({ erro: "Notificação não encontrada" });
  }

  if (!pertenceAoCliente(req, notificacao)) {
    return res.status(403).json({ erro: "Sem permissão para esta notificação" });
  }

  const { error } = await supabase
    .from("notificacoes")
    .update({ lida: true })
    .eq("id", id);

  if (error) {
    console.error("[notificacoes.controller] Erro ao marcar como lida:", error.message);
    return res.status(500).json({ erro: "Erro ao marcar notificação como lida" });
  }

  return res.status(200).json({ lida: true });
}
