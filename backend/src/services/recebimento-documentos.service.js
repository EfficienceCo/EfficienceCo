// DOC-PEND (#803): arquivo que o agente organizou vira "recebido" só quando não há dúvida.
import { createHash } from "node:crypto";
import { servicoDb } from "../config/database.js";
import { buscarTodasAsLinhas } from "../utils/paginacao.util.js";
import { hojeNoBrasil } from "../utils/periodo.util.js";
import { abrirItens, competenciaCobrada, mesPorExtenso, STATUS_PENDENTES } from "./cobranca-documentos.service.js";

async function ok(consulta) {
  const { data, error } = await consulta;
  if (error) throw error;
  return data;
}

// O classificador do agente usa os dois slugs para nota fiscal.
export const normalizarTipo = (tipo) => (tipo === "nf" ? "nota_fiscal" : tipo);

// Só fecham quando o mês termina: o que chega antes pode ser parcial.
const SO_COM_MES_ENCERRADO = ["extrato_bancario", "nota_fiscal"];

const normalizarNome = (nome) =>
  String(nome ?? "").normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "");

/** "ag 1234 c/c 056789-0" -> "567890": o último número do texto, sem zeros à esquerda. */
export const numeroConta = (texto) =>
  (String(texto ?? "").toLowerCase().match(/\d[\d.-]*x?/g)?.at(-1) ?? "").replace(/[.-]/g, "").replace(/^0+/, "");

/**
 * Devolve { resultado: "recebido" | "confira" | "ignorado", item_id? }.
 * "ignorado": nada esperado daquele tipo, ou já estava recebido.
 */
export async function receberDocumento(clienteId, aviso, { db = servicoDb, agora = new Date() } = {}) {
  const { empresa, arquivo, competencia, contas, sha256 } = aviso;
  const tipo = normalizarTipo(aviso.tipo);
  const ignorado = { resultado: "ignorado" };

  const cadastro = await ok(buscarTodasAsLinhas(() => db.from("empresas_atendidas")
    .select("id, nome, pasta").eq("cliente_id", clienteId).eq("ativo", true).order("id")));
  const empresas = cadastro.filter((e) => normalizarNome(e.pasta || e.nome) === normalizarNome(empresa));
  if (!empresas.length || tipo === "outro") return ignorado;

  const documentos = await ok(db.from("documentos_esperados").select("id, empresa_id, identificador")
    .eq("cliente_id", clienteId).eq("tipo", tipo).eq("ativo", true)
    .in("empresa_id", empresas.map((e) => e.id)));
  if (!documentos.length) return ignorado;

  await abrirItens(clienteId, competenciaCobrada(agora), db);
  const itens = await ok(buscarTodasAsLinhas(() => db.from("pendencias_documentos")
    .select("id, documento_id, competencia, status")
    .in("documento_id", documentos.map((d) => d.id)).order("id")));

  const doMes = (documentoId) =>
    itens.find((i) => i.documento_id === documentoId && i.competencia === `${competencia}-01`);
  // Documento do mês corrente chega antes da cobrança: o item dele ainda não existe.
  const adiantado = competencia === hojeNoBrasil(agora).slice(0, 7);

  const duvida = async (motivo) => {
    if (!itens.some((i) => STATUS_PENDENTES.includes(i.status)) &&
        !(adiantado && documentos.some((d) => !doMes(d.id)))) return ignorado;
    // Sem o hash (agente antigo), o mesmo nome volta a avisar quando muda a competência cobrada.
    const chave = createHash("sha256").update(JSON.stringify(
      [empresa, tipo, arquivo, competencia, sha256?.toLowerCase() ?? competenciaCobrada(agora)])).digest("hex");
    await ok(db.rpc("registrar_aviso_cobranca", {
      p_registro: {
        cliente_id: clienteId, empresa_id: empresas.length === 1 ? empresas[0].id : null,
        competencia: competencia && `${competencia}-01`, etapa: "confira", canal: "interno",
        status: "registrado", chave, erro: motivo,
      },
      p_mensagem: `Chegou um arquivo de ${empresa}, confira: "${arquivo}" (${motivo}). ` +
        "Se for um documento pendente, marque como recebido.",
    }));
    return { resultado: "confira" };
  };

  if (empresas.length > 1) return duvida("há mais de uma empresa com esse nome de pasta");
  if (!competencia) return duvida("sem o mês de referência");

  let candidatos = documentos;
  if (documentos.length > 1 || documentos[0].identificador) {
    const lidas = new Set(contas.map(numeroConta).filter(Boolean));
    // Duas contas no mesmo arquivo (uma TED, por exemplo): não dá para saber qual é a do extrato.
    candidatos = lidas.size === 1 ? documentos.filter((d) => lidas.has(numeroConta(d.identificador))) : [];
  }
  if (candidatos.length !== 1) return duvida("não dá para saber de qual conta é");

  if (adiantado && SO_COM_MES_ENCERRADO.includes(tipo)) return duvida("o mês ainda não terminou");

  let item = doMes(candidatos[0].id);
  if (!item && adiantado) {
    const { id: documento_id, empresa_id } = candidatos[0];
    await ok(db.from("pendencias_documentos").upsert(
      { cliente_id: clienteId, empresa_id, documento_id, competencia: `${competencia}-01` },
      { onConflict: "documento_id,competencia", ignoreDuplicates: true }));
    item = await ok(db.from("pendencias_documentos").select("id")
      .eq("documento_id", documento_id).eq("competencia", `${competencia}-01`).single());
  }
  if (!item) return duvida(`é de ${mesPorExtenso(`${competencia}-01`)}, sem cobrança aberta desse mês`);
  const marcado = await ok(db.from("pendencias_documentos")
    .update({ status: "recebido", recebido_em: agora.toISOString(), arquivo_nome: arquivo })
    .eq("id", item.id).in("status", STATUS_PENDENTES).select("id"));
  return marcado.length ? { resultado: "recebido", item_id: item.id } : ignorado;
}
