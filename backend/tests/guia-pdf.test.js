import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import PDFDocument from "pdfkit";
import { gerarGuiaPDF } from "../src/services/guia-pdf.service.js";

const AGORA = new Date("2026-10-05T12:00:00Z");

const das = (extra = {}) => ({
  tipo: "das",
  cnpj: "11222333000181",
  nome_contribuinte: "Padaria Modelo Ltda",
  periodo_ano: 2026,
  periodo_mes: 9,
  codigo_receita: null,
  valor: "1247.00",
  valor_diferido: "0.00",
  valor_total: "1247.00",
  vencimento: "2026-10-20",
  status: "pendente",
  aviso: null,
  memoria: {
    receita_mes: 20000, rbt12: 240000, anexo: "III", aliquota_efetiva: 0.0623500,
    folha12: 72000, fator_r: 0.3, diferidos: [],
  },
  ...extra,
});

const darf = (extra = {}) => ({
  ...das(),
  tipo: "darf_irrf",
  codigo_receita: "0561",
  valor: "350.55",
  valor_total: "350.55",
  memoria: {
    folhas: [
      { mes_referencia: "2026-08", data_pagamento: "2026-09-04", valor: 300.5 },
      { mes_referencia: "2026-09-01", data_pagamento: "2026-09-30", valor: 50.05 },
    ],
    diferidos: [],
  },
  ...extra,
});

const comDiferido = () =>
  das({
    valor_diferido: "8.40",
    valor_total: "1255.40",
    memoria: { ...das().memoria, diferidos: [{ ano: 2026, mes: 8, valor: 8.4 }] },
  });

// Gera o PDF registrando cada texto desenhado (mesma técnica do teste da conciliação).
async function gerar(guia, amostra, agora = AGORA) {
  const textos = [];
  const { text, addPage } = PDFDocument.prototype;
  PDFDocument.prototype.text = function (texto, ...args) {
    textos.push(String(texto));
    return text.call(this, texto, ...args);
  };
  let paginas = 0; // o construtor também chama addPage
  PDFDocument.prototype.addPage = function (...args) {
    paginas += 1;
    return addPage.apply(this, args);
  };
  try {
    const buffer = await gerarGuiaPDF(guia, { agora });
    // GUIA_PDF_AMOSTRAS=<pasta> grava os PDFs para conferência visual.
    if (amostra && process.env.GUIA_PDF_AMOSTRAS) {
      mkdirSync(process.env.GUIA_PDF_AMOSTRAS, { recursive: true });
      writeFileSync(join(process.env.GUIA_PDF_AMOSTRAS, `${amostra}.pdf`), buffer);
    }
    return { buffer, texto: textos.join("\n"), textos, paginas };
  } finally {
    Object.assign(PDFDocument.prototype, { text, addPage });
  }
}

const contem = (texto, ...trechos) => {
  for (const trecho of trechos) assert.ok(texto.includes(trecho), `faltou "${trecho}" em:\n${texto}`);
};

const PROIBIDO = /c[oó]digo de barras|linha digit[aá]vel|autentica|n[uú]mero do documento|bras[aã]o/i;

describe("gerarGuiaPDF", () => {
  it("DAS: alerta, identificação, valores e memória, em uma página", async () => {
    const { buffer, texto, textos, paginas } = await gerar(das(), "das-normal");
    assert.equal(buffer.subarray(0, 5).toString(), "%PDF-");
    assert.equal(paginas, 1);
    assert.equal(textos[0], "GUIA DE CONFERÊNCIA. NÃO É DAS. NÃO USE PARA PAGAR.");
    contem(texto,
      "PGDAS-D, no Portal do Simples", "Padaria Modelo Ltda", "11.222.333/0001-81", "Setembro/2026",
      "20/10/2026", "Pendente", "R$ 1.247,00", "R$ 0,00", "TOTAL A RECOLHER",
      "R$ 20.000,00", "R$ 240.000,00", "III", "6,235%", "R$ 72.000,00", "30,00%",
    );
    assert.doesNotMatch(texto, PROIBIDO);
    assert.doesNotMatch(texto, /VENCIDA|SUBSTITUÍDA|DAS Avulso|AVISO|CÓDIGO DE RECEITA/);
  });

  it("valores são os da linha, centavo a centavo", async () => {
    const { textos } = await gerar(das({ valor: "1234567.89", valor_diferido: 0.07, valor_total: "1234567.96" }));
    for (const valor of ["R$ 1.234.567,89", "R$ 0,07", "R$ 1.234.567,96"]) assert.ok(textos.includes(valor), valor);
  });

  it("sem folha12, Fator R não se aplica (ignora o zero sentinela)", async () => {
    const { textos } = await gerar(das({ memoria: { ...das().memoria, folha12: null, fator_r: 0 } }));
    assert.equal(textos.filter((t) => t === "não se aplica").length, 2);
  });

  it("DAS com diferido: manda usar o DAS Avulso e separa os valores", async () => {
    const { texto, paginas } = await gerar(comDiferido(), "das-diferido");
    assert.equal(paginas, 1);
    contem(texto,
      "DESCONSIDERE O DAS COMUM", "DAS Avulso", "valores por tributo de cada competência",
      "NÃO calcula os valores por tributo", "Agosto/2026", "R$ 8,40", "R$ 1.255,40", "R$ 1.247,00",
    );
  });

  it("DARF: DCTFWeb, código, mês do pagamento e folhas", async () => {
    const { texto, textos, paginas } = await gerar(darf(), "darf");
    assert.equal(paginas, 1);
    assert.equal(textos[0], "GUIA DE CONFERÊNCIA. NÃO É DARF. NÃO USE PARA PAGAR.");
    contem(texto,
      "DCTFWeb", "Nunca pague por DARF comum", "COMPETÊNCIA (MÊS DO PAGAMENTO)", "0561", "08/2026", "09/2026",
      "04/09/2026", "30/09/2026", "R$ 300,50", "R$ 50,05", "R$ 350,55",
    );
    assert.doesNotMatch(texto, /DAS Avulso|PGDAS/);
    assert.doesNotMatch(texto, PROIBIDO);
  });

  it("vencida: avisa que multa e juros não estão incluídos", async () => {
    const guia = das({ periodo_mes: 8, vencimento: "2026-09-21", aviso: "Valor diferido antigo não somado." });
    const { texto, paginas } = await gerar(guia, "vencida");
    assert.equal(paginas, 1);
    contem(texto, "GUIA VENCIDA", "Multa e juros NÃO estão incluídos", "valores atualizados no portal",
      "AVISO", "Valor diferido antigo não somado.");
  });

  it("vencida usa o dia do Brasil e não vale para paga", async () => {
    const vence = (vencimento, status = "pendente") => gerar(das({ vencimento, status }));
    // AGORA é 05/10 no Brasil: vencer hoje ainda não é atraso.
    assert.doesNotMatch((await vence("2026-10-05")).texto, /VENCIDA/);
    assert.match((await vence("2026-10-04")).texto, /VENCIDA/);
    assert.doesNotMatch((await vence("2026-09-21", "paga")).texto, /VENCIDA/);
  });

  it("vencida: 01:00 UTC ainda é o dia anterior no Brasil", async () => {
    const { texto } = await gerar(das(), null, new Date("2026-10-21T01:00:00Z"));
    assert.doesNotMatch(texto, /VENCIDA/);
  });

  it("substituída fica destacada, com o motivo", async () => {
    const { texto, textos } = await gerar(
      das({ status: "substituida", motivo_substituicao: "Apuração reaberta" }), "substituida",
    );
    assert.equal(textos[2], "GUIA SUBSTITUÍDA. NÃO UTILIZE ESTES VALORES.");
    contem(texto, "Motivo: Apuração reaberta", "SUBSTITUÍDA");
  });

  it("diferida explica que não se recolhe agora", async () => {
    const { texto } = await gerar(das({ status: "diferida", valor: "8.40", valor_total: "8.40" }));
    contem(texto, "Diferida", "não se recolhe agora");
  });

  it("nome e aviso enormes não quebram a página", async () => {
    const guia = comDiferido();
    guia.nome_contribuinte = "Comércio Varejista de Produtos Alimentícios e Utilidades Domésticas ".repeat(8);
    guia.aviso = "Conferir o valor antes de declarar. ".repeat(200);
    const { paginas } = await gerar(guia);
    assert.equal(paginas, 1);
    const longo = await gerar(das({ nome_contribuinte: guia.nome_contribuinte }), "nome-longo");
    assert.equal(longo.paginas, 1);
  });

  it("muitas folhas paginam repetindo o alerta", async () => {
    const folhas = Array.from({ length: 80 }, () => ({ mes_referencia: "2026-08", data_pagamento: "2026-09-04", valor: 1 }));
    const { textos, paginas } = await gerar(darf({ memoria: { folhas, diferidos: [] } }), "muitas-folhas");
    assert.equal(paginas, 2);
    assert.equal(textos.filter((t) => t.startsWith("GUIA DE CONFERÊNCIA")).length, 2);
  });
});
