import { randomUUID } from "node:crypto";
import supabase from "../config/database.js";
import { PERFIS } from "../config/perfis.js";
import { gerarGuiaPDF } from "../services/guia-pdf.service.js";
import {
  BUCKET_GUIAS,
  MOTIVO_VALOR_ZERO,
  motivoSemCnpj,
  pagarGuiaComComprovante,
  recusadoPeloBanco,
} from "../services/guias.service.js";
import { PagamentoRecusado, informarDataPagamento, pendenciasDarf } from "../services/guias-darf.service.js";
import { numeroNaoNegativo } from "../utils/comum.util.js";
import { buscarTodasAsLinhas } from "../utils/paginacao.util.js";
import { erroPeriodoConsulta } from "../utils/periodo.util.js";
import { exigirCliente } from "./plano-contas.controller.js";

const STATUS = ["pendente", "paga", "diferida", "substituida"];
const TIPOS = ["das", "darf_irrf"];
const TIPOS_ARQUIVO = { pdf: "application/pdf", jpg: "image/jpeg", png: "image/png", webp: "image/webp" };
const NUMERO_MAXIMO = 50;

function falhar(res, mensagem, error) {
  console.error(`[guias.controller] ${mensagem}:`, error.message);
  return res.status(500).json({ erro: mensagem });
}

export async function listarGuias(req, res) {
  const clienteId = exigirCliente(req, res, req.query.clienteId);
  if (!clienteId) return;

  const { status, tipo, ano, mes } = req.query;
  const erroPeriodo = erroPeriodoConsulta(mes, ano);
  if (erroPeriodo) return res.status(400).json({ erro: erroPeriodo });
  if (status && !STATUS.includes(status)) return res.status(400).json({ erro: "status inválido" });
  if (tipo && !TIPOS.includes(tipo)) return res.status(400).json({ erro: "tipo inválido" });

  const doPeriodo = (consulta) => {
    if (ano) consulta = consulta.eq("periodo_ano", Number(ano));
    if (mes) consulta = consulta.eq("periodo_mes", Number(mes));
    return consulta;
  };

  const [guias, apuracoes, dasGravadas, cliente, darf] = await Promise.all([
    buscarTodasAsLinhas(() => {
      let consulta = doPeriodo(supabase.from("guias").select("*").eq("cliente_id", clienteId));
      consulta = status ? consulta.eq("status", status) : consulta.neq("status", "substituida");
      if (tipo) consulta = consulta.eq("tipo", tipo);
      return consulta.order("vencimento").order("id");
    }),
    buscarTodasAsLinhas(() => doPeriodo(supabase.from("apuracoes")
      .select("id, periodo_ano, periodo_mes, valor_editado, valor_calculado")
      .eq("cliente_id", clienteId).eq("status", "aprovado").eq("regime", "simples_nacional"))
      .order("periodo_ano").order("periodo_mes").order("id")),
    buscarTodasAsLinhas(() => supabase.from("guias").select("apuracao_id, status, obrigacao_id")
      .eq("cliente_id", clienteId).eq("tipo", "das").order("id")),
    supabase.from("clientes").select("cnpj").eq("id", clienteId).maybeSingle(),
    tipo === "das" ? { data: [] } : pendenciasDarf(clienteId).then((data) => ({ data }), (error) => ({ error })),
  ]);
  const erro = guias.error || apuracoes.error || dasGravadas.error || cliente.error || darf.error;
  if (erro) return falhar(res, "Erro ao listar guias", erro);

  const comGuia = new Set(dasGravadas.data.filter((g) => g.status !== "substituida").map((g) => g.apuracao_id));
  // Obrigação que sobrou de reabertura: só a nova emissão a retira do calendário.
  const comObrigacao = new Set(dasGravadas.data.filter((g) => g.obrigacao_id).map((g) => g.apuracao_id));
  const semCnpj = motivoSemCnpj(cliente.data?.cnpj);
  const motivoZero = (apuracaoId) => (comObrigacao.has(apuracaoId)
    ? `${MOTIVO_VALOR_ZERO} Para retirar a obrigação anterior do calendário, ${semCnpj ? "informe o CNPJ no cadastro e " : ""}emita a guia de novo.`
    : MOTIVO_VALOR_ZERO);
  const semGuiaDas = tipo && tipo !== "das" ? [] : apuracoes.data.filter((a) => !comGuia.has(a.id));
  const semGuia = semGuiaDas.map((a) => {
    const valor = Number(a.valor_editado ?? a.valor_calculado);
    return {
      tipo: "das",
      apuracao_id: a.id,
      periodo_ano: a.periodo_ano,
      periodo_mes: a.periodo_mes,
      valor,
      motivo: valor === 0 ? motivoZero(a.id) : semCnpj ?? "Guia ainda não emitida.",
    };
  });
  const semGuiaDarf = darf.data.filter((p) =>
    (!ano || p.periodo_ano === Number(ano)) && (!mes || p.periodo_mes === Number(mes)));
  return res.status(200).json({ guias: guias.data, sem_guia: [...semGuia, ...semGuiaDarf] });
}

export async function informarPagamentoFolha(req, res) {
  const dataPagamento = req.body?.data_pagamento;
  const { data: processamento, error } = await supabase.from("processamentos_folha")
    .select("id, cliente_id, mes_referencia, status").eq("id", req.params.processamento_id).maybeSingle();
  if (error) return falhar(res, "Erro ao buscar processamento", error);
  if (!processamento ||
      (req.usuario.perfil !== PERFIS.ADMIN_EFFICIENCE && processamento.cliente_id !== req.usuario.cliente_id)) {
    return res.status(404).json({ erro: "Processamento não encontrado" });
  }
  try {
    return res.status(200).json(await informarDataPagamento(processamento, dataPagamento, req.usuario.id));
  } catch (err) {
    if (err instanceof PagamentoRecusado) return res.status(err.status).json({ erro: err.message });
    return falhar(res, "Erro ao atualizar o DARF. Envie a data de novo.", err);
  }
}

// Responde 404 (nunca 403) para guia inexistente ou de outro cliente.
async function buscarDoUsuario(req, res) {
  const { data, error } = await supabase.from("guias").select("*").eq("id", req.params.id).maybeSingle();
  if (error) {
    falhar(res, "Erro ao buscar a guia", error);
    return null;
  }
  if (!data || (req.usuario.perfil !== PERFIS.ADMIN_EFFICIENCE && data.cliente_id !== req.usuario.cliente_id)) {
    res.status(404).json({ erro: "Guia não encontrada" });
    return null;
  }
  return data;
}

function enviarArquivo(res, conteudo, tipo, nome) {
  res.setHeader("Content-Type", tipo);
  res.setHeader("Content-Disposition", `attachment; filename="${nome}"`);
  return res.status(200).send(conteudo);
}

export async function baixarGuiaPDF(req, res) {
  const guia = await buscarDoUsuario(req, res);
  if (!guia) return;

  const { data, error } = await supabase.from("guias")
    .select("periodo_ano, periodo_mes, valor")
    .eq("absorvida_por", guia.id)
    .order("periodo_ano").order("periodo_mes");
  if (error) return falhar(res, "Erro ao buscar os valores diferidos", error);

  const centavos = (valor) => Math.round(Number(valor) * 100);
  const fecha = data.reduce((soma, d) => soma + centavos(d.valor), 0) === centavos(guia.valor_diferido);
  // A substituída perde o vínculo com as diferidas; sai sem a lista, já marcada como inutilizável.
  if (!fecha && guia.status !== "substituida") {
    return falhar(res, "Erro ao gerar o PDF", new Error(`diferidos não fecham com a guia ${guia.id}`));
  }
  const diferidos = fecha ? data.map((d) => ({ ano: d.periodo_ano, mes: d.periodo_mes, valor: d.valor })) : [];

  try {
    const pdf = await gerarGuiaPDF({ ...guia, memoria: { ...guia.memoria, diferidos } });
    const nome = `conferencia_${guia.tipo}_${guia.periodo_ano}_${String(guia.periodo_mes).padStart(2, "0")}.pdf`;
    return enviarArquivo(res, pdf, "application/pdf", nome);
  } catch (err) {
    return falhar(res, "Erro ao gerar o PDF", err);
  }
}

async function baixarDoBucket(req, res, coluna, nomeBase) {
  const guia = await buscarDoUsuario(req, res);
  if (!guia) return;
  const caminho = guia[coluna];
  // O storage usa a chave de serviço: só o formato exato gravado pelo backend impede que um caminho
  // forjado (com ../, por exemplo) alcance outro escritório.
  const pasta = `clientes/${guia.cliente_id}/`;
  if (!caminho?.startsWith(pasta) || !/^[0-9a-f-]{36}\/(comprovante|oficial)_[0-9a-f-]{36}\.(pdf|jpg|png|webp)$/.test(caminho.slice(pasta.length))) {
    return res.status(404).json({ erro: "Arquivo não encontrado" });
  }

  const { data, error } = await supabase.storage.from(BUCKET_GUIAS).download(caminho);
  if (error) return falhar(res, "Erro ao baixar o arquivo", error);
  const extensao = caminho.split(".").pop();
  return enviarArquivo(res, Buffer.from(await data.arrayBuffer()), TIPOS_ARQUIVO[extensao], `${nomeBase}.${extensao}`);
}

export const baixarDocumentoOficial = (req, res) => baixarDoBucket(req, res, "documento_oficial_path", "documento_oficial");
export const baixarComprovante = (req, res) => baixarDoBucket(req, res, "comprovante_path", "comprovante");

export async function anexarDocumentoOficial(req, res) {
  if (!req.file) return res.status(400).json({ erro: "documento é obrigatório" });
  const valor = numeroNaoNegativo(req.body?.valor);
  const numero = String(req.body?.numero ?? "").trim();
  if (valor === null || valor > 9999999999999.99 || valor !== Number(valor.toFixed(2))) {
    return res.status(400).json({ erro: "valor é obrigatório, com ponto e até duas casas decimais" });
  }
  if (!numero || numero.length > NUMERO_MAXIMO) {
    return res.status(400).json({ erro: `numero é obrigatório e tem no máximo ${NUMERO_MAXIMO} caracteres` });
  }
  const guia = await buscarDoUsuario(req, res);
  if (!guia) return;
  const recusa = { erro: "Documento oficial só entra em guia pendente ou paga" };
  if (guia.status !== "pendente" && guia.status !== "paga") return res.status(409).json(recusa);

  const caminho = `clientes/${guia.cliente_id}/${guia.id}/oficial_${randomUUID()}.pdf`;
  const armazenamento = supabase.storage.from(BUCKET_GUIAS);
  const { error: erroUpload } = await armazenamento.upload(caminho, req.file.buffer, { contentType: "application/pdf" });
  if (erroUpload) return falhar(res, "Erro ao salvar o documento", erroUpload);

  const { data, error } = await supabase.from("guias")
    .update({ documento_oficial_path: caminho, documento_oficial_valor: valor, documento_oficial_numero: numero })
    .eq("id", guia.id)
    .in("status", ["pendente", "paga"])
    .select()
    .maybeSingle();
  // Gravou: sai o substituído. Não gravou com certeza: sai o novo. Na dúvida, ficam os dois.
  const naoGravou = !error || recusadoPeloBanco(error);
  const sobra = data ? guia.documento_oficial_path : naoGravou && caminho;
  if (sobra) {
    const { error: erroRemover } = await armazenamento.remove([sobra]);
    if (erroRemover) console.error("[guias.controller] Documento antigo não removido:", erroRemover.message);
  }
  if (error) return falhar(res, "Erro ao anexar o documento", error);
  if (!data) return res.status(409).json(recusa);

  const diverge = Math.round(valor * 100) !== Math.round(Number(data.valor_total) * 100);
  return res.status(200).json({
    ...data,
    aviso_divergencia: diverge
      ? "O valor do documento oficial é diferente do total da guia de conferência. Confira a apuração e o portal."
      : null,
  });
}

export async function pagarGuia(req, res) {
  if (!req.file) return res.status(400).json({ erro: "Comprovante é obrigatório" });
  const guia = await buscarDoUsuario(req, res);
  if (!guia) return;

  const resultado = await pagarGuiaComComprovante(guia, req.file, req.body?.pago_em, req.usuario.id);
  if (resultado.erro) return res.status(resultado.status).json({ erro: resultado.erro });
  return res.status(200).json(resultado.guia);
}
