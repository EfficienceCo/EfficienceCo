import supabasePadrao from "../config/database.js";
import { criar as criarNotificacaoPadrao } from "./notificacoes.service.js";
import { calcularDiasRestantes } from "../utils/prazo.util.js";

/**
 * Motor dos alertas de vencimento: avisa uma vez em cada marco de dias restantes.
 *
 * A reserva do marco em `ultimo_marco_alertado` é atômica, então duas instâncias não
 * avisam em dobro. Se o evento ou a notificação falhar, a reserva é desfeita e a próxima
 * varredura do mesmo dia tenta de novo.
 *
 * @param {object} opcoes
 * @param {string} opcoes.origem           nome no log
 * @param {string} opcoes.tabela
 * @param {string} opcoes.campoData        coluna do vencimento
 * @param {readonly number[]} opcoes.marcos
 * @param {string} opcoes.tipoNotificacao
 * @param {(supabase) => any} opcoes.listar          consulta dos registros a avaliar
 * @param {(query) => any} opcoes.filtrarAlertaveis  condição que ainda vale na hora de reservar
 * @param {(registro, diasRestantes: number) => string} opcoes.montarMensagem
 * @returns {Promise<{ alertados: number, erros: number }>}
 */
export async function varrerAlertasDePrazo({
  origem,
  tabela,
  campoData,
  marcos,
  tipoNotificacao,
  listar,
  filtrarAlertaveis,
  montarMensagem,
  supabase = supabasePadrao,
  criarNotificacao = criarNotificacaoPadrao,
  hoje = new Date(),
}) {
  const { data: registros, error: erroLista } = await listar(supabase);
  if (erroLista) {
    console.error(`[${origem}] Erro ao listar:`, erroLista.message);
    return { alertados: 0, erros: 1 };
  }

  let alertados = 0;
  let erros = 0;

  for (const registro of registros ?? []) {
    const diasRestantes = calcularDiasRestantes(registro[campoData], hoje);
    if (!marcos.includes(diasRestantes) || registro.ultimo_marco_alertado === diasRestantes) {
      continue;
    }

    const { data: reivindicado, error: erroClaim } = await filtrarAlertaveis(
      supabase.from(tabela).update({ ultimo_marco_alertado: diasRestantes }).eq("id", registro.id),
    )
      .or(`ultimo_marco_alertado.is.null,ultimo_marco_alertado.neq.${diasRestantes}`)
      .select("id");

    if (erroClaim) {
      console.error(`[${origem}] Erro ao reivindicar alerta ${registro.id}:`, erroClaim.message);
      erros++;
      continue;
    }
    if (!reivindicado?.length) continue;

    const desfazerReserva = () =>
      supabase
        .from(tabela)
        .update({ ultimo_marco_alertado: registro.ultimo_marco_alertado ?? null })
        .eq("id", registro.id);

    const mensagem = montarMensagem(registro, diasRestantes);

    const { data: evento, error: erroEvento } = await supabase
      .from("eventos")
      .insert({ cliente_id: registro.cliente_id, descricao: mensagem, sucesso: true })
      .select("id");
    if (erroEvento) {
      console.error(`[${origem}] Erro ao inserir evento ${registro.id}:`, erroEvento.message);
      await desfazerReserva();
      erros++;
      continue;
    }

    const erroNotificacao = await criarNotificacao(registro.cliente_id, tipoNotificacao, mensagem);
    if (erroNotificacao) {
      // Tira também o evento: a nova tentativa grava outro, e o log não fica com dois.
      await supabase.from("eventos").delete().in("id", (evento ?? []).map(({ id }) => id));
      await desfazerReserva();
      erros++;
      continue;
    }
    alertados++;
  }

  return { alertados, erros };
}
