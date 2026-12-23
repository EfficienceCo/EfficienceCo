// Parser de extrato OFX (SGML solto, padrão usado por bancos brasileiros —
// tags sem fechamento, ex.: <DTPOSTED>20240105 em vez de XML bem-formado).
// Extração por regex em vez de lib externa: mais tolerante a essas variações
// e evita depender de um parser XML estrito que rejeitaria o arquivo.

import { mascararConta } from "./banco-conta.util.js";
import { dataIsoValida } from "./data.util.js";
import { DESCRICAO_MAXIMO } from "./texto-conciliacao.util.js";

// `message` é o motivo técnico (tag do OFX, FITID, valor bruto): vai para log e
// para o `detalhe` da resposta. `mensagemUsuario` é a frase em português que a
// tela mostra ao contador, sem nome de tag (FRONT-CONC-1, #770).
export class OfxParseError extends Error {
  constructor(detalhe, mensagemUsuario = MENSAGEM_OFX_ILEGIVEL) {
    super(detalhe);
    this.name = "OfxParseError";
    this.mensagemUsuario = mensagemUsuario;
  }
}

const REEXPORTAR = "Exporte o extrato de novo pelo internet banking e envie outra vez.";

export const MENSAGEM_OFX_ILEGIVEL = `Não foi possível ler o arquivo como extrato OFX. ${REEXPORTAR}`;

function transacaoNoArquivo(indice) {
  return `a ${indice + 1}ª transação do arquivo`;
}

function primeiraMaiuscula(texto) {
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

function formatarInteiro(numero) {
  return new Intl.NumberFormat("pt-BR").format(numero);
}

// transacoes_extrato.valor é NUMERIC(15,2) (migration 67): 13 dígitos inteiros.
// O mesmo teto de lancamentos-contabeis. Acima disso o INSERT estoura e o
// upload virava 500 genérico.
const VALOR_MAXIMO = 9999999999999.99;
const VALOR_MAXIMO_TEXTO = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2 }).format(VALOR_MAXIMO);

// OFX de bancos brasileiros normalmente declara CHARSET:1252 (Windows-1252) ou
// nem declara — nunca UTF-8. Decodificar como UTF-8 direto corrompe silenciosamente
// acentos em MEMO/NAME. O cabeçalho em si é sempre ASCII-safe, então lemos os
// primeiros bytes como latin1 (sem risco) só pra sniffar o charset declarado.
export function decodificarOfx(buffer) {
  const cabecalho = buffer.toString("latin1", 0, Math.min(buffer.length, 512));
  const match = cabecalho.match(/CHARSET:\s*([\w-]+)/i);
  const charset = match ? match[1].toUpperCase() : null;

  if (charset === "UTF-8" || charset === "UTF8") {
    return buffer.toString("utf-8");
  }
  // 1252 / 8859-1 / ausente: latin1 é o superset seguro pra acentuação em pt-BR.
  return buffer.toString("latin1");
}

function extrairCampoOfx(bloco, tag) {
  const match = bloco.match(new RegExp(`<${tag}>([^<\r\n]*)`, "i"));
  return match ? match[1].trim() : null;
}

function contextoTransacao(indice, fitid) {
  const linha = `na transação #${indice + 1}`;
  return fitid ? `${linha} (FITID ${fitid})` : linha;
}

function parseData(dtposted, contexto, indice) {
  const transacao = primeiraMaiuscula(transacaoNoArquivo(indice));
  const digitos = (dtposted || "").match(/^(\d{4})(\d{2})(\d{2})/);
  if (!digitos) {
    throw new OfxParseError(
      `DTPOSTED inválido ou ausente ${contexto}: "${dtposted ?? ""}"`,
      `${transacao} está sem data ou com a data em formato inválido. ${REEXPORTAR}`,
    );
  }
  const [, ano, mes, dia] = digitos;
  const iso = `${ano}-${mes}-${dia}`;
  if (!dataIsoValida(iso)) {
    throw new OfxParseError(
      `DTPOSTED inexistente no calendário ${contexto}: "${dtposted}"`,
      `${transacao} tem uma data que não existe no calendário (${dia}/${mes}/${ano}). ${REEXPORTAR}`,
    );
  }
  return iso;
}

function parseValor(trnamt, contexto, indice) {
  const transacao = primeiraMaiuscula(transacaoNoArquivo(indice));
  if (trnamt === null || trnamt === undefined || trnamt === "") {
    throw new OfxParseError(`TRNAMT ausente ${contexto}`, `${transacao} está sem valor. ${REEXPORTAR}`);
  }
  const valor = Number(trnamt.replace(",", "."));
  if (!Number.isFinite(valor)) {
    throw new OfxParseError(
      `TRNAMT inválido ${contexto}: "${trnamt}"`,
      `${transacao} tem um valor que não é um número (${trnamt}). ${REEXPORTAR}`,
    );
  }
  // A coluna guarda o absoluto. Compara em centavos, como o lançamento contábil:
  // 1e15 * 100 não cabe em inteiro seguro e também estoura o NUMERIC(15,2).
  const centavos = Math.round(Math.abs(valor) * 100);
  if (!Number.isSafeInteger(centavos) || centavos / 100 > VALOR_MAXIMO) {
    throw new OfxParseError(
      `TRNAMT fora da faixa ${contexto}: "${trnamt}"`,
      `${transacao} tem um valor acima do máximo aceito (R$ ${VALOR_MAXIMO_TEXTO}). Confira o arquivo exportado.`,
    );
  }
  // A coluna é NUMERIC(15,2): decide pelo valor já em centavos, senão 0.004 passaria por
  // "diferente de zero" e seria gravado como 0.00.
  return Math.sign(valor) * (centavos / 100);
}

// Identidade do banco e da conta para detectar o mesmo FITID em extratos diferentes:
// maiúsculas, sem separadores e sem zeros à esquerda (BANKID 0237 = 237; ACCTID 123456-7 =
// 1234567). A coluna `conta` guarda só os 4 últimos dígitos, que repetem entre contas distintas.
function normalizarIdentidade(valor) {
  const normalizado = (valor || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^0+/, "");
  return normalizado || null;
}

// MEMO (ou NAME, se o MEMO vier vazio) vira transacoes_extrato.descricao.
// Acima do teto o arquivo inteiro é recusado, no mesmo caminho de DTPOSTED
// e TRNAMT: não trunca, porque o contador usa esse texto para reconhecer a linha.
function descricaoDaTransacao(memo, name, contexto, indice) {
  const memoLimpo = (memo || "").trim();
  const nameLimpo = (name || "").trim();
  const texto = memoLimpo || nameLimpo;
  if (texto.length > DESCRICAO_MAXIMO) {
    const campo = memoLimpo ? "MEMO" : "NAME";
    throw new OfxParseError(
      `${campo} acima do limite ${contexto}: ${texto.length} caracteres (máximo ${DESCRICAO_MAXIMO})`,
      `A descrição d${transacaoNoArquivo(indice)} tem ${formatarInteiro(texto.length)} caracteres; o máximo aceito é ${formatarInteiro(DESCRICAO_MAXIMO)}. Confira o arquivo exportado.`,
    );
  }
  return texto || null;
}

// Parseia o conteúdo bruto de um arquivo OFX e retorna banco/conta do
// cabeçalho e a lista de transações já normalizadas. Lança OfxParseError
// em qualquer inconsistência — o chamador deve tratar isso como 422.
export function parseOfx(conteudo) {
  if (typeof conteudo !== "string" || !/<OFX>/i.test(conteudo)) {
    throw new OfxParseError(
      "Arquivo não parece ser um OFX válido (tag <OFX> não encontrada)",
      `O arquivo enviado não é um extrato OFX. ${REEXPORTAR}`,
    );
  }

  const blocosTransacao = conteudo.match(/<STMTTRN>[\s\S]*?<\/STMTTRN>/gi);
  if (!blocosTransacao || blocosTransacao.length === 0) {
    throw new OfxParseError(
      "Nenhuma transação (<STMTTRN>) encontrada no arquivo",
      "O extrato não tem nenhuma transação. Confira se o período exportado no internet banking tem movimentações.",
    );
  }

  const bankId = extrairCampoOfx(conteudo, "BANKID") || extrairCampoOfx(conteudo, "BRANCHID");
  if (!bankId) {
    throw new OfxParseError(
      "Cabeçalho do banco (BANKID/BRANCHID) não encontrado",
      `O extrato não informa de qual banco é. ${REEXPORTAR}`,
    );
  }
  const acctId = extrairCampoOfx(conteudo, "ACCTID");

  let ignoradasValorZero = 0;
  const transacoes = blocosTransacao.map((bloco, indice) => {
    const dtposted = extrairCampoOfx(bloco, "DTPOSTED");
    const trnamt = extrairCampoOfx(bloco, "TRNAMT");
    const memo = extrairCampoOfx(bloco, "MEMO");
    const name = extrairCampoOfx(bloco, "NAME");
    const fitid = extrairCampoOfx(bloco, "FITID");
    const trntype = extrairCampoOfx(bloco, "TRNTYPE");
    const contexto = contextoTransacao(indice, fitid);

    const valorNumerico = parseValor(trnamt, contexto, indice);
    // Linha informativa do banco: não é movimentação, não há o que conciliar.
    if (valorNumerico === 0) {
      ignoradasValorZero += 1;
      return null;
    }
    const tipo = valorNumerico > 0 ? "credito" : "debito";
    const descricao = descricaoDaTransacao(memo, name, contexto, indice);

    if (trntype) {
      const esperado = tipo === "credito" ? "CREDIT" : "DEBIT";
      if (trntype.toUpperCase() !== esperado) {
        console.warn(
          `[ofx-parser] TRNTYPE (${trntype}) diverge do sinal do TRNAMT (${trnamt}) ${contexto} — usando o sinal do valor`,
        );
      }
    }

    return {
      data_lancamento: parseData(dtposted, contexto, indice),
      valor: Math.abs(valorNumerico),
      tipo,
      descricao,
      id_banco: fitid || null,
    };
  });

  const validas = transacoes.filter(Boolean);
  if (validas.length === 0) {
    throw new OfxParseError(
      "Todas as transações do arquivo têm valor zero (TRNAMT = 0)",
      "Todas as transações do extrato têm valor R$ 0,00: não há o que conciliar.",
    );
  }

  // O banco não repete FITID na mesma conta: repetido no arquivo é arquivo inconsistente
  // (ou editado à mão), e não dá para saber qual das linhas vale. FITID vazio não conta.
  const vistos = new Set();
  for (const { id_banco } of validas) {
    if (!id_banco) continue;
    if (vistos.has(id_banco)) {
      throw new OfxParseError(
        `FITID repetido no arquivo: "${id_banco}"`,
        `O extrato tem duas transações com o mesmo código de identificação do banco (${id_banco}). O arquivo pode ter sido editado. ${REEXPORTAR}`,
      );
    }
    vistos.add(id_banco);
  }

  return {
    banco: bankId,
    conta: mascararConta(acctId),
    transacoes: validas,
    ignoradas_valor_zero: ignoradasValorZero,
    banco_chave: normalizarIdentidade(bankId),
    conta_chave: normalizarIdentidade(acctId),
  };
}

function contagemPorMes(transacoes) {
  const contagem = new Map();
  for (const t of transacoes) {
    const [ano, mes] = t.data_lancamento.split("-");
    const chave = `${ano}-${mes}`;
    contagem.set(chave, (contagem.get(chave) || 0) + 1);
  }
  return contagem;
}

// Mês da maioria, na ordem em que os meses aparecem no arquivo. Empate não
// troca o primeiro: a comparação é estrita, então o segundo mês com a mesma
// quantidade não substitui o que já chegou na contagem máxima.
export function periodosDoExtrato(transacoes) {
  const contagem = contagemPorMes(transacoes);
  let maiorContagem = -1;
  for (const quantidade of contagem.values()) {
    if (quantidade > maiorContagem) maiorContagem = quantidade;
  }

  const meses = [];
  let escolhido = null;
  for (const [chave, quantidade] of contagem) {
    const [ano, mes] = chave.split("-");
    const item = { mes: Number(mes), ano: Number(ano), quantidade };
    meses.push(item);
    if (!escolhido && quantidade === maiorContagem) escolhido = item;
  }

  const empatados = meses.filter((item) => item.quantidade === maiorContagem).length;
  return {
    mes: escolhido.mes,
    ano: escolhido.ano,
    empate: empatados > 1,
    meses,
  };
}

// Infere mes/ano do extrato pela combinação mês+ano mais frequente entre as
// transações, tolerando algumas transações "vazadas" de outro mês perto da virada.
export function inferirMesAno(transacoes) {
  const { mes, ano } = periodosDoExtrato(transacoes);
  return { mes, ano };
}
