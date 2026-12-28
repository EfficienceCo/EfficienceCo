// Comunica o reajuste confirmado, no máximo uma vez. Só quem troca 'pendente' por 'enviando'
// (um UPDATE atômico) envia; confirmação e job podem chamar ao mesmo tempo.
import supabasePadrao from "../config/database.js";
import { hojeNoBrasil } from "../utils/periodo.util.js";
import { buscarTodasAsLinhas } from "../utils/paginacao.util.js";
import { formatarMoeda } from "./conciliacao-relatorio.service.js";
import { dataBr, descreverIndice, gerarAditivoPDF } from "./aditivo-pdf.service.js";
import { emailConfigurado, enviarEmail } from "./email.service.js";

const ANTECEDENCIA_DIAS = 30;
// 'enviando' há mais que isso é resto de processo que caiu no meio.
const ENVIO_TRAVADO_MS = 15 * 60 * 1000;

export const ERRO_PRAZO =
  "Não foi enviado a tempo: faltam menos de 30 dias para a vigência. Avise a empresa manualmente.";
const ERRO_SEM_CONFIGURACAO = "Envio de e-mail não configurado";
const ERRO_NOVA_TENTATIVA = "Falha no envio; o sistema vai tentar de novo";
const ERRO_INCERTO =
  "Não foi possível saber se o e-mail saiu. Confira com a empresa antes de avisar de novo.";

export function mensagemDoReajuste(reajuste) {
  const inicio = dataBr(reajuste.vigencia);
  return {
    para: reajuste.empresa_email,
    assunto: `Reajuste de honorários a partir de ${inicio.slice(3)}`,
    texto: [
      `Olá, ${reajuste.empresa_nome}.`,
      "",
      `Informamos o reajuste anual dos honorários, com vigência a partir de ${inicio}.`,
      "",
      `Valor atual: ${formatarMoeda(reajuste.valor_antigo)}`,
      `Referência: ${descreverIndice(reajuste)}`,
      `Novo valor: ${formatarMoeda(reajuste.valor_novo)}`,
      ...(reajuste.contrato ? ["", "O aditivo contratual segue em anexo."] : []),
      "",
      "Em caso de dúvida, fale com a gente.",
      "",
      "Atenciosamente,",
      reajuste.escritorio_nome,
    ].join("\n"),
  };
}

function prazoPerdido(reajuste, agora) {
  const minimo = new Date(`${hojeNoBrasil(agora)}T00:00:00Z`);
  minimo.setUTCDate(minimo.getUTCDate() + ANTECEDENCIA_DIAS);
  return reajuste.vigencia < minimo.toISOString().slice(0, 10);
}

// Só transiciona a partir do status `de`; devolve a linha, ou null se outro já mexeu.
async function mudarStatus(db, id, de, campos) {
  const { data, error } = await db.from("reajustes_honorarios").update(campos)
    .eq("id", id).eq("comunicacao_status", de).select().maybeSingle();
  if (error) throw error;
  return data;
}

export async function comunicarReajuste(id, { db = supabasePadrao, agora = new Date() } = {}) {
  const reajuste = await mudarStatus(db, id, "pendente", {
    comunicacao_status: "enviando", envio_iniciado_em: agora.toISOString(),
  });
  if (!reajuste) return;

  const encerrar = (status, erro = null) =>
    mudarStatus(db, id, "enviando", {
      comunicacao_status: status,
      comunicacao_erro: erro,
      comunicado_em: status === "enviada" ? new Date().toISOString() : null,
    });

  if (prazoPerdido(reajuste, agora)) return encerrar("falha", ERRO_PRAZO);
  if (!emailConfigurado()) return encerrar("pendente", ERRO_SEM_CONFIGURACAO);

  let anexos = [];
  try {
    if (reajuste.contrato) {
      anexos = [{ filename: "aditivo.pdf", content: await gerarAditivoPDF(reajuste), contentType: "application/pdf" }];
    }
    await enviarEmail({ ...mensagemDoReajuste(reajuste), anexos });
  } catch (erro) {
    console.error(`[honorarios-comunicacao] Reajuste ${id}:`, erro.message);
    // Antes de enviarEmail (PDF) nada saiu; depois, vale a marca do service.
    const nadaSaiu = erro.naoEnviado || (reajuste.contrato && !anexos.length);
    return nadaSaiu ? encerrar("pendente", ERRO_NOVA_TENTATIVA) : encerrar("falha", ERRO_INCERTO);
  }
  return encerrar("enviada");
}

/** Varredura do job: solta envios travados e tenta os pendentes. */
export async function reenviarPendentes({ db = supabasePadrao, agora = new Date() } = {}) {
  const { error: erroTravados } = await db.from("reajustes_honorarios")
    .update({ comunicacao_status: "falha", comunicacao_erro: ERRO_INCERTO })
    .eq("comunicacao_status", "enviando")
    .lt("envio_iniciado_em", new Date(agora.getTime() - ENVIO_TRAVADO_MS).toISOString());
  if (erroTravados) throw erroTravados;

  const { data, error } = await buscarTodasAsLinhas(() =>
    db.from("reajustes_honorarios").select("id").eq("comunicacao_status", "pendente")
      .order("id", { ascending: true }),
  );
  if (error) throw error;
  let erros = 0;
  for (const { id } of data) {
    try {
      await comunicarReajuste(id, { db, agora });
    } catch (erro) {
      erros += 1;
      console.error(`[honorarios-comunicacao] Reajuste ${id}:`, erro.message);
    }
  }
  return { pendentes: data.length, erros };
}
