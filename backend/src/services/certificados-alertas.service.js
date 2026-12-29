import { varrerAlertasDePrazo } from "./alertas-prazo.service.js";

const MARCOS_ALERTA_CERTIFICADO = Object.freeze([60, 30, 7]);

/** Avisa os certificados ativos que vencem em 60, 30 e 7 dias. */
export function varrearAlertasCertificados(dependencias = {}) {
  return varrerAlertasDePrazo({
    origem: "certificados-alertas.service",
    tabela: "certificados_digitais",
    campoData: "validade",
    marcos: MARCOS_ALERTA_CERTIFICADO,
    tipoNotificacao: "certificado_vencendo",
    listar: (supabase) =>
      supabase
        .from("certificados_digitais")
        .select("id, cliente_id, validade, titular, ultimo_marco_alertado")
        .eq("status", "ativo"),
    filtrarAlertaveis: (query) => query.eq("status", "ativo"),
    montarMensagem: (certificado, diasRestantes) =>
      `Certificado digital [${certificado.id}] vence em ${diasRestantes} dia(s).`,
    ...dependencias,
  });
}
