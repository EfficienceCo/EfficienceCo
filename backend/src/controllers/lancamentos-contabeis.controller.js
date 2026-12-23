import supabase from "../config/database.js";
import { PERFIS } from "../config/perfis.js";
import { aplicarFiltroPeriodo, erroPeriodoConsulta } from "../utils/periodo.util.js";
import { buscarTodasAsLinhas } from "../utils/paginacao.util.js";
import { ehUuid } from "../utils/uuid.util.js";
import { dataIsoValida } from "../utils/data.util.js";
import { camposFaltando } from "../utils/comum.util.js";
import { CATEGORIA_MAXIMO, DESCRICAO_MAXIMO } from "../utils/texto-conciliacao.util.js";

const TIPOS_VALIDOS = new Set(["credito", "debito"]);

const CAMPOS_OBRIGATORIOS = [
  "cliente_id",
  "data_lancamento",
  "valor",
  "tipo",
  "descricao",
];

// valor é NUMERIC(15,2) (migration 67): 13 dígitos inteiros. Acima disso o
// Postgres estoura com "numeric field overflow" e o insert vira 500.
const VALOR_MAXIMO = 9999999999999.99;

function validarValor(valor) {
  const numero =
    typeof valor === "number"
      ? valor
      : typeof valor === "string" && /^\s*\d+(\.\d+)?\s*$/.test(valor)
        ? Number(valor)
        : NaN;

  if (!Number.isFinite(numero)) {
    return { erro: "valor deve ser um número" };
  }
  // Compara já arredondado a centavos: 0.001 viraria 0.00 no banco.
  const centavos = Math.round(numero * 100);
  if (centavos <= 0) {
    return { erro: "valor deve ser maior que zero" };
  }
  if (centavos / 100 > VALOR_MAXIMO) {
    return { erro: "valor excede o máximo permitido (9.999.999.999.999,99)" };
  }
  return { valor: numero };
}

// Só aceita AAAA-MM-DD: "05/02/2022" era gravado pelo Postgres como 2 de maio
// (DateStyle MDY), invertendo dia e mês em silêncio.
function validarDataLancamento(data) {
  if (!dataIsoValida(data)) {
    return { erro: "data_lancamento deve ser uma data válida no formato AAAA-MM-DD" };
  }
  return { valor: data };
}

function validarDescricao(descricao) {
  if (typeof descricao !== "string" || descricao.trim() === "") {
    return { erro: "descricao não pode ser vazia" };
  }
  const valor = descricao.trim();
  if (valor.length > DESCRICAO_MAXIMO) {
    return { erro: `descricao deve ter no máximo ${DESCRICAO_MAXIMO} caracteres` };
  }
  return { valor };
}

// Opcional. null, ausência e texto vazio viram null. Outro tipo (número,
// objeto) e texto acima do teto são 400: antes o POST gravava categoria ?? null
// sem olhar o tipo, e o PATCH atribuía o valor cru.
function validarCategoria(categoria) {
  if (categoria === null) return { valor: null };
  if (typeof categoria !== "string") {
    return { erro: "categoria deve ser um texto" };
  }
  const valor = categoria.trim();
  if (valor === "") return { valor: null };
  if (valor.length > CATEGORIA_MAXIMO) {
    return { erro: `categoria deve ter no máximo ${CATEGORIA_MAXIMO} caracteres` };
  }
  return { valor };
}

const VALIDADORES = {
  data_lancamento: validarDataLancamento,
  valor: validarValor,
  descricao: validarDescricao,
  categoria: validarCategoria,
};

// Valida só os campos presentes em body (PATCH é parcial; no POST os
// obrigatórios já foram checados por camposFaltando). Devolve os valores
// normalizados e, se houver, a mensagem de erro de cada campo.
function validarCampos(body) {
  const valores = {};
  const campos = {};
  for (const [campo, validar] of Object.entries(VALIDADORES)) {
    if (body[campo] === undefined) continue;
    const resultado = validar(body[campo]);
    if (resultado.erro) {
      campos[campo] = resultado.erro;
    } else {
      valores[campo] = resultado.valor;
    }
  }
  return { valores, campos };
}

function responderCamposInvalidos(res, campos) {
  return res.status(400).json({ erro: Object.values(campos).join("; "), campos });
}

const CAMPOS_CONTA = ["conta_debito_id", "conta_credito_id"];

// Partida dobrada: as duas contas vêm juntas, são diferentes, analíticas e do cliente.
async function validarContas(body, clienteId) {
  const ids = CAMPOS_CONTA.map((campo) => body[campo]);
  if (!ids.every(ehUuid) || ids[0] === ids[1]) {
    return { status: 400, erro: "conta_debito_id e conta_credito_id devem ser duas contas diferentes" };
  }
  const { data, error } = await supabase
    .from("plano_contas").select("id").eq("cliente_id", clienteId).eq("analitica", true).in("id", ids);
  if (error) {
    console.error("[lancamentos-contabeis.controller] Erro ao validar contas:", error.message);
    return { status: 500, erro: "Erro ao validar as contas" };
  }
  if (data.length !== 2) {
    return { status: 422, erro: "Conta inexistente no plano do cliente ou sintética" };
  }
  return { valores: { conta_debito_id: ids[0], conta_credito_id: ids[1] } };
}

const informouContas = (body) => CAMPOS_CONTA.some((campo) => body[campo] !== undefined);

// Trigger da migration 116.
function responderCompetenciaFechada(res, error) {
  if (!error.message?.includes("competencia_fechada")) return false;
  res.status(409).json({ erro: "Competência fechada: reabra o balancete antes de alterar lançamentos" });
  return true;
}

// GET usa clienteId (camelCase) — mesmo padrão do dashboard em lancamentos-fiscais.controller.js.
function resolverClienteIdQuery(req) {
  if (req.usuario?.perfil === PERFIS.ADMIN_EFFICIENCE) {
    return req.query.clienteId;
  }
  return req.usuario?.cliente_id;
}

export async function criarLancamentoContabil(req, res) {
  const faltando = camposFaltando(req.body, CAMPOS_OBRIGATORIOS);
  if (faltando.length > 0) {
    return res.status(400).json({ erro: "Campos obrigatórios faltando", faltando });
  }

  const { cliente_id, tipo } = req.body;

  if (!TIPOS_VALIDOS.has(tipo)) {
    return res.status(400).json({ erro: "tipo deve ser 'credito' ou 'debito'" });
  }

  const { valores, campos } = validarCampos(req.body);
  if (Object.keys(campos).length > 0) {
    return responderCamposInvalidos(res, campos);
  }
  const { data_lancamento, valor, descricao } = valores;

  // Isolamento multi-tenant: 404 nunca 403
  if (req.usuario.perfil !== PERFIS.ADMIN_EFFICIENCE && cliente_id !== req.usuario.cliente_id) {
    return res.status(404).json({ erro: "Cliente não encontrado" });
  }

  let contas = {};
  if (informouContas(req.body)) {
    const resultado = await validarContas(req.body, cliente_id);
    if (resultado.erro) return res.status(resultado.status).json({ erro: resultado.erro });
    contas = resultado.valores;
  }

  const { data, error } = await supabase
    .from("lancamentos_contabeis")
    .insert({
      ...contas,
      cliente_id,
      data_lancamento,
      valor,
      tipo,
      descricao,
      categoria: valores.categoria ?? null,
      criado_por: req.usuario.id,
    })
    .select()
    .single();

  if (error) {
    if (responderCompetenciaFechada(res, error)) return;
    console.error("[lancamentos-contabeis.controller] Erro ao registrar lançamento:", error.message);
    return res.status(500).json({ erro: "Erro ao registrar lançamento contábil" });
  }

  return res.status(201).json(data);
}

export async function listarLancamentosContabeis(req, res) {
  const clienteId = resolverClienteIdQuery(req);

  if (!clienteId) {
    return res.status(400).json({ erro: "clienteId é obrigatório" });
  }

  const { mes, ano } = req.query;
  if (!ehUuid(clienteId)) {
    return res.status(400).json({ erro: "clienteId deve ser um UUID" });
  }
  const erroPeriodo = erroPeriodoConsulta(mes, ano);
  if (erroPeriodo) {
    return res.status(400).json({ erro: erroPeriodo });
  }

  const { data, error } = await buscarTodasAsLinhas(() =>
    aplicarFiltroPeriodo(
      supabase
        .from("lancamentos_contabeis")
        .select("*")
        .eq("cliente_id", clienteId)
        .order("data_lancamento", { ascending: false })
        .order("id", { ascending: true }),
      "data_lancamento",
      mes,
      ano,
    ),
  );

  if (error) {
    console.error("[lancamentos-contabeis.controller] Erro ao listar lançamentos:", error.message);
    return res.status(500).json({ erro: "Erro ao listar lançamentos contábeis" });
  }

  return res.status(200).json(data);
}

export async function atualizarLancamentoContabil(req, res) {
  const { id } = req.params;

  const { data: lancamento, error: erroBusca } = await supabase
    .from("lancamentos_contabeis")
    .select("cliente_id, conciliado")
    .eq("id", id)
    .single();

  // Isolamento multi-tenant: 404 nunca 403
  if (
    erroBusca ||
    !lancamento ||
    (req.usuario.perfil !== PERFIS.ADMIN_EFFICIENCE &&
      lancamento.cliente_id !== req.usuario.cliente_id)
  ) {
    return res.status(404).json({ erro: "Lançamento contábil não encontrado" });
  }

  // Conciliado aceita só a classificação contábil, que não mexe no que foi conciliado.
  const soContas = informouContas(req.body) && Object.keys(req.body).every((c) => CAMPOS_CONTA.includes(c));
  if (lancamento.conciliado && !soContas) {
    return res.status(409).json({ erro: "Lançamento já conciliado não pode ser alterado" });
  }

  const { tipo } = req.body;

  if (tipo !== undefined && !TIPOS_VALIDOS.has(tipo)) {
    return res.status(400).json({ erro: "tipo deve ser 'credito' ou 'debito'" });
  }

  const { valores, campos } = validarCampos(req.body);
  if (Object.keys(campos).length > 0) {
    return responderCamposInvalidos(res, campos);
  }

  const updates = { ...valores };
  if (tipo !== undefined) updates.tipo = tipo;
  if (informouContas(req.body)) {
    const resultado = await validarContas(req.body, lancamento.cliente_id);
    if (resultado.erro) return res.status(resultado.status).json({ erro: resultado.erro });
    Object.assign(updates, resultado.valores);
  }

  if (Object.keys(updates).length === 0) {
    return res.status(400).json({ erro: "Nenhum campo para atualizar" });
  }

  const { data, error } = await supabase
    .from("lancamentos_contabeis")
    .update(updates)
    .eq("id", id)
    .select()
    .single();

  if (error) {
    if (responderCompetenciaFechada(res, error)) return;
    console.error("[lancamentos-contabeis.controller] Erro ao atualizar lançamento:", error.message);
    return res.status(500).json({ erro: "Erro ao atualizar lançamento contábil" });
  }

  return res.status(200).json(data);
}

export async function deletarLancamentoContabil(req, res) {
  const { id } = req.params;

  const { data: lancamento, error: erroBusca } = await supabase
    .from("lancamentos_contabeis")
    .select("cliente_id, conciliado")
    .eq("id", id)
    .single();

  // Isolamento multi-tenant: 404 nunca 403
  if (
    erroBusca ||
    !lancamento ||
    (req.usuario.perfil !== PERFIS.ADMIN_EFFICIENCE &&
      lancamento.cliente_id !== req.usuario.cliente_id)
  ) {
    return res.status(404).json({ erro: "Lançamento contábil não encontrado" });
  }

  if (lancamento.conciliado) {
    return res.status(409).json({ erro: "Lançamento já conciliado não pode ser removido" });
  }

  const { error } = await supabase.from("lancamentos_contabeis").delete().eq("id", id);

  if (error) {
    if (responderCompetenciaFechada(res, error)) return;
    // 23503 = foreign_key_violation: lançamento é referenciado por
    // pares_conciliacao (participou de alguma conciliação, mesmo sem ter
    // ficado conciliado=true — ex.: um item que caiu em "sem par"). Não dá
    // pra remover sem quebrar o histórico da(s) conciliação(ões).
    if (error.code === "23503") {
      return res.status(409).json({
        erro: "Lançamento vinculado a uma conciliação não pode ser removido",
      });
    }

    console.error("[lancamentos-contabeis.controller] Erro ao deletar lançamento:", error.message);
    return res.status(500).json({ erro: "Erro ao deletar lançamento contábil" });
  }

  return res.status(204).send();
}
