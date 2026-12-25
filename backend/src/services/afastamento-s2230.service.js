// S-2230 a partir da pendência do afastamento (#799). O XML nasce no clique, com o que vale naquele
// momento; revisão, aprovação e envio são os mesmos de /eventos-esocial.
import supabase from "../config/database.js";
import { ErroHttp, exigirDados } from "../utils/erro-http.util.js";
import { calcularAfastamentos } from "../utils/afastamento.util.js";
import { criarRascunhoEvento } from "./esocial-rascunho.service.js";
import { eventoVivo, lerAfastamentos } from "./afastamentos.service.js";

export const TIPOS_S2230 = ["inicio", "termino", "completo"];
const MOTIVO_DOENCA = "03"; // Tabela 18: acidente/doença não relacionada ao trabalho
const S2200_VALIDO = ["aprovado", "transmitindo", "transmitido", "aceito"];

const vazio = (v) => v === undefined || v === null || v === "";

// Matrícula e empregador não estão no cadastro: vêm do S-2200 aprovado; `informado` só preenche o que faltar.
async function buscarVinculo(funcionario, informado) {
  const [evento] = await exigirDados(
    supabase.from("eventos_esocial").select("dados_formulario")
      .eq("cliente_id", funcionario.cliente_id).eq("funcionario_id", funcionario.id)
      .eq("tipo_evento", "S-2200").in("status", S2200_VALIDO)
      .order("criado_em", { ascending: false }).limit(1),
  );
  const admissao = evento?.dados_formulario?.dadosAdmissao ?? {};
  const escolher = (a, b) => (vazio(a) ? b : a);
  const vinculo = {
    empregador: {
      tpInsc: escolher(admissao.empregador?.tpInsc, informado?.empregador?.tpInsc),
      nrInsc: escolher(admissao.empregador?.nrInsc, informado?.empregador?.nrInsc),
    },
    matricula: escolher(admissao.matricula, informado?.matricula),
    tpRegTrab: escolher(admissao.tpRegTrab, informado?.tpRegTrab),
  };
  const faltando = [
    ["empregador.tpInsc", vinculo.empregador.tpInsc],
    ["empregador.nrInsc", vinculo.empregador.nrInsc],
    ["matricula", vinculo.matricula],
  ].filter(([, valor]) => vazio(valor)).map(([campo]) => campo);
  if (faltando.length) {
    throw new ErroHttp(422, "Faltam dados do vínculo para o S-2230. Informe em `vinculo`.", {
      codigo: "DADOS_VINCULO_FALTANDO",
      faltando,
    });
  }
  return vinculo;
}

function montarPeriodo(tipo, afastamento, afastamentos) {
  if (tipo === "termino") return { dataFim: afastamento.data_fim };
  const mesmoMotivo = calcularAfastamentos(afastamentos).get(afastamento.id).anteriores.length > 0;
  return {
    dataInicio: afastamento.data_inicio,
    motivo: MOTIVO_DOENCA,
    mesmoMotivo,
    // Acima de 15 dias o início vai sem fim (FAQ 6.2 do eSocial).
    ...(tipo === "completo" ? { dataFim: afastamento.data_fim } : {}),
  };
}

export async function gerarS2230({ funcionario, afastamentoId, tipo, vinculoInformado }) {
  const afastamentos = await lerAfastamentos(funcionario.cliente_id, funcionario.id);
  const afastamento = afastamentos.find((a) => a.id === afastamentoId);
  const pendencias = afastamento?.afastamento_pendencias ?? [];
  const pendencia = pendencias.find((p) => p.tipo === `s2230_${tipo}` && p.status === "aberta");
  if (!pendencia) throw new ErroHttp(404, "Este afastamento não tem essa pendência de S-2230");
  if (eventoVivo(pendencia)) {
    throw new ErroHttp(409, "O S-2230 desta pendência já foi gerado", { evento_esocial_id: pendencia.evento_esocial_id });
  }
  if (tipo === "termino" && !eventoVivo(pendencias.find((p) => p.tipo === "s2230_inicio"))) {
    throw new ErroHttp(409, "Gere primeiro o S-2230 de início deste afastamento");
  }

  const dadosFormulario = {
    ...(await buscarVinculo(funcionario, vinculoInformado)),
    cpf: funcionario.cpf,
    codCateg: Number(funcionario.categoria),
    afastamento: montarPeriodo(tipo, afastamento, afastamentos),
  };
  const { status, corpo: evento } = await criarRascunhoEvento({
    clienteId: funcionario.cliente_id, funcionarioId: funcionario.id, tipoEvento: "S-2230", dadosFormulario,
  });
  if (status !== 201) {
    const { erro, ...extra } = evento;
    throw new ErroHttp(status, erro, extra);
  }

  // Só um rascunho por pendência: quem perde a corrida (clique duplo) apaga o próprio.
  let reserva = supabase.from("afastamento_pendencias").update({ evento_esocial_id: evento.id })
    .eq("afastamento_id", afastamentoId).eq("tipo", pendencia.tipo).eq("status", "aberta");
  reserva = pendencia.evento_esocial_id
    ? reserva.eq("evento_esocial_id", pendencia.evento_esocial_id)
    : reserva.is("evento_esocial_id", null);
  const { data: ligadas, error } = await reserva.select("id");
  if (error || !ligadas.length) {
    const desfeito = await supabase.from("eventos_esocial").delete().eq("id", evento.id).eq("status", "rascunho");
    if (desfeito.error) console.error("[afastamento-s2230.service] Rascunho não desfeito:", desfeito.error.message);
    if (error) throw error;
    throw new ErroHttp(409, "O S-2230 desta pendência já foi gerado");
  }
  return evento;
}
