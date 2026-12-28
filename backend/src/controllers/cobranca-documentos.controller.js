import supabase from "../config/database.js";
import { PERFIS } from "../config/perfis.js";
import { cnpjValido, cpfValido, soDigitos } from "../utils/comum.util.js";
import { buscarTodasAsLinhas } from "../utils/paginacao.util.js";
import { ehUuid } from "../utils/uuid.util.js";
import { emailValido } from "../services/email.service.js";
import {
  abrirItens,
  competenciaCobrada,
  configDoEscritorio,
  emailDoContador,
  enviarCobranca,
  ERRO_SEM_EMAIL,
  itensDasEmpresas,
  STATUS_PENDENTES,
} from "../services/cobranca-documentos.service.js";
import { normalizarTipo, receberDocumento } from "../services/recebimento-documentos.service.js";
import { exigirCliente } from "./plano-contas.controller.js";

const TIPOS = ["cartao_cnpj", "contrato_social", "extrato_bancario", "folha_pagamento", "holerite",
  "nota_fiscal", "declaracao", "recibo", "outro"];
const PROCESSOS = {
  folha: "a folha", conciliacao: "a conciliação", escrituracao: "a escrituração",
  apuracao: "a apuração", declaracao: "a declaração", outro: "o mês",
};
const MARCACOES = ["aguardando", "recebido", "aprovado"];
const COMPETENCIA = /^[1-9]\d{3}-(0[1-9]|1[0-2])$/;
const SEM_CAMPOS = "Nenhum campo para atualizar";

function falhar(res, mensagem, error) {
  console.error(`[cobranca-documentos.controller] ${mensagem}:`, error.message);
  return res.status(500).json({ erro: mensagem });
}

// Erros do banco viram 500 sem repetir o tratamento em cada handler.
const tratar = (mensagem, handler) => async (req, res) => {
  try {
    return await handler(req, res);
  } catch (error) {
    return falhar(res, mensagem, error);
  }
};

async function ok(consulta) {
  const { data, error } = await consulta;
  if (error) throw error;
  return data;
}
const todas = async (montar) => ok(buscarTodasAsLinhas(montar));

const vazio = (v) => v === undefined || v === null || v === "";
const textoValido = (v, maximo = 120) =>
  typeof v === "string" && v.trim().length > 0 && v.trim().length <= maximo && !/\p{Cc}/u.test(v.trim());

// 404 (nunca 403) para registro inexistente ou de outro escritório.
async function buscarDoUsuario(req, res, tabela, id, mensagem) {
  const data = ehUuid(id) ? await ok(supabase.from(tabela).select("*").eq("id", id).maybeSingle()) : null;
  if (!data || (req.usuario.perfil !== PERFIS.ADMIN_EFFICIENCE && data.cliente_id !== req.usuario.cliente_id)) {
    res.status(404).json({ erro: mensagem });
    return null;
  }
  return data;
}
const buscarEmpresa = (req, res, id = req.params.id) =>
  buscarDoUsuario(req, res, "empresas_atendidas", id, "Empresa não encontrada");

// `atual` nulo = criação: exige os campos obrigatórios. Na edição, só o que veio.
function lerEmpresa(body, atual) {
  const dados = {};
  const veio = (campo) => body[campo] !== undefined || !atual;
  if (veio("nome")) {
    if (!textoValido(body.nome)) return { erro: "nome é obrigatório e tem no máximo 120 caracteres" };
    dados.nome = body.nome.trim();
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
  if (body.telefone !== undefined) {
    const telefone = soDigitos(body.telefone);
    if (!vazio(body.telefone) && !/^(55)?[1-9]\d{9,10}$/.test(telefone)) {
      return { erro: "telefone deve ter DDD e número" };
    }
    dados.telefone = vazio(body.telefone) ? null : telefone;
  }
  if (body.pasta !== undefined) {
    if (!vazio(body.pasta) && !textoValido(body.pasta)) return { erro: "pasta tem no máximo 120 caracteres" };
    dados.pasta = vazio(body.pasta) ? null : body.pasta.trim();
  }
  if (body.ativo !== undefined) {
    if (typeof body.ativo !== "boolean") return { erro: "ativo deve ser true ou false" };
    dados.ativo = body.ativo;
  }
  return { dados };
}

function lerDocumento(body, atual) {
  const dados = {};
  const veio = (campo) => body[campo] !== undefined || !atual;
  if (veio("tipo")) {
    const tipo = normalizarTipo(body.tipo);
    if (!TIPOS.includes(tipo)) return { erro: `tipo deve ser um de: ${TIPOS.join(", ")}` };
    dados.tipo = tipo;
  }
  if (veio("descricao")) {
    if (!textoValido(body.descricao)) return { erro: "descricao é obrigatória e tem no máximo 120 caracteres" };
    dados.descricao = body.descricao.trim();
  }
  if (veio("processo")) {
    if (!Object.hasOwn(PROCESSOS, body.processo)) return { erro: `processo deve ser um de: ${Object.keys(PROCESSOS).join(", ")}` };
    dados.processo = body.processo;
  }
  if (body.identificador !== undefined) {
    if (!vazio(body.identificador) && !textoValido(body.identificador, 60)) return { erro: "identificador tem no máximo 60 caracteres" };
    dados.identificador = vazio(body.identificador) ? null : body.identificador.trim();
  }
  if (body.ativo !== undefined) {
    if (typeof body.ativo !== "boolean") return { erro: "ativo deve ser true ou false" };
    dados.ativo = body.ativo;
  }
  return { dados };
}

function responderGravacao(res, status, { data, error }, conflito) {
  if (error?.code === "23505") return res.status(409).json({ erro: conflito });
  if (error) return falhar(res, "Erro ao salvar", error);
  return res.status(status).json(data);
}
const EMPRESA_REPETIDA = "Já existe empresa com esse documento";
const DOCUMENTO_REPETIDO = "Esse documento já está cadastrado para a empresa";

export const listarEmpresas = tratar("Erro ao listar as empresas", async (req, res) => {
  const clienteId = exigirCliente(req, res, req.query.clienteId);
  if (!clienteId) return;
  return res.json(await todas(() => supabase.from("empresas_atendidas").select("*")
    .eq("cliente_id", clienteId).order("nome").order("id")));
});

export const criarEmpresa = tratar("Erro ao salvar a empresa", async (req, res) => {
  const clienteId = exigirCliente(req, res, req.body?.cliente_id);
  if (!clienteId) return;
  const { dados, erro } = lerEmpresa(req.body ?? {}, null);
  if (erro) return res.status(400).json({ erro });
  return responderGravacao(res, 201, await supabase.from("empresas_atendidas")
    .insert({ ...dados, cliente_id: clienteId }).select().single(), EMPRESA_REPETIDA);
});

export const atualizarEmpresa = tratar("Erro ao salvar a empresa", async (req, res) => {
  const atual = await buscarEmpresa(req, res);
  if (!atual) return;
  const { dados, erro } = lerEmpresa(req.body ?? {}, atual);
  if (erro) return res.status(400).json({ erro });
  if (!Object.keys(dados).length) return res.status(400).json({ erro: SEM_CAMPOS });
  const resposta = await supabase.from("empresas_atendidas").update(dados).eq("id", atual.id).select().single();
  // Endereço novo: o que falhou sem sair volta para a fila (o job encerra o que já venceu).
  if (!resposta.error && resposta.data.email !== atual.email) {
    await ok(supabase.from("cobrancas_documentos").update({ repetir: true })
      .eq("empresa_id", atual.id).eq("status", "falha").is("reservado_em", null));
  }
  return responderGravacao(res, 200, resposta, EMPRESA_REPETIDA);
});

export const listarDocumentos = tratar("Erro ao listar os documentos", async (req, res) => {
  const empresa = await buscarEmpresa(req, res);
  if (!empresa) return;
  return res.json(await todas(() => supabase.from("documentos_esperados").select("*")
    .eq("empresa_id", empresa.id).order("descricao").order("id")));
});

export const criarDocumento = tratar("Erro ao salvar o documento", async (req, res) => {
  const empresa = await buscarEmpresa(req, res);
  if (!empresa) return;
  const { dados, erro } = lerDocumento(req.body ?? {}, null);
  if (erro) return res.status(400).json({ erro });
  const resposta = await supabase.from("documentos_esperados")
    .insert({ ...dados, cliente_id: empresa.cliente_id, empresa_id: empresa.id }).select().single();
  if (!resposta.error) {
    // Já salvo: se a abertura falhar, o job e a consulta abrem depois.
    await abrirItens(empresa.cliente_id, competenciaCobrada())
      .catch((erro) => console.error("[cobranca-documentos.controller] Itens não abertos:", erro.message));
  }
  return responderGravacao(res, 201, resposta, DOCUMENTO_REPETIDO);
});

export const atualizarDocumento = tratar("Erro ao salvar o documento", async (req, res) => {
  const atual = await buscarDoUsuario(req, res, "documentos_esperados", req.params.id, "Documento não encontrado");
  if (!atual) return;
  const { dados, erro } = lerDocumento(req.body ?? {}, atual);
  if (erro) return res.status(400).json({ erro });
  if (!Object.keys(dados).length) return res.status(400).json({ erro: SEM_CAMPOS });
  return responderGravacao(res, 200,
    await supabase.from("documentos_esperados").update(dados).eq("id", atual.id).select().single(),
    DOCUMENTO_REPETIDO);
});

// null = competência inválida (já respondido). Ausente = a cobrada neste mês.
function lerCompetencia(res, valor) {
  if (vazio(valor)) return competenciaCobrada();
  if (typeof valor === "string" && COMPETENCIA.test(valor)) return `${valor}-01`;
  res.status(400).json({ erro: "competencia deve ser AAAA-MM" });
  return null;
}

function resumir(empresa, faltam) {
  if (!faltam.length) return `Nenhum documento pendente de ${empresa}`;
  const processos = [...new Set(faltam.map((i) => PROCESSOS[i.processo]))];
  const lista = new Intl.ListFormat("pt-BR").format(processos);
  const quantos = faltam.length === 1 ? "Falta 1 documento" : `Faltam ${faltam.length} documentos`;
  return `${quantos} para fechar ${lista} de ${empresa}`;
}

export const listarPendencias = tratar("Erro ao consultar as pendências", async (req, res) => {
  const competencia = lerCompetencia(res, req.query.competencia);
  if (!competencia) return;
  let empresas;
  let clienteId;
  if (req.query.empresaId !== undefined) {
    const empresa = await buscarEmpresa(req, res, req.query.empresaId);
    if (!empresa) return;
    empresas = [empresa];
    clienteId = empresa.cliente_id;
  } else {
    clienteId = exigirCliente(req, res, req.query.clienteId);
    if (!clienteId) return;
    empresas = await todas(() => supabase.from("empresas_atendidas").select("*")
      .eq("cliente_id", clienteId).order("nome").order("id"));
  }
  if (competencia === competenciaCobrada()) await abrirItens(clienteId, competencia);

  const itens = await itensDasEmpresas(empresas.map((e) => e.id), competencia, supabase);
  const registros = await todas(() => supabase.from("cobrancas_documentos").select("*")
    .eq("cliente_id", clienteId).eq("competencia", competencia).order("criado_em").order("id"));

  const resposta = empresas.map((empresa) => {
    const doItem = itens
      .filter((i) => i.empresa_id === empresa.id)
      // Documento ou empresa desativados não cobram mais; o que já chegou continua visível.
      .filter((i) => !STATUS_PENDENTES.includes(i.status) || (empresa.ativo && i.documentos_esperados.ativo))
      .map(({ documentos_esperados: d, id, documento_id, status, recebido_em, arquivo_nome }) => ({
        id, documento_id, status, recebido_em, arquivo_nome,
        tipo: d.tipo, descricao: d.descricao, identificador: d.identificador, processo: d.processo,
      }))
      .sort((a, b) => a.descricao.localeCompare(b.descricao, "pt-BR"));
    const faltam = doItem.filter((i) => STATUS_PENDENTES.includes(i.status));
    const meus = registros.filter((r) => r.empresa_id === empresa.id);
    const aviso = meus.filter((r) => ["enviado", "link_gerado"].includes(r.status))
      .sort((a, b) => (a.enviado_em ?? a.criado_em).localeCompare(b.enviado_em ?? b.criado_em)).at(-1);
    const comErro = meus.filter((r) => r.erro && ["falha", "pendente"].includes(r.status)).at(-1);
    return {
      empresa_id: empresa.id,
      nome: empresa.nome,
      ativo: empresa.ativo,
      sem_email: !emailValido(empresa.email),
      sem_telefone: !empresa.telefone,
      faltam: faltam.length,
      bloqueados: [...new Set(faltam.map((i) => i.processo))],
      resumo: resumir(empresa.nome, faltam),
      ultimo_aviso: aviso ? {
        etapa: aviso.etapa, canal: aviso.canal, status: aviso.status,
        em: aviso.enviado_em ?? aviso.criado_em, destinatario: aviso.destinatario, link: aviso.link,
      } : null,
      ultimo_erro: comErro?.erro ?? null,
      itens: doItem,
    };
  });
  return res.json({
    competencia: competencia.slice(0, 7),
    empresas: resposta.filter((e) => e.ativo || e.itens.length),
  });
});

export const marcarPendencia = tratar("Erro ao marcar o documento", async (req, res) => {
  const item = await buscarDoUsuario(req, res, "pendencias_documentos", req.params.id, "Pendência não encontrada");
  if (!item) return;
  const status = req.body?.status;
  if (!MARCACOES.includes(status)) return res.status(400).json({ erro: `status deve ser um de: ${MARCACOES.join(", ")}` });
  const campos = status === "aguardando"
    ? { status, recebido_em: null, arquivo_nome: null }
    : { status, recebido_em: item.recebido_em ?? new Date().toISOString() };
  return res.json(await ok(supabase.from("pendencias_documentos").update(campos).eq("id", item.id).select().single()));
});

export const enviarLembrete = tratar("Erro ao enviar o lembrete", async (req, res) => {
  const empresa = await buscarEmpresa(req, res);
  if (!empresa) return;
  const competencia = lerCompetencia(res, req.body?.competencia);
  if (!competencia) return;
  const pedidos = req.body?.itens;
  if (pedidos !== undefined && !(Array.isArray(pedidos) && pedidos.length && pedidos.every(ehUuid))) {
    return res.status(400).json({ erro: "itens deve ser uma lista de ids de pendências" });
  }
  if (!empresa.ativo) return res.status(409).json({ erro: "Empresa desativada" });
  if (competencia === competenciaCobrada()) await abrirItens(empresa.cliente_id, competencia);

  const faltam = (await itensDasEmpresas([empresa.id], competencia, supabase))
    .filter((i) => STATUS_PENDENTES.includes(i.status) && i.documentos_esperados.ativo)
    .map((i) => i.id);
  if (pedidos?.some((id) => !faltam.includes(id.toLowerCase()))) {
    return res.status(409).json({ erro: "Há item que não está pendente nessa competência" });
  }
  const itens = pedidos ? [...new Set(pedidos.map((id) => id.toLowerCase()))] : faltam;
  if (!itens.length) return res.status(409).json({ erro: "Não há documento pendente" });
  if (!emailValido(empresa.email)) return res.status(422).json({ erro: ERRO_SEM_EMAIL });

  const id = await ok(supabase.rpc("registrar_lembrete_avulso",
    { p_empresa: empresa.id, p_competencia: competencia, p_chave: itens.sort().join(",") }));
  try {
    await enviarCobranca(id);
  } catch (erro) {
    // Já está registrado; o job tenta de novo.
    console.error("[cobranca-documentos.controller] Lembrete não concluído:", erro.message);
  }
  return res.json(await ok(supabase.from("cobrancas_documentos").select("*").eq("id", id).single()));
});

export const listarHistorico = tratar("Erro ao listar o histórico", async (req, res) => {
  const filtros = {};
  if (req.query.competencia !== undefined) {
    const competencia = lerCompetencia(res, req.query.competencia);
    if (!competencia) return;
    filtros.competencia = competencia;
  }
  let clienteId;
  if (req.query.empresaId !== undefined) {
    const empresa = await buscarEmpresa(req, res, req.query.empresaId);
    if (!empresa) return;
    filtros.empresa_id = empresa.id;
    clienteId = empresa.cliente_id;
  } else {
    clienteId = exigirCliente(req, res, req.query.clienteId);
    if (!clienteId) return;
  }
  return res.json(await todas(() => supabase.from("cobrancas_documentos").select("*")
    .match({ ...filtros, cliente_id: clienteId }).order("criado_em", { ascending: false }).order("id")));
});

async function responderConfig(res, config) {
  const { cliente_id: clienteId, ...campos } = config;
  return res.json({ ...campos, email_resposta_em_uso: await emailDoContador(clienteId, config, supabase) });
}

export const buscarConfig = tratar("Erro ao consultar a configuração", async (req, res) => {
  const clienteId = exigirCliente(req, res, req.query.clienteId);
  if (clienteId) return responderConfig(res, await configDoEscritorio(clienteId, supabase));
});

export const salvarConfig = tratar("Erro ao salvar a configuração", async (req, res) => {
  const clienteId = exigirCliente(req, res, req.body?.cliente_id);
  if (!clienteId) return;
  const config = await configDoEscritorio(clienteId, supabase);
  const body = req.body ?? {};
  for (const campo of ["dia_solicitacao", "dia_lembrete", "dia_alerta"]) {
    if (body[campo] !== undefined) config[campo] = body[campo];
  }
  const { dia_solicitacao: s, dia_lembrete: l, dia_alerta: a } = config;
  if (![s, l, a].every(Number.isInteger) || !(s >= 1 && s < l && l < a && a <= 28)) {
    return res.status(400).json({ erro: "Os dias vão de 1 a 28, nesta ordem: solicitação, lembrete e alerta" });
  }
  if (body.email_resposta !== undefined) {
    if (!vazio(body.email_resposta) && !emailValido(body.email_resposta)) {
      return res.status(400).json({ erro: "email_resposta inválido" });
    }
    config.email_resposta = vazio(body.email_resposta) ? null : body.email_resposta;
  }
  if (body.ativo !== undefined) {
    if (typeof body.ativo !== "boolean") return res.status(400).json({ erro: "ativo deve ser true ou false" });
    config.ativo = body.ativo;
  }
  const salva = await ok(supabase.from("cobrancas_config").upsert(config).select().single());
  return responderConfig(res, salva);
});

// Agente local (x-licenca-token): o escritório vem da licença, nunca do corpo.
export const registrarRecebimento = tratar("Erro ao registrar o recebimento", async (req, res) => {
  const { tipo, empresa, arquivo, competencia = null, contas = [], sha256 = null } = req.body ?? {};
  if (!textoValido(tipo, 40) || !textoValido(empresa, 255) || !textoValido(arquivo, 255)) {
    return res.status(400).json({ erro: "tipo, empresa e arquivo são obrigatórios" });
  }
  if (competencia !== null && !(typeof competencia === "string" && COMPETENCIA.test(competencia))) {
    return res.status(400).json({ erro: "competencia deve ser AAAA-MM ou nula" });
  }
  if (!Array.isArray(contas) || contas.length > 20 || !contas.every((c) => textoValido(c, 60))) {
    return res.status(400).json({ erro: "contas deve ser uma lista de até 20 números de conta" });
  }
  if (sha256 !== null && !(typeof sha256 === "string" && /^[0-9a-f]{64}$/i.test(sha256))) {
    return res.status(400).json({ erro: "sha256 deve ter 64 caracteres hexadecimais" });
  }
  return res.json(await receberDocumento(req.licenca.cliente_id,
    { tipo, empresa, arquivo, competencia, contas, sha256 }));
});
