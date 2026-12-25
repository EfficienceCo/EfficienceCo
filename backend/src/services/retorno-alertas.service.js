import supabasePadrao from "../config/database.js";
import { criar as criarNotificacaoPadrao } from "./notificacoes.service.js";
import { hojeNoBrasil } from "../utils/periodo.util.js";
import { diasEntre, somarDias } from "../utils/afastamento.util.js";

// Servidor fora do ar na véspera não pode perder o aviso; atestado antigo conferido hoje não avisa.
const DIAS_DE_RECUPERACAO = 7;

const formatarBr = (iso) => iso.split("-").reverse().join("/");

function montarMensagem(nome, dataFim, hoje) {
  const retorno = somarDias(dataFim, 1);
  const quando = { 1: "volta ao trabalho amanhã", 0: "volta ao trabalho hoje" }[diasEntre(hoje, retorno)]
    ?? "tinha retorno previsto";
  return `${nome} ${quando} (${formatarBr(retorno)}): confirmar ou prorrogar.`;
}

/**
 * Avisa, no último dia do afastamento, que a pessoa volta amanhã. Uma vez por data de retorno: o
 * claim é a própria data_fim, então prorrogar libera um aviso novo.
 */
export async function varrerRetornosDeAfastamento({
  supabase = supabasePadrao,
  criarNotificacao = criarNotificacaoPadrao,
  agora = new Date(),
} = {}) {
  const hoje = hojeNoBrasil(agora);
  const { data, error } = await supabase
    .from("afastamentos")
    .select("id, cliente_id, data_fim, retorno_alertado, funcionarios(nome)")
    .is("retorno_confirmado_em", null)
    .gte("data_fim", somarDias(hoje, -DIAS_DE_RECUPERACAO))
    .lte("data_fim", hoje);
  if (error) {
    console.error("[retorno-alertas.service] Erro ao listar afastamentos:", error.message);
    return { alertados: 0, erros: 1 };
  }

  let alertados = 0;
  let erros = 0;
  for (const a of data ?? []) {
    if (a.retorno_alertado === a.data_fim) continue;

    const { data: reivindicado, error: erroClaim } = await supabase
      .from("afastamentos")
      .update({ retorno_alertado: a.data_fim })
      .eq("id", a.id)
      .eq("data_fim", a.data_fim)
      .is("retorno_confirmado_em", null)
      .or(`retorno_alertado.is.null,retorno_alertado.neq.${a.data_fim}`)
      .select("id");
    if (erroClaim) {
      console.error(`[retorno-alertas.service] Erro ao reivindicar ${a.id}:`, erroClaim.message);
      erros++;
      continue;
    }
    if (!reivindicado?.length) continue;

    const erroNotificacao = await criarNotificacao(
      a.cliente_id, "retorno_afastamento", montarMensagem(a.funcionarios.nome, a.data_fim, hoje),
    );
    if (erroNotificacao) {
      // Devolve o claim para a próxima varredura tentar de novo.
      await supabase.from("afastamentos").update({ retorno_alertado: a.retorno_alertado }).eq("id", a.id);
      erros++;
      continue;
    }
    alertados++;
  }
  return { alertados, erros };
}
