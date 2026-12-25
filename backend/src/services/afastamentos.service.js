// Afastamento por doença (#799): lê os afastamentos do funcionário, aplica a regra dos 15 dias e
// grava tudo em uma transação (funções da migration 117). Folha, eSocial e alerta só leem
// `afastamentos`, que nasce na conferência humana: o que o agente leu não tem outro caminho.
import { randomUUID } from "node:crypto";
import supabase from "../config/database.js";
import { ErroHttp, exigirDados } from "../utils/erro-http.util.js";
import { buscarTodasAsLinhas } from "../utils/paginacao.util.js";
import {
  calcularAfastamentos, contarDias, dentroDaJanela, planejarPendencias, regraDos15DiasSeAplica, somarDias,
} from "../utils/afastamento.util.js";

const COLUNAS = `id, cliente_id, funcionario_id, data_inicio, data_fim, anterior_id, retorno_confirmado_em,
  criado_em, atualizado_em, funcionarios(nome, cpf, categoria),
  afastamento_pendencias(tipo, prazo, status, evento_esocial_id, eventos_esocial(status))`;

const ERROS_DO_BANCO = {
  afastamento_desatualizado: "Os afastamentos deste funcionário mudaram. Atualize e tente de novo.",
  atestado_ja_conferido: "Este atestado já foi conferido",
  afastamento_com_evento: "O S-2230 deste afastamento já foi aprovado. Desfazer exige retificação no eSocial.",
};

async function executarNoBanco(funcao, parametros) {
  const { error } = await supabase.rpc(funcao, parametros);
  if (!error) return;
  const mensagem = ERROS_DO_BANCO[error.message];
  throw mensagem ? new ErroHttp(409, mensagem) : error;
}

/** Pendência com evento gerado e não rejeitado: o que foi para o eSocial não muda mais. */
export function eventoVivo(pendencia) {
  return Boolean(pendencia?.evento_esocial_id) && pendencia.eventos_esocial?.status !== "rejeitado";
}

const pendenciaDe = (afastamento, tipo) => afastamento.afastamento_pendencias?.find((p) => p.tipo === tipo);

/** Afastamentos do cliente (ou só de um funcionário), do mais antigo para o mais novo. */
export async function lerAfastamentos(clienteId, funcionarioId) {
  return exigirDados(buscarTodasAsLinhas(() => {
    const consulta = supabase.from("afastamentos").select(COLUNAS).eq("cliente_id", clienteId)
      .order("data_inicio", { ascending: true }).order("id", { ascending: true });
    return funcionarioId ? consulta.eq("funcionario_id", funcionarioId) : consulta;
  }));
}

/** Resposta da API para uma lista que contém TODOS os afastamentos de cada funcionário envolvido. */
export function apresentarAfastamentos(afastamentos) {
  const porFuncionario = Map.groupBy(afastamentos, (a) => a.funcionario_id);
  const calculos = new Map([...porFuncionario.values()].flatMap((lista) => [...calcularAfastamentos(lista)]));

  return afastamentos.map((a) => {
    const aplica = regraDos15DiasSeAplica(a.funcionarios.categoria);
    const { dias, retorno, dias_anteriores, dias_empresa, dias_inss, inicio_inss } = calculos.get(a.id);
    return {
      id: a.id,
      cliente_id: a.cliente_id,
      funcionario_id: a.funcionario_id,
      funcionario_nome: a.funcionarios.nome,
      funcionario_cpf: a.funcionarios.cpf,
      data_inicio: a.data_inicio,
      data_fim: a.data_fim,
      retorno,
      dias,
      anterior_id: a.anterior_id,
      retorno_confirmado_em: a.retorno_confirmado_em,
      atualizado_em: a.atualizado_em,
      regra_15_dias: aplica,
      ...(aplica
        ? { dias_anteriores, dias_empresa, dias_inss, inicio_inss }
        : { aviso: `Categoria ${a.funcionarios.categoria}: a regra dos 15 dias pagos pela empresa não se aplica. Confira com o contador.` }),
      pendencias: (a.afastamento_pendencias ?? []).filter((p) => p.status !== "dispensada").map((p) => ({
        tipo: p.tipo,
        prazo: p.prazo,
        status: p.status,
        evento_esocial_id: p.evento_esocial_id,
        evento_status: p.eventos_esocial?.status ?? null,
      })),
    };
  });
}

export async function detalharAfastamento(clienteId, funcionarioId, id) {
  return apresentarAfastamentos(await lerAfastamentos(clienteId, funcionarioId)).find((a) => a.id === id);
}

function planejar(funcionario, afastamentos) {
  if (!regraDos15DiasSeAplica(funcionario.categoria)) return [];
  const inicioGerado = new Set(
    afastamentos.filter((a) => eventoVivo(pendenciaDe(a, "s2230_inicio"))).map((a) => a.id),
  );
  return planejarPendencias(afastamentos, calcularAfastamentos(afastamentos), { inicioGerado });
}

function versao(atuais) {
  // Comparadas como texto: o timestamptz do Postgres tem microssegundos, que o Date do JS perderia.
  const ultima = atuais.map((a) => a.atualizado_em).sort().at(-1) ?? null;
  return { p_conhecidos: atuais.length, p_ultima: ultima };
}

async function salvar({ funcionario, atuais, afastamento, atestado = null, usuarioId }) {
  const depois = [...atuais.filter((a) => a.id !== afastamento.id), afastamento];
  await executarNoBanco("salvar_afastamento", {
    p_cliente: funcionario.cliente_id,
    p_funcionario: funcionario.id,
    ...versao(atuais),
    p_usuario: usuarioId,
    p_afastamento: {
      id: afastamento.id,
      data_inicio: afastamento.data_inicio,
      data_fim: afastamento.data_fim,
      anterior_id: afastamento.anterior_id,
      retorno_confirmado: Boolean(afastamento.retorno_confirmado_em),
    },
    p_atestado: atestado,
    p_pendencias: planejar(funcionario, depois),
  });
  return detalharAfastamento(funcionario.cliente_id, funcionario.id, afastamento.id);
}

const candidato = (a) =>
  ({ id: a.id, data_inicio: a.data_inicio, data_fim: a.data_fim, dias: contarDias(a.data_inicio, a.data_fim) });

/**
 * Atestado conferido: abre um afastamento novo ou prorroga o que está em curso.
 * `anteriorId`: undefined = não respondeu; null = doença diferente; uuid = mesma doença daquele.
 */
export async function confirmarAtestado({ atestado, funcionario, dataInicio, dias, anteriorId, usuarioId }) {
  const dataFim = somarDias(dataInicio, dias - 1);
  const atuais = await lerAfastamentos(funcionario.cliente_id, funcionario.id);

  const relacionados = atuais.filter((a) =>
    (a.data_inicio <= dataInicio && a.data_fim >= dataInicio) || dentroDaJanela(a, dataInicio));
  if (relacionados.length && anteriorId === undefined) {
    throw new ErroHttp(422, "Há outro afastamento nos últimos 60 dias. Informe se é a mesma doença.", {
      codigo: "MESMA_DOENCA_NAO_INFORMADA",
      candidatos: relacionados.map(candidato),
    });
  }
  let anterior = relacionados.find((a) => a.id === anteriorId);
  if (anteriorId && !anterior) {
    throw new ErroHttp(422, "anterior_id não é um afastamento deste funcionário nos últimos 60 dias");
  }

  // Apontou o mais antigo de uma sequência já ligada: vale o último dela, senão os dias do meio
  // ficariam fora da soma. `relacionados` vem do mais antigo para o mais novo.
  for (const a of anterior ? relacionados : []) {
    if (a.anterior_id === anterior.id) anterior = a;
  }

  // Prorrogação: mesma doença, sem dia trabalhado no meio e sem fim já informado ao eSocial.
  const fimInformado = anterior
    && ["s2230_completo", "s2230_termino"].some((tipo) => eventoVivo(pendenciaDe(anterior, tipo)));
  const prorroga = anterior && !anterior.retorno_confirmado_em && !fimInformado
    && dataInicio <= somarDias(anterior.data_fim, 1);
  const afastamento = prorroga
    ? { ...anterior, data_fim: dataFim > anterior.data_fim ? dataFim : anterior.data_fim }
    : { id: randomUUID(), data_inicio: dataInicio, data_fim: dataFim, anterior_id: anterior?.id ?? null };

  const outros = atuais.filter((a) => a.id !== afastamento.id);
  if (outros.some((a) => a.data_inicio <= afastamento.data_fim && a.data_fim >= afastamento.data_inicio)) {
    throw new ErroHttp(409, "O período cruza com outro afastamento deste funcionário. Confira as datas.");
  }
  // A soma é feita do mais antigo para o mais novo; fora de ordem, o posterior ficaria sem o elo.
  if (outros.some((a) => dentroDaJanela(afastamento, a.data_inicio))) {
    throw new ErroHttp(409, "Já existe afastamento posterior a este. Cancele o posterior e confirme na ordem das datas.", {
      codigo: "FORA_DE_ORDEM",
    });
  }

  return salvar({
    funcionario, atuais, afastamento, usuarioId,
    atestado: { id: atestado.id, data_inicio: dataInicio, dias },
  });
}

/** Retorno ao trabalho: fecha o afastamento no último dia realmente afastado. */
export async function registrarRetorno({ funcionario, afastamentoId, ultimoDia, usuarioId }) {
  const atuais = await lerAfastamentos(funcionario.cliente_id, funcionario.id);
  const atual = atuais.find((a) => a.id === afastamentoId);
  if (!atual) throw new ErroHttp(404, "Afastamento não encontrado");
  if (atual.retorno_confirmado_em) throw new ErroHttp(409, "O retorno já foi registrado");
  if (ultimoDia < atual.data_inicio) {
    throw new ErroHttp(422, "ultimo_dia não pode ser anterior ao início do afastamento");
  }

  if (ultimoDia !== atual.data_fim) {
    if (eventoVivo(pendenciaDe(atual, "s2230_completo"))) {
      throw new ErroHttp(409, "O S-2230 com a data de fim já foi gerado. Mudar o último dia exige retificação no eSocial.");
    }
    if (atuais.some((a) => a.data_inicio > atual.data_inicio
      && (a.data_inicio <= ultimoDia || dentroDaJanela(atual, a.data_inicio)))) {
      throw new ErroHttp(409, "Há afastamento posterior calculado com a data atual. Cancele o posterior antes de mudar o último dia.");
    }
  }
  const afastamento = { ...atual, data_fim: ultimoDia, retorno_confirmado_em: new Date().toISOString() };
  return salvar({ funcionario, atuais, afastamento, usuarioId });
}

export async function cancelarAfastamento({ funcionario, afastamentoId }) {
  const atuais = await lerAfastamentos(funcionario.cliente_id, funcionario.id);
  if (atuais.some((a) => a.anterior_id === afastamentoId)) {
    throw new ErroHttp(409, "Outro afastamento foi somado a este como mesma doença. Cancele o posterior primeiro.");
  }
  await executarNoBanco("cancelar_afastamento", {
    p_cliente: funcionario.cliente_id,
    p_funcionario: funcionario.id,
    p_afastamento: afastamentoId,
    ...versao(atuais),
    p_pendencias: planejar(funcionario, atuais.filter((a) => a.id !== afastamentoId)),
  });
}
