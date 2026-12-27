import supabase from "../config/database.js";
import { PERFIS } from "../config/perfis.js";
import { arredondar, cnpjValido, cpfValido, soDigitos } from "../utils/comum.util.js";
import { dataIsoValida } from "../utils/data.util.js";
import { buscarTodasAsLinhas } from "../utils/paginacao.util.js";
import { calcularPropostas } from "../services/honorarios-calculo.service.js";
import { comunicarReajuste } from "../services/honorarios-comunicacao.service.js";
import { gerarAditivoPDF } from "../services/aditivo-pdf.service.js";
import { emailValido } from "../services/email.service.js";
import { exigirCliente } from "./plano-contas.controller.js";

const INDICES = ["IPCA", "INPC", "IGPM", "FIXO"];
const TEXTO_MAXIMO = 120;
const VALOR_MAXIMO = 9_999_999.99;

function falhar(res, mensagem, error) {
  console.error(`[honorarios.controller] ${mensagem}:`, error.message);
  return res.status(500).json({ erro: mensagem });
}

const textoValido = (v) =>
  typeof v === "string" && v.trim().length > 0 && v.trim().length <= TEXTO_MAXIMO && !/\p{Cc}/u.test(v.trim());

const valorValido = (v) => typeof v === "number" && v > 0 && v <= VALOR_MAXIMO && arredondar(v) === v;

// Valida só o que veio; `atual` completa a regra índice x percentual_fixo na edição.
function lerCadastro(body, atual) {
  const dados = {};
  const veio = (campo) => body[campo] !== undefined || !atual;
  const vazio = (v) => v === undefined || v === null || v === "";

  if (veio("empresa_nome")) {
    if (!textoValido(body.empresa_nome)) return { erro: `empresa_nome é obrigatório e tem no máximo ${TEXTO_MAXIMO} caracteres` };
    dados.empresa_nome = body.empresa_nome.trim();
  }
  if (veio("documento")) {
    const documento = soDigitos(body.documento);
    if (!cnpjValido(documento) && !cpfValido(documento)) return { erro: "documento deve ser um CNPJ ou CPF válido" };
    dados.documento = documento;
  }
  if (body.email !== undefined) {
    if (!vazio(body.email) && !emailValido(body.email)) return { erro: "email inválido" };
    dados.email = vazio(body.email) ? null : body.email;
  }
  if (veio("valor")) {
    if (!valorValido(body.valor)) return { erro: "valor deve ser um número positivo com até 2 casas" };
    dados.valor = body.valor;
  }
  if (veio("data_base")) {
    if (!dataIsoValida(body.data_base)) return { erro: "data_base deve ser uma data AAAA-MM-DD" };
    dados.data_base = body.data_base;
  }
  if (veio("indice")) {
    if (!INDICES.includes(body.indice)) return { erro: `indice deve ser um de: ${INDICES.join(", ")}` };
    dados.indice = body.indice;
  }
  const indice = dados.indice ?? atual?.indice;
  if (indice === "FIXO") {
    const percentual = body.percentual_fixo ?? atual?.percentual_fixo;
    if (typeof percentual !== "number" || !(percentual >= 0 && percentual <= 100) || arredondar(percentual) !== percentual) {
      return { erro: "percentual_fixo é obrigatório no índice FIXO (0 a 100, até 2 casas)" };
    }
    dados.percentual_fixo = percentual;
  } else {
    if (!vazio(body.percentual_fixo)) return { erro: "percentual_fixo só vale para o índice FIXO" };
    dados.percentual_fixo = null;
  }
  if (body.contrato !== undefined) {
    if (!vazio(body.contrato) && !textoValido(body.contrato)) return { erro: `contrato tem no máximo ${TEXTO_MAXIMO} caracteres` };
    dados.contrato = vazio(body.contrato) ? null : body.contrato.trim();
  }
  if (body.ativo !== undefined) {
    if (typeof body.ativo !== "boolean") return { erro: "ativo deve ser true ou false" };
    dados.ativo = body.ativo;
  }
  return { dados };
}

// 404 (nunca 403) para registro inexistente ou de outro escritório.
async function buscarDoUsuario(req, res, tabela, mensagem) {
  const { data, error } = await supabase.from(tabela).select("*").eq("id", req.params.id).maybeSingle();
  if (error) {
    falhar(res, "Erro ao consultar o registro", error);
    return null;
  }
  if (!data || (req.usuario.perfil !== PERFIS.ADMIN_EFFICIENCE && data.cliente_id !== req.usuario.cliente_id)) {
    res.status(404).json({ erro: mensagem });
    return null;
  }
  return data;
}

const buscarHonorario = (req, res) => buscarDoUsuario(req, res, "honorarios", "Honorário não encontrado");
const buscarReajuste = (req, res) => buscarDoUsuario(req, res, "reajustes_honorarios", "Reajuste não encontrado");

async function listar(res, clienteId, tabela, ordem, filtros = {}) {
  const { data, error } = await buscarTodasAsLinhas(() =>
    supabase.from(tabela).select("*").match({ ...filtros, cliente_id: clienteId })
      .order(ordem, { ascending: true }).order("id", { ascending: true }),
  );
  if (error) return falhar(res, "Erro ao listar", error);
  return res.status(200).json(data);
}

export async function listarHonorarios(req, res) {
  const clienteId = exigirCliente(req, res, req.query.clienteId);
  if (clienteId) return listar(res, clienteId, "honorarios", "empresa_nome");
}

export async function listarReajustes(req, res) {
  const clienteId = exigirCliente(req, res, req.query.clienteId);
  if (clienteId) return listar(res, clienteId, "reajustes_honorarios", "data_base");
}

export async function historicoDoHonorario(req, res) {
  const honorario = await buscarHonorario(req, res);
  if (!honorario) return;
  return listar(res, honorario.cliente_id, "reajustes_honorarios", "data_base", { honorario_id: honorario.id });
}

function responderGravacao(res, status, { data, error }) {
  if (error?.code === "23505") return res.status(409).json({ erro: "Já existe honorário para esse documento" });
  if (error) return falhar(res, "Erro ao salvar o honorário", error);
  return res.status(status).json(data);
}

export async function criarHonorario(req, res) {
  const clienteId = exigirCliente(req, res, req.body?.cliente_id);
  if (!clienteId) return;
  const { dados, erro } = lerCadastro(req.body, null);
  if (erro) return res.status(400).json({ erro });

  return responderGravacao(res, 201,
    await supabase.from("honorarios").insert({ ...dados, cliente_id: clienteId }).select().single());
}

export async function atualizarHonorario(req, res) {
  const atual = await buscarHonorario(req, res);
  if (!atual) return;
  const { dados, erro } = lerCadastro(req.body ?? {}, atual);
  if (erro) return res.status(400).json({ erro });

  const resposta = await supabase.from("honorarios").update(dados).eq("id", atual.id).select().single();
  // Proposta aberta de outra data-base (ou de honorário desativado) não vale mais.
  if (!resposta.error && (resposta.data.data_base !== atual.data_base || !resposta.data.ativo)) {
    let descarte = supabase.from("reajustes_honorarios").delete()
      .eq("honorario_id", atual.id).is("confirmado_em", null);
    if (resposta.data.ativo) descarte = descarte.neq("data_base", resposta.data.data_base);
    const { error } = await descarte;
    if (error) return falhar(res, "Erro ao descartar a proposta antiga", error);
  }
  return responderGravacao(res, 200, resposta);
}

export async function calcularReajustes(req, res) {
  const clienteId = exigirCliente(req, res, req.body?.cliente_id);
  if (!clienteId) return;
  try {
    const { calculados, aguardando } = await calcularPropostas({ db: supabase, clienteId });
    const { data, error } = await buscarTodasAsLinhas(() =>
      supabase.from("reajustes_honorarios").select("*").eq("cliente_id", clienteId)
        .is("confirmado_em", null).order("data_base", { ascending: true }).order("id", { ascending: true }),
    );
    if (error) throw error;
    return res.status(200).json({ propostas: data, calculadas: calculados.length, aguardando });
  } catch (error) {
    return falhar(res, "Erro ao calcular os reajustes", error);
  }
}

export async function editarProposta(req, res) {
  const valor = req.body?.valor_novo;
  if (!valorValido(valor)) {
    return res.status(400).json({ erro: "valor_novo deve ser um número positivo com até 2 casas" });
  }
  const reajuste = await buscarReajuste(req, res);
  if (!reajuste) return;

  const { data, error } = await supabase.from("reajustes_honorarios")
    .update({ valor_novo: valor, editado: true })
    .eq("id", reajuste.id).is("confirmado_em", null)
    .select().maybeSingle();
  if (error) return falhar(res, "Erro ao editar a proposta", error);
  if (!data) return res.status(409).json({ erro: "Reajuste já confirmado não pode ser alterado" });
  return res.status(200).json(data);
}

const RECUSAS = {
  nao_encontrado: [404, "Reajuste não encontrado"],
  inativo: [409, "Honorário desativado"],
  sem_email: [422, "Cadastre o e-mail da empresa antes de confirmar o reajuste"],
  desatualizado: [409, "O cadastro mudou depois do cálculo. Calcule de novo antes de confirmar."],
};

export async function confirmarReajuste(req, res) {
  const reajuste = await buscarReajuste(req, res);
  if (!reajuste) return;

  const { data: resultado, error } = await supabase.rpc("confirmar_reajuste_honorario", { p_reajuste: reajuste.id });
  if (error) return falhar(res, "Erro ao confirmar o reajuste", error);
  if (RECUSAS[resultado]) {
    const [status, erro] = RECUSAS[resultado];
    return res.status(status).json({ erro });
  }

  // A confirmação já vale: falha na comunicação fica registrada e o job tenta de novo.
  if (resultado === "confirmado") {
    try {
      await comunicarReajuste(reajuste.id, { db: supabase });
    } catch (erro) {
      console.error("[honorarios.controller] Comunicação não concluída:", erro.message);
    }
  }
  const atualizado = await buscarReajuste(req, res);
  if (atualizado) {
    return res.status(200).json({ ...atualizado, ja_confirmado: resultado === "ja_confirmado" });
  }
}

export async function baixarAditivo(req, res) {
  const reajuste = await buscarReajuste(req, res);
  if (!reajuste) return;
  if (!reajuste.confirmado_em) {
    return res.status(409).json({ erro: "O aditivo só existe depois da confirmação" });
  }
  if (!reajuste.contrato) {
    return res.status(404).json({ erro: "Sem aditivo: a empresa não tinha contrato cadastrado" });
  }
  try {
    const pdf = await gerarAditivoPDF(reajuste);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="aditivo_${reajuste.data_base}.pdf"`);
    return res.status(200).send(pdf);
  } catch (error) {
    return falhar(res, "Erro ao gerar o aditivo", error);
  }
}
