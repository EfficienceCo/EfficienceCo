import supabase from "../config/database.js";

export const MOTIVO_DESLIGAMENTO = Object.freeze({
  JA_DESLIGADO: "ja_desligado",
  NAO_ENCONTRADO: "nao_encontrado",
  FALHA_BANCO: "falha_banco",
});

/**
 * Única porta para gravar o desligamento: a rota /desligar e a aprovação do S-2299
 * passam por aqui. Data já gravada nunca é trocada (o filtro no UPDATE vale também
 * para dois pedidos ao mesmo tempo).
 *
 * Devolve `motivo` null quando gravou. Em JA_DESLIGADO, `funcionario` traz a data atual.
 */
export async function registrarDesligamento({ clienteId, funcionarioId, data }) {
  const { data: desligado, error } = await supabase
    .from("funcionarios")
    .update({ data_desligamento: data, atualizado_em: new Date().toISOString() })
    .eq("id", funcionarioId)
    .eq("cliente_id", clienteId)
    .is("data_desligamento", null)
    .select()
    .maybeSingle();

  if (error) {
    console.error("[desligamento.service] Erro ao gravar desligamento:", error.message);
    return { funcionario: null, motivo: MOTIVO_DESLIGAMENTO.FALHA_BANCO };
  }
  if (desligado) return { funcionario: desligado, motivo: null };

  const { data: atual, error: erroBusca } = await supabase
    .from("funcionarios")
    .select("*")
    .eq("id", funcionarioId)
    .eq("cliente_id", clienteId)
    .maybeSingle();

  if (erroBusca) {
    console.error("[desligamento.service] Erro ao buscar funcionário:", erroBusca.message);
    return { funcionario: null, motivo: MOTIVO_DESLIGAMENTO.FALHA_BANCO };
  }
  if (!atual) return { funcionario: null, motivo: MOTIVO_DESLIGAMENTO.NAO_ENCONTRADO };
  return { funcionario: atual, motivo: MOTIVO_DESLIGAMENTO.JA_DESLIGADO };
}
