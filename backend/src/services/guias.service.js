// Emissão e pagamento das guias (#801). O DARF da folha (guias-darf.service.js) reaproveita.
import { randomUUID } from "node:crypto";
import supabase from "../config/database.js";
import { MIME_EXTENSOES, cnpjValido, soDigitos } from "../utils/comum.util.js";
import { hojeNoBrasil } from "../utils/periodo.util.js";
import { calcularSimplesNacional } from "../utils/simples-nacional.util.js";
import { vencimentoDas } from "../utils/vencimento-guia.util.js";

export const BUCKET_GUIAS = "guias";

const MOTIVO_REGIME = "Guia de DAS só para apuração do Simples Nacional.";
const MOTIVO_CNPJ = "Cadastro do cliente sem CNPJ válido. Informe o CNPJ e emita a guia de novo.";
export const MOTIVO_VALOR_ZERO = "Valor da apuração é zero: não há DAS a recolher.";

export const rotuloGuia = (guia) =>
  `${guia.tipo === "das" ? "DAS" : "DARF de IRRF"} ${String(guia.periodo_mes).padStart(2, "0")}/${guia.periodo_ano}`;

export const motivoSemCnpj = (cnpj) => (cnpjValido(soDigitos(cnpj)) ? null : MOTIVO_CNPJ);

// Só há recusa quando o banco respondeu com um código. Falha de rede (code "") ou
// resposta do gateway (sem code) pode ter vindo depois do commit: aí o arquivo fica,
// porque órfão em bucket privado é inofensivo e comprovante perdido não.
// PGRST0* e 08* são perda de conexão com o banco, igualmente ambígua.
export const recusadoPeloBanco = (error) => Boolean(error.code) && !/^(PGRST0|08)/.test(error.code);

// A guia já está gravada: falha no evento não pode virar erro para quem chamou.
export async function registrarEvento(clienteId, descricao) {
  const { error } = await supabase.from("eventos").insert({ cliente_id: clienteId, descricao, sucesso: true });
  if (error) console.error("[guias.service] Erro ao registrar evento:", error.message);
}

function memoriaDas(apuracao) {
  // A coluna guarda a alíquota com 4 casas; a conferência no portal usa todas.
  const calculo = calcularSimplesNacional({
    rbt12: Number(apuracao.rbt12_usado),
    receita_mes: Number(apuracao.receita_mes),
    anexo: apuracao.anexo,
    aplicarFatorR: false,
  });
  return {
    receita_mes: apuracao.receita_mes,
    rbt12: apuracao.rbt12_usado,
    anexo: apuracao.anexo,
    aliquota_efetiva: calculo.aliquota_efetiva ?? apuracao.aliquota_efetiva,
    folha12: apuracao.folha12,
    fator_r: apuracao.fator_r,
  };
}

// Devolve { guia } ou { status, motivo }. Erro inesperado é lançado.
export async function emitirGuiaDas(apuracao, usuarioId) {
  if (apuracao.regime !== "simples_nacional") return { status: 422, motivo: MOTIVO_REGIME };

  const { data: cliente, error: erroCliente } = await supabase
    .from("clientes").select("nome, cnpj").eq("id", apuracao.cliente_id).maybeSingle();
  if (erroCliente) throw erroCliente;

  const semCnpj = motivoSemCnpj(cliente?.cnpj);
  if (semCnpj) {
    const valor = Number(apuracao.valor_editado ?? apuracao.valor_calculado);
    return valor === 0 ? { status: 200, motivo: MOTIVO_VALOR_ZERO } : { status: 422, motivo: semCnpj };
  }

  // CNPJ corrigido no cadastro: o diferido de meses anteriores ficou no CNPJ antigo e não seria
  // somado. Reemite primeiro, do mais antigo ao mais novo.
  const { data: antigas, error: erroAntigas } = await supabase
    .from("guias").select("apuracao_id, periodo_ano, periodo_mes")
    .eq("cliente_id", apuracao.cliente_id).eq("tipo", "das").eq("status", "diferida")
    .neq("cnpj", soDigitos(cliente.cnpj)).order("periodo_ano").order("periodo_mes");
  if (erroAntigas) throw erroAntigas;
  const ordem = (p) => p.periodo_ano * 12 + p.periodo_mes;
  for (const antiga of antigas.filter((g) => ordem(g) < ordem(apuracao))) {
    const { data, error: erroApuracao } = await supabase
      .from("apuracoes").select("*").eq("id", antiga.apuracao_id).single();
    if (erroApuracao) throw erroApuracao;
    await emitirGuiaDas(data, usuarioId);
  }

  // Só para saber se a emissão criou uma guia nova (e então registrar o evento).
  const { data: anterior, error: erroAnterior } = await supabase
    .from("guias").select("id").eq("apuracao_id", apuracao.id).neq("status", "substituida").maybeSingle();
  if (erroAnterior) throw erroAnterior;

  const { data: guia, error } = await supabase.rpc("emitir_guia", {
    p_cliente: apuracao.cliente_id,
    p_guia: {
      tipo: "das",
      cnpj: soDigitos(cliente.cnpj),
      nome_contribuinte: cliente.nome,
      codigo_receita: null,
      vencimento: vencimentoDas(apuracao.periodo_ano, apuracao.periodo_mes),
      memoria: memoriaDas(apuracao),
      apuracao_id: apuracao.id,
    },
    p_usuario: usuarioId,
  });
  if (error?.message === "guia_paga") {
    return { status: 409, motivo: "A guia desta competência já está paga; a correção é a retificação no portal." };
  }
  if (error?.message === "apuracao_nao_aprovada") return { status: 409, motivo: "Apuração não está aprovada." };
  if (error) throw error;
  // Valor zero: a função devolve um registro com todos os campos nulos.
  if (!guia?.id) return { status: 200, motivo: MOTIVO_VALOR_ZERO };

  if (guia.id !== anterior?.id) await registrarEvento(guia.cliente_id, `Guia de conferência do ${rotuloGuia(guia)} gerada`);
  return { guia };
}

export const dataReal = (texto) =>
  typeof texto === "string" && /^\d{4}-\d{2}-\d{2}$/.test(texto) &&
  !Number.isNaN(Date.parse(texto)) && new Date(texto).toISOString().startsWith(texto);

// Devolve { guia } ou { status, erro }. Quem chama já conferiu que a guia é do usuário.
export async function pagarGuiaComComprovante(guia, arquivo, pagoEmInformado, usuarioId) {
  const hoje = hojeNoBrasil();
  const pagoEm = pagoEmInformado || hoje;
  if (!dataReal(pagoEm) || pagoEm > hoje) {
    return { status: 400, erro: "pago_em deve ser uma data válida (YYYY-MM-DD), não futura" };
  }
  const naoPendente = { status: 409, erro: "Só guia pendente pode ser paga" };
  if (guia.status !== "pendente") return naoPendente;

  // Caminho único: uma tentativa nunca sobrescreve o comprovante de outra.
  const caminho = `clientes/${guia.cliente_id}/${guia.id}/comprovante_${randomUUID()}.${MIME_EXTENSOES[arquivo.mimetype]}`;
  const armazenamento = supabase.storage.from(BUCKET_GUIAS);
  const { error: erroUpload } = await armazenamento.upload(caminho, arquivo.buffer, { contentType: arquivo.mimetype });
  if (erroUpload) {
    console.error("[guias.service] Erro ao salvar comprovante:", erroUpload.message);
    return { status: 500, erro: "Erro ao salvar comprovante" };
  }

  const { data, error } = await supabase.rpc("pagar_guia", {
    p_guia: guia.id, p_comprovante: caminho, p_pago_em: pagoEm, p_usuario: usuarioId,
  });
  if (error) {
    if (recusadoPeloBanco(error)) {
      const { error: erroRemover } = await armazenamento.remove([caminho]);
      if (erroRemover) console.error("[guias.service] Comprovante órfão não removido:", erroRemover.message);
    }
    if (error.message === "guia_nao_pendente") return naoPendente;
    console.error("[guias.service] Erro ao pagar guia:", error.message);
    return { status: 500, erro: "Erro ao pagar a guia" };
  }

  await registrarEvento(data.cliente_id, `Pagamento da guia de ${rotuloGuia(data)} registrado`);
  return { guia: data };
}
