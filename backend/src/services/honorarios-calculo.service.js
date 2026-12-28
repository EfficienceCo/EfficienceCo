// Gera e atualiza as propostas de reajuste. Usado pela rota "calcular agora" e pelo job diário.
import supabasePadrao from "../config/database.js";
import { arredondar } from "../utils/comum.util.js";
import { hojeNoBrasil, ultimoDiaDoMes } from "../utils/periodo.util.js";
import { buscarTodasAsLinhas } from "../utils/paginacao.util.js";
import { buscarAcumulado, janelaDoIndice, IndiceIndisponivel } from "./indices.service.js";

// Índice negativo não reduz honorário sozinho: a proposta mantém o valor.
export function valorReajustado(valor, percentual) {
  if (percentual <= 0) return Number(valor);
  return arredondar(Number(valor) * (1 + percentual / 100));
}

async function gravarProposta(db, honorario, calculo) {
  const chave = { honorario_id: honorario.id, data_base: honorario.data_base };
  const { error } = await db.from("reajustes_honorarios").insert({
    ...chave, ...calculo, cliente_id: honorario.cliente_id, valor_novo: calculo.valor_calculado,
  });
  if (!error) return;
  if (error.code !== "23505") throw error;

  // Já existe: atualiza só a aberta; valor editado à mão fica como está.
  const atualizar = (campos, editado) =>
    db.from("reajustes_honorarios").update(campos).match({ ...chave, editado })
      .is("confirmado_em", null).select("id");
  const automatica = await atualizar({ ...calculo, valor_novo: calculo.valor_calculado }, false);
  if (automatica.error) throw automatica.error;
  if (automatica.data.length) return;
  const manual = await atualizar(calculo, true);
  if (manual.error) throw manual.error;
}

/**
 * Entram os honorários ativos com data-base até o fim do mês corrente.
 * @returns {Promise<{ calculados: string[], aguardando: object[] }>}
 */
export async function calcularPropostas({
  db = supabasePadrao, clienteId, agora = new Date(), buscar,
} = {}) {
  const hoje = hojeNoBrasil(agora);
  const limite = ultimoDiaDoMes(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)));
  const { data: honorarios, error } = await buscarTodasAsLinhas(() => {
    const consulta = db.from("honorarios").select("*").eq("ativo", true).lte("data_base", limite);
    return (clienteId ? consulta.eq("cliente_id", clienteId) : consulta).order("id", { ascending: true });
  });
  if (error) throw error;

  const calculados = [];
  const aguardando = [];
  const acumulados = new Map(); // uma chamada por índice e janela em cada execução
  for (const honorario of honorarios) {
    const { indice, data_base: dataBase } = honorario;
    const janela = indice === "FIXO" ? null : janelaDoIndice(dataBase);
    let percentual = Number(honorario.percentual_fixo);
    if (janela) {
      const chave = `${indice}:${janela.fim}`;
      if (!acumulados.has(chave)) {
        acumulados.set(chave, buscarAcumulado(indice, janela, buscar).catch((erro) => erro));
      }
      percentual = await acumulados.get(chave);
      if (percentual instanceof Error) {
        if (!(percentual instanceof IndiceIndisponivel)) throw percentual;
        aguardando.push({
          honorario_id: honorario.id,
          empresa_nome: honorario.empresa_nome,
          data_base: dataBase,
          indice,
          motivo: percentual.message,
        });
        continue;
      }
    }
    await gravarProposta(db, honorario, {
      valor_antigo: Number(honorario.valor),
      indice,
      percentual,
      periodo_inicio: janela?.inicio ?? null,
      periodo_fim: janela?.fim ?? null,
      valor_calculado: valorReajustado(honorario.valor, percentual),
      calculado_em: agora.toISOString(),
    });
    calculados.push(honorario.id);
  }
  return { calculados, aguardando };
}
