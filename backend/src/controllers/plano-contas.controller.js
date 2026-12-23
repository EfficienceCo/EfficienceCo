import supabase from "../config/database.js";
import { PERFIS } from "../config/perfis.js";
import { PLANO_CONTAS_PADRAO } from "../data/plano-contas-itg1000.js";
import { buscarTodasAsLinhas } from "../utils/paginacao.util.js";
import { ehUuid } from "../utils/uuid.util.js";

const CODIGO_VALIDO = /^[1-3](\.\d{1,2}){0,5}$/;
const NOME_MAXIMO = 120;

// Admin Efficience escolhe o cliente; os demais só enxergam o próprio (null = 404).
export function clienteDaRequisicao(req, informado) {
  if (req.usuario.perfil === PERFIS.ADMIN_EFFICIENCE) return informado;
  if (informado && informado !== req.usuario.cliente_id) return null;
  return req.usuario.cliente_id;
}

export function exigirCliente(req, res, informado) {
  const clienteId = clienteDaRequisicao(req, informado);
  if (clienteId === null) res.status(404).json({ erro: "Cliente não encontrado" });
  else if (!ehUuid(clienteId)) res.status(400).json({ erro: "cliente_id deve ser um UUID" });
  else return clienteId;
  return null;
}

function falhar(res, mensagem, error) {
  console.error(`[plano-contas.controller] ${mensagem}:`, error.message);
  return res.status(500).json({ erro: mensagem });
}

export async function listarPlanoContas(req, res) {
  const clienteId = exigirCliente(req, res, req.query.clienteId);
  if (!clienteId) return;

  const { data, error } = await buscarTodasAsLinhas(() =>
    supabase.from("plano_contas").select("*").eq("cliente_id", clienteId).order("codigo", { ascending: true }),
  );
  if (error) return falhar(res, "Erro ao listar o plano de contas", error);
  return res.status(200).json(data);
}

// Idempotente: conta que o cliente já tem (mesmo código) fica como está.
export async function aplicarPlanoPadrao(req, res) {
  const clienteId = exigirCliente(req, res, req.body?.cliente_id);
  if (!clienteId) return;

  const { error } = await supabase.from("plano_contas").upsert(
    PLANO_CONTAS_PADRAO.map(([codigo, nome, analitica]) => ({ cliente_id: clienteId, codigo, nome, analitica })),
    { onConflict: "cliente_id,codigo", ignoreDuplicates: true },
  );
  if (error) return falhar(res, "Erro ao criar o plano de contas padrão", error);
  return res.status(201).json({ contas: PLANO_CONTAS_PADRAO.length });
}

export async function criarConta(req, res) {
  const { codigo, nome, analitica } = req.body ?? {};
  const clienteId = exigirCliente(req, res, req.body?.cliente_id);
  if (!clienteId) return;

  if (typeof codigo !== "string" || !CODIGO_VALIDO.test(codigo)) {
    return res.status(400).json({ erro: "codigo deve seguir o formato 1.1.1.01.01 (grupo 1, 2 ou 3)" });
  }
  if (typeof nome !== "string" || !nome.trim() || nome.trim().length > NOME_MAXIMO) {
    return res.status(400).json({ erro: `nome é obrigatório e tem no máximo ${NOME_MAXIMO} caracteres` });
  }
  if (typeof analitica !== "boolean") {
    return res.status(400).json({ erro: "analitica deve ser true ou false" });
  }

  const codigoPai = codigo.slice(0, codigo.lastIndexOf("."));
  if (codigo.includes(".")) {
    const { data: pai, error } = await supabase
      .from("plano_contas").select("analitica")
      .eq("cliente_id", clienteId).eq("codigo", codigoPai).maybeSingle();
    if (error) return falhar(res, "Erro ao verificar a conta superior", error);
    if (!pai || pai.analitica) {
      return res.status(422).json({ erro: `A conta superior ${codigoPai} não existe ou não é sintética` });
    }
  }

  const { data, error } = await supabase
    .from("plano_contas")
    .insert({ cliente_id: clienteId, codigo, nome: nome.trim(), analitica })
    .select()
    .single();
  if (error?.code === "23505") return res.status(409).json({ erro: "Já existe uma conta com esse código" });
  if (error) return falhar(res, "Erro ao criar a conta", error);
  return res.status(201).json(data);
}
