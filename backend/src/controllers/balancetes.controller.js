import supabase from "../config/database.js";
import { PERFIS } from "../config/perfis.js";
import { calcularBalancete, inicioMes } from "../utils/balancete.util.js";
import { gerarBalancetePDF } from "../services/balancete-pdf.service.js";
import { buscarTodasAsLinhas } from "../utils/paginacao.util.js";
import { erroPeriodoConsulta } from "../utils/periodo.util.js";
import { exigirCliente } from "./plano-contas.controller.js";

const BUCKET = "balancetes";
const PERCENTUAL_PADRAO = 20;
const MOTIVO_MAXIMO = 500;
// Fechamento sem linhas há mais que isso é resto de requisição que caiu no meio.
const ABANDONO_MS = 10 * 60 * 1000;

class ErroBalancete extends Error {
  constructor(status, corpo) {
    super(corpo.erro);
    this.status = status;
    this.corpo = corpo;
  }
}

function falhar(res, mensagem, error) {
  console.error(`[balancetes.controller] ${mensagem}:`, error.message);
  return res.status(500).json({ erro: mensagem });
}

async function exigirDados(consulta) {
  const { data, error } = await consulta;
  if (error) throw error;
  return data;
}

async function montarBalancete({ clienteId, ano, mes, percentual, balanceteId }) {
  const contas = await exigirDados(buscarTodasAsLinhas(() =>
    supabase.from("plano_contas").select("*").eq("cliente_id", clienteId).order("codigo", { ascending: true }),
  ));
  const lancamentos = await exigirDados(buscarTodasAsLinhas(() =>
    supabase.from("lancamentos_contabeis")
      .select("id, data_lancamento, valor, conta_debito_id, conta_credito_id")
      .eq("cliente_id", clienteId)
      .lt("data_lancamento", inicioMes(ano, mes, 1))
      .order("id", { ascending: true }),
  ));
  if (!lancamentos.length) {
    throw new ErroBalancete(422, { erro: "Não há lançamentos até essa competência" });
  }
  const semConta = lancamentos.filter((l) => !l.conta_debito_id || !l.conta_credito_id);
  if (semConta.length) {
    throw new ErroBalancete(422, {
      erro: `${semConta.length} lançamento(s) sem conta contábil. Classifique antes de fechar.`,
      lancamentos_sem_conta: semConta.map((l) => l.id),
    });
  }

  const { linhas, totais } = calcularBalancete({ contas, lancamentos, ano, mes, percentual });
  const cliente = await exigirDados(supabase.from("clientes").select("nome, cnpj").eq("id", clienteId).single());
  const pdf = await gerarBalancetePDF({ cliente, ano, mes, percentual, geradoEm: new Date(), linhas, totais });

  const caminho = `clientes/${clienteId}/${ano}_${String(mes).padStart(2, "0")}/balancete_${balanceteId}.pdf`;
  const { error } = await supabase.storage.from(BUCKET).upload(caminho, pdf, { contentType: "application/pdf" });
  if (error) throw error;

  return exigirDados(
    supabase.from("balancetes").update({ linhas, totais, pdf_path: caminho }).eq("id", balanceteId).select().single(),
  );
}

export async function gerarBalancete(req, res) {
  const clienteId = exigirCliente(req, res, req.body?.cliente_id);
  if (!clienteId) return;

  const { mes, ano } = req.body;
  const erroPeriodo = !mes || !ano ? "mes e ano são obrigatórios" : erroPeriodoConsulta(String(mes), String(ano));
  if (erroPeriodo) return res.status(400).json({ erro: erroPeriodo });

  const percentual = req.body.percentual_variacao ?? PERCENTUAL_PADRAO;
  if (typeof percentual !== "number" || !(percentual >= 0 && percentual <= 10000)) {
    return res.status(400).json({ erro: "percentual_variacao deve ser um número entre 0 e 10000" });
  }

  const periodo = { cliente_id: clienteId, ano: Number(ano), mes: Number(mes) };
  const { error: erroLimpeza } = await supabase.from("balancetes").delete()
    .match(periodo).is("linhas", null).lt("gerado_em", new Date(Date.now() - ABANDONO_MS).toISOString());
  if (erroLimpeza) return falhar(res, "Erro ao preparar o fechamento", erroLimpeza);

  // Inserir antes de ler trava a competência (trigger da migration 116) durante o cálculo.
  const { data: reserva, error: erroReserva } = await supabase.from("balancetes")
    .insert({ ...periodo, percentual_variacao: percentual, gerado_por: req.usuario.id })
    .select("id")
    .single();
  if (erroReserva?.code === "23505") {
    return res.status(409).json({ erro: "Competência já fechada. Reabra para gerar de novo." });
  }
  if (erroReserva) return falhar(res, "Erro ao fechar a competência", erroReserva);

  try {
    const balancete = await montarBalancete({
      clienteId, ano: periodo.ano, mes: periodo.mes, percentual, balanceteId: reserva.id,
    });
    return res.status(201).json(balancete);
  } catch (error) {
    const { error: erroDesfazer } = await supabase.from("balancetes").delete().eq("id", reserva.id);
    if (erroDesfazer) console.error("[balancetes.controller] Fechamento não desfeito:", erroDesfazer.message);
    if (error instanceof ErroBalancete) return res.status(error.status).json(error.corpo);
    return falhar(res, "Erro ao gerar o balancete", error);
  }
}

export async function listarBalancetes(req, res) {
  const clienteId = exigirCliente(req, res, req.query.clienteId);
  if (!clienteId) return;

  const { data, error } = await buscarTodasAsLinhas(() =>
    supabase.from("balancetes")
      .select("id, ano, mes, percentual_variacao, totais, gerado_em, gerado_por, reaberto_em, reaberto_por, motivo_reabertura")
      .eq("cliente_id", clienteId)
      .not("linhas", "is", null)
      .order("ano", { ascending: false })
      .order("mes", { ascending: false })
      .order("gerado_em", { ascending: false }),
  );
  if (error) return falhar(res, "Erro ao listar balancetes", error);
  return res.status(200).json(data);
}

// Responde 404 (nunca 403) para balancete inexistente ou de outro cliente.
async function buscarDoUsuario(req, res) {
  const { data, error } = await supabase.from("balancetes").select("*").eq("id", req.params.id).maybeSingle();
  if (error) {
    falhar(res, "Erro ao buscar o balancete", error);
    return null;
  }
  if (!data?.linhas || (req.usuario.perfil !== PERFIS.ADMIN_EFFICIENCE && data.cliente_id !== req.usuario.cliente_id)) {
    res.status(404).json({ erro: "Balancete não encontrado" });
    return null;
  }
  return data;
}

export async function buscarBalancete(req, res) {
  const balancete = await buscarDoUsuario(req, res);
  if (balancete) return res.status(200).json(balancete);
}

export async function baixarBalancetePDF(req, res) {
  const balancete = await buscarDoUsuario(req, res);
  if (!balancete) return;

  const { data, error } = await supabase.storage.from(BUCKET).download(balancete.pdf_path);
  if (error) return falhar(res, "Erro ao baixar o PDF", error);

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="balancete_${balancete.ano}_${String(balancete.mes).padStart(2, "0")}.pdf"`,
  );
  return res.status(200).send(Buffer.from(await data.arrayBuffer()));
}

export async function reabrirBalancete(req, res) {
  const motivo = typeof req.body?.motivo === "string" ? req.body.motivo.trim() : "";
  if (!motivo || motivo.length > MOTIVO_MAXIMO) {
    return res.status(400).json({ erro: `motivo é obrigatório e tem no máximo ${MOTIVO_MAXIMO} caracteres` });
  }
  const balancete = await buscarDoUsuario(req, res);
  if (!balancete) return;
  if (balancete.reaberto_em) return res.status(409).json({ erro: "Esse balancete já foi reaberto" });

  const { data: vigentes, error: erroVigentes } = await supabase.from("balancetes")
    .select("ano, mes").eq("cliente_id", balancete.cliente_id).is("reaberto_em", null);
  if (erroVigentes) return falhar(res, "Erro ao verificar competências posteriores", erroVigentes);
  const ordem = (b) => b.ano * 12 + b.mes;
  if (vigentes.some((b) => ordem(b) > ordem(balancete))) {
    return res.status(409).json({ erro: "Reabra primeiro as competências posteriores" });
  }

  const { data, error } = await supabase.from("balancetes")
    .update({ reaberto_em: new Date().toISOString(), reaberto_por: req.usuario.id, motivo_reabertura: motivo })
    .eq("id", balancete.id)
    .select()
    .single();
  if (error) return falhar(res, "Erro ao reabrir o balancete", error);
  return res.status(200).json(data);
}
