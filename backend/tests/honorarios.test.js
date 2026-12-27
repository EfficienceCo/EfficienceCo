// REAJ-HON (#802): índice, cálculo, e-mail e aditivo, sem banco e sem rede.
import test, { mock, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";
import { responderFonte, IGPM_MENSAL } from "./fixtures/honorarios/series-oficiais.js";

const smtp = { opcoes: null, verify: null, sendMail: null, enviados: [] };
mock.module("nodemailer", {
  defaultExport: {
    createTransport: (opcoes) => ({
      verify: async () => { smtp.opcoes = opcoes; if (smtp.verify) throw smtp.verify; },
      sendMail: async (m) => { if (smtp.sendMail) throw smtp.sendMail; smtp.enviados.push(m); },
    }),
  },
});

const { janelaDoIndice, buscarAcumulado, IndiceIndisponivel } = await import("../src/services/indices.service.js");
const { valorReajustado } = await import("../src/services/honorarios-calculo.service.js");
const { enviarEmail, emailValido } = await import("../src/services/email.service.js");
const { gerarAditivoPDF } = await import("../src/services/aditivo-pdf.service.js");
const { mensagemDoReajuste } = await import("../src/services/honorarios-comunicacao.service.js");

beforeEach(() => Object.assign(smtp, { verify: null, sendMail: null, enviados: [] }));
const fonte = async (url) => responderFonte(url);

test("janela: 12 meses encerrados no mês anterior ao da data-base", () => {
  assert.deepEqual(janelaDoIndice("2026-01-15"), { inicio: "2025-01-01", fim: "2025-12-31" });
  assert.deepEqual(janelaDoIndice("2026-12-01"), { inicio: "2025-12-01", fim: "2026-11-30" });
});

test("conta manual IPCA e INPC sobre a série oficial", async () => {
  const janela = janelaDoIndice("2026-12-01");
  assert.equal(await buscarAcumulado("IPCA", janela, fonte), 4.82);
  assert.equal(await buscarAcumulado("INPC", janela, fonte), 4.89);
  // 1480,00 x 1,0482 = 1551,336 | 890,00 x 1,0489 = 933,521
  assert.equal(valorReajustado(1480, 4.82), 1551.34);
  assert.equal(valorReajustado(890, 4.89), 933.52);
});

test("arredonda meia-unidade para cima uma vez; índice negativo não reduz", () => {
  assert.equal(valorReajustado(1000.5, 1), 1010.51); // 1010,505
  assert.equal(valorReajustado(890, -1.04), 890);
  assert.equal(valorReajustado(890, 0), 890);
});

test("IGP-M compõe as 12 variações mensais", async () => {
  assert.equal(await buscarAcumulado("IGPM", janelaDoIndice("2026-01-01"), fonte), -1.04);
  assert.equal(await buscarAcumulado("IGPM", janelaDoIndice("2026-12-01"), fonte), 6.26);
});

test("índice não publicado, incompleto ou fonte fora do ar não vira número", async () => {
  const janela = janelaDoIndice("2027-01-10"); // dez/2026 ainda não saiu
  const falhas = [
    ["IPCA", fonte],
    ["IGPM", fonte],
    ["IPCA", async () => Response.json([])],
    ["INPC", async () => new Response("erro", { status: 500 })],
    ["INPC", async () => { throw new Error("timeout"); }],
    ["IGPM", async () => Response.json(IGPM_MENSAL.slice(-11))],
  ];
  for (const [indice, buscar] of falhas) {
    await assert.rejects(buscarAcumulado(indice, janela, buscar), IndiceIndisponivel);
  }
});

test("e-mail: recusa endereço injetável e marca só a falha em que nada saiu", async () => {
  for (const ruim of ["a@b.com\r\nBcc: x@y.com", "a@b.com,x@y.com", "Nome <a@b.com>", "sem-arroba", ""]) {
    assert.equal(emailValido(ruim), false, ruim);
  }
  const enviar = () => enviarEmail({ para: "a@example.invalid", assunto: "Oi\r\nBcc: x@y.com", texto: "t" });
  await enviar();
  assert.equal(smtp.enviados[0].subject, "Oi Bcc: x@y.com");
  assert.equal(smtp.enviados[0].html, undefined);
  // A senha nunca vai em texto puro: TLS direto na 465, STARTTLS obrigatório nas demais.
  assert.deepEqual([smtp.opcoes.secure, smtp.opcoes.requireTLS], [false, true]);

  smtp.verify = new Error("conexão recusada");
  await assert.rejects(enviar, (e) => e.naoEnviado === true);
  smtp.verify = null;
  smtp.sendMail = Object.assign(new Error("caixa cheia"), { responseCode: 452 });
  await assert.rejects(enviar, (e) => e.naoEnviado === true);
  smtp.sendMail = new Error("Timeout");
  await assert.rejects(enviar, (e) => e.naoEnviado === undefined);
});

const textoDoPdf = (pdf) => {
  const bruto = pdf.toString("latin1");
  return [...bruto.matchAll(/stream\n([\s\S]*?)\nendstream/g)]
    .flatMap(([, s]) => [...inflateSync(Buffer.from(s, "latin1")).toString("latin1").matchAll(/\[(.*?)\] TJ/g)])
    .map(([, tj]) => [...tj.matchAll(/<([0-9a-f]*)>/g)].map(([, h]) => Buffer.from(h, "hex").toString("latin1")).join(""))
    .join("\n");
};

const CONFIRMADO = {
  escritorio_nome: "Escritório Sintético", escritorio_cnpj: "11222333000181",
  empresa_nome: "Empresa Exemplo A", empresa_documento: "11444777000161", empresa_email: "a@example.invalid",
  contrato: "CT-001/2025", indice: "IPCA", percentual: 4.82, periodo_inicio: "2025-12-01",
  periodo_fim: "2026-11-30", valor_antigo: 1480, valor_novo: 1551.34, vigencia: "2027-02-01",
};

test("aditivo traz partes, contrato, valores, índice, vigência e assinaturas", async () => {
  const texto = textoDoPdf(await gerarAditivoPDF(CONFIRMADO));
  for (const trecho of [
    "ADITIVO CONTRATUAL", "Escritório Sintético, CNPJ 11.222.333/0001-81",
    "Empresa Exemplo A, documento 11.444.777/0001-61", "CT-001/2025", "R$ 1.480,00",
    "IPCA (IBGE) acumulado de 01/12/2025 a 30/11/2026: 4,82%", "R$ 1.551,34", "a partir de 01/02/2027", "______",
  ]) assert.ok(texto.includes(trecho), `faltou: ${trecho}\n${texto}`);
});

test("mensagem em português, sem código interno", () => {
  const { assunto, texto } = mensagemDoReajuste({ ...CONFIRMADO, indice: "IGPM" });
  assert.equal(assunto, "Reajuste de honorários a partir de 02/2027");
  assert.match(texto, /vigência a partir de 01\/02\/2027/);
  assert.match(texto, /IGP-M \(FGV\)/);
  assert.doesNotMatch(texto, /IGPM|pendente|undefined|null/);
});
