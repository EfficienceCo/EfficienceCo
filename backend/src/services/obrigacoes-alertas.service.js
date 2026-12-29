import { varrerAlertasDePrazo } from "./alertas-prazo.service.js";
import { hojeNoBrasil, somarDiasISO } from "../utils/periodo.util.js";

/**
 * Marcos de alerta, em dias restantes até o vencimento.
 * 3 e 0 herdam o limiar fixo de <= 3 dias que existia em GET /obrigacoes/proximas
 * (#529): o aviso de antecedência curta e o do próprio dia do vencimento.
 */
export const MARCOS_ALERTA_OBRIGACAO = Object.freeze([60, 30, 7, 3, 0]);

const STATUS_ALERTAVEIS = Object.freeze(["pendente", "atrasada"]);
const MAIOR_MARCO = Math.max(...MARCOS_ALERTA_OBRIGACAO);

/** Avisa as obrigações em aberto que vencem em 60, 30, 7 e 3 dias e no próprio dia. */
export function varrearAlertasObrigacoes({ hoje = new Date(), ...dependencias } = {}) {
  const hojeISO = hojeNoBrasil(hoje);

  return varrerAlertasDePrazo({
    origem: "obrigacoes-alertas.service",
    tabela: "obrigacoes",
    campoData: "data_vencimento",
    marcos: MARCOS_ALERTA_OBRIGACAO,
    tipoNotificacao: "obrigacao_vencendo",
    listar: (supabase) =>
      supabase
        .from("obrigacoes")
        .select("id, cliente_id, nome, data_vencimento, status, ultimo_marco_alertado")
        .in("status", STATUS_ALERTAVEIS)
        .gte("data_vencimento", hojeISO)
        .lte("data_vencimento", somarDiasISO(hojeISO, MAIOR_MARCO)),
    filtrarAlertaveis: (query) => query.in("status", STATUS_ALERTAVEIS),
    montarMensagem: (obrigacao, diasRestantes) => {
      const prazo = diasRestantes === 0 ? "vence hoje" : `vence em ${diasRestantes} dia(s)`;
      return `Obrigação "${obrigacao.nome}" [${obrigacao.id}] ${prazo}.`;
    },
    ...dependencias,
    hoje,
  });
}
