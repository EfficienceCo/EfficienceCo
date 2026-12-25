// Atestado médico (#799): chega pelo agente como "a conferir" e não tem efeito nenhum até uma
// pessoa confirmar. Nome de pessoa e CID nunca vão para log.
import { createHash, randomUUID } from "node:crypto";
import supabase from "../config/database.js";
import { PERFIS } from "../config/perfis.js";
import { resolverClienteId } from "../middlewares/permissao.middleware.js";
import { confirmarAtestado } from "../services/afastamentos.service.js";
import { buscarFuncionarioPorId, sugerirFuncionario } from "../services/atestado-funcionario.service.js";
import { ErroHttp, exigirDados, responder } from "../utils/erro-http.util.js";
import { inteiroEstrito } from "../utils/comum.util.js";
import { dataIsoValida } from "../utils/data.util.js";
import { ehUuid } from "../utils/uuid.util.js";

const BUCKET = "atestados";
const LINK_SEGUNDOS = 300;
const MAX_DIAS = 365;
const STATUS = ["a_conferir", "confirmado", "descartado"];
const COLUNAS = `id, cliente_id, status, arquivo_nome, empresa_pasta, nome_lido, data_inicio_lida, dias_lidos,
  incertezas, funcionario_sugerido_id, data_inicio, dias, afastamento_id, conferido_por,
  conferido_em, motivo_descarte, criado_em`;

const ASSINATURAS = [
  ["application/pdf", "pdf", (b) => b.subarray(0, 1024).includes("%PDF-")],
  ["image/jpeg", "jpg", (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ["image/png", "png", (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))],
];

const rota = (mensagem, executar) => responder("atestados.controller", mensagem, executar);

function texto(valor, maximo) {
  return typeof valor === "string" && valor.trim() ? valor.trim().slice(0, maximo) : null;
}

function lerCampos(body) {
  const incertezas = new Set(String(body.incertezas ?? "").split(",").map((i) => i.trim()).filter((i) => /^[a-z_]{1,40}$/.test(i)));
  const dias = inteiroEstrito(body.dias);
  const diasValidos = dias >= 1 && dias <= MAX_DIAS;
  const inicioValido = dataIsoValida(body.data_inicio);
  // Valor ausente ou impossível fica nulo e marcado: a API não corrige nem completa leitura.
  if (!diasValidos) incertezas.add("dias");
  if (!inicioValido) incertezas.add("data_inicio");
  return {
    arquivo_nome: texto(body.arquivo_nome, 255) ?? "atestado",
    empresa_pasta: texto(body.empresa_pasta, 255),
    nome_lido: texto(body.nome, 200),
    data_inicio_lida: inicioValido ? body.data_inicio : null,
    dias_lidos: diasValidos ? dias : null,
    incertezas,
  };
}

// POST /atestados/agente — multipart "arquivo", autenticado pela licença. O escritório vem da licença.
export const receberDoAgente = rota("Erro ao registrar o atestado", async (req) => {
  const conteudo = req.file?.buffer;
  if (!conteudo?.length) throw new ErroHttp(400, "arquivo é obrigatório");
  const formato = ASSINATURAS.find(([, , confere]) => confere(conteudo));
  if (!formato) throw new ErroHttp(400, "O arquivo precisa ser PDF, JPG ou PNG");
  const [mime, extensao] = formato;
  const clienteId = req.licenca.cliente_id;

  // O agente repete o envio depois de falha de rede: o mesmo arquivo devolve o mesmo registro.
  const hash = createHash("sha256").update(conteudo).digest("hex");
  const buscarRepetido = () => exigirDados(
    supabase.from("atestados").select("id, status").eq("cliente_id", clienteId).eq("arquivo_hash", hash).maybeSingle(),
  );
  const repetido = await buscarRepetido();
  if (repetido) return [200, { ...repetido, repetido: true }];

  const { incertezas, ...campos } = lerCampos(req.body);
  const sugerido = await sugerirFuncionario({
    clienteId, cpf: req.body.cpf, nome: campos.nome_lido, data: campos.data_inicio_lida,
  });
  if (!sugerido) incertezas.add("funcionario");

  const id = randomUUID();
  const caminho = `clientes/${clienteId}/${id}.${extensao}`; // sem nome de pessoa
  const { error: erroUpload } = await supabase.storage.from(BUCKET).upload(caminho, conteudo, { contentType: mime });
  if (erroUpload) throw erroUpload;

  const { error } = await supabase.from("atestados").insert({
    id, cliente_id: clienteId, arquivo_path: caminho, arquivo_hash: hash,
    ...campos, incertezas: [...incertezas], funcionario_sugerido_id: sugerido?.id ?? null,
  });
  if (error) {
    const remocao = await supabase.storage.from(BUCKET).remove([caminho]);
    if (remocao.error) console.error("[atestados.controller] Arquivo órfão não removido:", remocao.error.message);
    const simultaneo = error.code === "23505" ? await buscarRepetido() : null;
    if (simultaneo) return [200, { ...simultaneo, repetido: true }];
    throw error;
  }
  console.log(`[atestados.controller] Atestado recebido: ${id} | cliente: ${clienteId}`);
  return [201, { id, status: "a_conferir", repetido: false }];
});

// GET /atestados?status=&limit=&offset=
export const listarAtestados = rota("Erro ao listar atestados", async (req) => {
  const clienteId = resolverClienteId(req);
  if (!clienteId) throw new ErroHttp(400, "clienteId é obrigatório");
  if (!ehUuid(clienteId)) throw new ErroHttp(400, "clienteId deve ser um UUID válido");
  const { status } = req.query;
  if (status !== undefined && !STATUS.includes(status)) {
    throw new ErroHttp(400, `status deve ser um de: ${STATUS.join(", ")}`);
  }
  const limit = Math.min(Math.max(parseInt(req.query.limit) || 50, 1), 100);
  const offset = Math.max(parseInt(req.query.offset) || 0, 0);

  let consulta = supabase.from("atestados").select(COLUNAS, { count: "exact" }).eq("cliente_id", clienteId)
    .order("criado_em", { ascending: false }).order("id").range(offset, offset + limit - 1);
  if (status) consulta = consulta.eq("status", status);
  const { data, count, error } = await consulta;
  if (error && error.message !== "Requested range not satisfiable") throw error;
  return [200, { data: data ?? [], total: count ?? 0, limit, offset }];
});

// 404 (nunca 403) para atestado inexistente ou de outro cliente.
async function buscarDoUsuario(req, colunas = COLUNAS) {
  const atestado = await exigirDados(supabase.from("atestados").select(colunas).eq("id", req.params.id).maybeSingle());
  const alheio = req.usuario.perfil !== PERFIS.ADMIN_EFFICIENCE && atestado?.cliente_id !== req.usuario.cliente_id;
  if (!atestado || alheio) throw new ErroHttp(404, "Atestado não encontrado");
  return atestado;
}

export const buscarAtestado = rota("Erro ao buscar o atestado", async (req) => [200, await buscarDoUsuario(req)]);

// GET /atestados/:id/arquivo — link que expira; o bucket é privado.
export const abrirArquivo = rota("Erro ao abrir o arquivo do atestado", async (req) => {
  const { arquivo_path: caminho } = await buscarDoUsuario(req, "cliente_id, arquivo_path");
  const { signedUrl } = await exigirDados(supabase.storage.from(BUCKET).createSignedUrl(caminho, LINK_SEGUNDOS));
  return [200, { url: signedUrl, expira_em_segundos: LINK_SEGUNDOS }];
});

// POST /atestados/:id/confirmar
// body: { funcionario_id, data_inicio, dias, acidente_trabalho, anterior_id? }
export const confirmar = rota("Erro ao confirmar o atestado", async (req) => {
  const { funcionario_id: funcionarioId, data_inicio: dataInicio, dias, acidente_trabalho: acidente, anterior_id: anteriorId } = req.body ?? {};
  if (!ehUuid(funcionarioId)) throw new ErroHttp(400, "funcionario_id deve ser um UUID válido");
  if (!dataIsoValida(dataInicio)) throw new ErroHttp(400, "data_inicio deve estar no formato AAAA-MM-DD");
  if (!Number.isInteger(dias) || dias < 1 || dias > MAX_DIAS) {
    throw new ErroHttp(400, `dias deve ser um inteiro de 1 a ${MAX_DIAS}`);
  }
  if (typeof acidente !== "boolean") throw new ErroHttp(400, "acidente_trabalho deve ser true ou false");
  if (anteriorId !== undefined && anteriorId !== null && !ehUuid(anteriorId)) {
    throw new ErroHttp(400, "anterior_id deve ser um UUID válido ou null");
  }

  const atestado = await buscarDoUsuario(req);
  if (atestado.status !== "a_conferir") throw new ErroHttp(409, "Este atestado já foi conferido");
  if (acidente) {
    throw new ErroHttp(422, "Acidente ou doença do trabalho segue outro caminho no eSocial (CAT). Este fluxo é só para doença comum.", {
      codigo: "ACIDENTE_TRABALHO",
    });
  }

  const funcionario = await buscarFuncionarioPorId(funcionarioId, atestado.cliente_id);
  if (!funcionario) throw new ErroHttp(404, "Funcionário não encontrado");
  if (dataInicio < funcionario.data_admissao
    || (funcionario.data_desligamento && dataInicio > funcionario.data_desligamento)) {
    throw new ErroHttp(422, "O funcionário não tinha vínculo ativo na data de início");
  }
  return [200, await confirmarAtestado({
    atestado, funcionario, dataInicio, dias, anteriorId, usuarioId: req.usuario.id,
  })];
});

// POST /atestados/:id/descartar — body: { motivo? }
export const descartar = rota("Erro ao descartar o atestado", async (req) => {
  const atestado = await buscarDoUsuario(req);
  const [descartado] = await exigirDados(
    supabase.from("atestados").update({
      status: "descartado",
      motivo_descarte: texto(req.body?.motivo, 500),
      conferido_por: req.usuario.id,
      conferido_em: new Date().toISOString(),
    }).eq("id", atestado.id).eq("status", "a_conferir").select(COLUNAS),
  );
  if (!descartado) throw new ErroHttp(409, "Este atestado já foi conferido");
  return [200, descartado];
});
