import supabase from "../config/database.js";
import { PERFIS } from "../config/perfis.js";
import { resolverClienteId } from "../middlewares/permissao.middleware.js";
import {
  apresentarAfastamentos, cancelarAfastamento, detalharAfastamento, lerAfastamentos, registrarRetorno,
} from "../services/afastamentos.service.js";
import { gerarS2230, TIPOS_S2230 } from "../services/afastamento-s2230.service.js";
import { buscarFuncionarioPorId } from "../services/atestado-funcionario.service.js";
import { ErroHttp, exigirDados, responder } from "../utils/erro-http.util.js";
import { diasNoMes } from "../utils/afastamento.util.js";
import { dataIsoValida } from "../utils/data.util.js";
import { chaveMes } from "../utils/comum.util.js";
import { erroPeriodoConsulta, hojeNoBrasil, ultimoDiaDoMes } from "../utils/periodo.util.js";
import { ehUuid } from "../utils/uuid.util.js";

const rota = (mensagem, executar) => responder("afastamentos.controller", mensagem, executar);

function exigirClienteId(req) {
  const clienteId = resolverClienteId(req);
  if (!clienteId) throw new ErroHttp(400, "clienteId é obrigatório");
  if (!ehUuid(clienteId)) throw new ErroHttp(400, "clienteId deve ser um UUID válido");
  return clienteId;
}

// 404 (nunca 403) para afastamento inexistente ou de outro cliente. Devolve o funcionário dono.
async function buscarFuncionarioDoAfastamento(req) {
  const afastamento = await exigirDados(
    supabase.from("afastamentos").select("cliente_id, funcionario_id").eq("id", req.params.id).maybeSingle(),
  );
  const alheio = req.usuario.perfil !== PERFIS.ADMIN_EFFICIENCE && afastamento?.cliente_id !== req.usuario.cliente_id;
  if (!afastamento || alheio) throw new ErroHttp(404, "Afastamento não encontrado");
  return buscarFuncionarioPorId(afastamento.funcionario_id, afastamento.cliente_id);
}

const detalhe = (funcionario, id) => detalharAfastamento(funcionario.cliente_id, funcionario.id, id);

// GET /afastamentos?funcionarioId=
export const listarAfastamentos = rota("Erro ao listar afastamentos", async (req) => {
  const clienteId = exigirClienteId(req);
  const { funcionarioId } = req.query;
  if (funcionarioId !== undefined && !ehUuid(funcionarioId)) {
    throw new ErroHttp(400, "funcionarioId deve ser um UUID válido");
  }
  return [200, apresentarAfastamentos(await lerAfastamentos(clienteId, funcionarioId)).reverse()];
});

export const buscarAfastamento = rota("Erro ao buscar o afastamento", async (req) =>
  [200, await detalhe(await buscarFuncionarioDoAfastamento(req), req.params.id)]);

// GET /afastamentos/folha?mes=&ano= — só leitura: não toca em processamento nem em cálculo de folha.
export const consultarParaFolha = rota("Erro ao consultar afastamentos do mês", async (req) => {
  const clienteId = exigirClienteId(req);
  const { mes, ano } = req.query;
  const erro = !mes || !ano ? "mes e ano são obrigatórios" : erroPeriodoConsulta(mes, ano);
  if (erro) throw new ErroHttp(400, erro);
  const [m, a] = [Number(mes), Number(ano)];
  const competencia = chaveMes(a, m);

  const doMes = apresentarAfastamentos(await lerAfastamentos(clienteId))
    .filter((x) => x.data_inicio <= ultimoDiaDoMes(a, m) && x.data_fim >= `${competencia}-01`);
  const [folha] = await exigirDados(
    supabase.from("processamentos_folha").select("id, criado_em").eq("cliente_id", clienteId)
      .eq("mes_referencia", `${competencia}-01`).in("status", ["calculado", "concluido"])
      .order("criado_em", { ascending: false }).limit(1),
  );
  return [200, {
    mes: m,
    ano: a,
    dias_do_mes: Number(ultimoDiaDoMes(a, m).slice(8)),
    folha_calculada_em: folha?.criado_em ?? null,
    afastamentos: doMes.map((x) => ({
      afastamento_id: x.id,
      funcionario_id: x.funcionario_id,
      nome: x.funcionario_nome,
      cpf: x.funcionario_cpf,
      data_inicio: x.data_inicio,
      data_fim: x.data_fim,
      regra_15_dias: x.regra_15_dias,
      ...(x.regra_15_dias ? diasNoMes(x, x, a, m) : { dias_empresa: null, dias_inss: null, aviso: x.aviso }),
      // Mudou depois do último cálculo: refazer a folha é decisão de quem fecha.
      posterior_a_folha: Boolean(folha) && Date.parse(x.atualizado_em) > Date.parse(folha.criado_em),
    })),
  }];
});

// POST /afastamentos/:id/retorno — body: { ultimo_dia }
export const confirmarRetorno = rota("Erro ao registrar o retorno", async (req) => {
  const ultimoDia = req.body?.ultimo_dia;
  if (!dataIsoValida(ultimoDia)) throw new ErroHttp(400, "ultimo_dia deve estar no formato AAAA-MM-DD");
  if (ultimoDia > hojeNoBrasil()) throw new ErroHttp(422, "ultimo_dia não pode ser no futuro");
  const funcionario = await buscarFuncionarioDoAfastamento(req);
  return [200, await registrarRetorno({
    funcionario, afastamentoId: req.params.id, ultimoDia, usuarioId: req.usuario.id,
  })];
});

// POST /afastamentos/:id/cancelar — desfaz uma conferência errada
export const cancelar = rota("Erro ao cancelar o afastamento", async (req) => {
  const funcionario = await buscarFuncionarioDoAfastamento(req);
  await cancelarAfastamento({ funcionario, afastamentoId: req.params.id });
  return [200, { id: req.params.id, cancelado: true }];
});

// POST /afastamentos/:id/pericia/concluir
export const concluirPericia = rota("Erro ao concluir a pendência de perícia", async (req) => {
  const funcionario = await buscarFuncionarioDoAfastamento(req);
  const alteradas = await exigirDados(
    supabase.from("afastamento_pendencias").update({ status: "concluida" })
      .eq("afastamento_id", req.params.id).eq("tipo", "pericia").eq("status", "aberta").select("id"),
  );
  if (!alteradas.length) throw new ErroHttp(409, "Não há perícia pendente neste afastamento");
  return [200, await detalhe(funcionario, req.params.id)];
});

// POST /afastamentos/:id/s2230 — body: { tipo, vinculo?: { empregador, matricula, tpRegTrab } }
export const gerarEventoS2230 = rota("Erro ao gerar o S-2230", async (req) => {
  const { tipo, vinculo } = req.body ?? {};
  if (!TIPOS_S2230.includes(tipo)) throw new ErroHttp(400, `tipo deve ser um de: ${TIPOS_S2230.join(", ")}`);
  const funcionario = await buscarFuncionarioDoAfastamento(req);
  return [201, await gerarS2230({
    funcionario, afastamentoId: req.params.id, tipo, vinculoInformado: vinculo,
  })];
});
