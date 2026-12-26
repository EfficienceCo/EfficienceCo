// PDF de CONFERÊNCIA do DAS e do DARF de IRRF (#801). Não é documento de arrecadação:
// o válido sai do PGDAS-D (Res. CGSN 140/2018, arts. 42 e 43) ou da DCTFWeb. Por isso
// não há nada aqui que imite documento oficial.
import { documentoParaBuffer, desenharTabela, formatarMoeda } from "./conciliacao-relatorio.service.js";
import { mascararCnpj } from "./folha.service.js";
import { hojeNoBrasil, nomeMesAno } from "../utils/periodo.util.js";

const VERMELHO = "#b00020";
const SITUACOES = {
  pendente: "Pendente",
  paga: "Paga",
  diferida: "Diferida",
  substituida: "SUBSTITUÍDA",
};

const dataBR = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "-");
const percentual = (fracao) =>
  fracao == null
    ? "-"
    : Number(fracao).toLocaleString("pt-BR", { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 4 });
const umaLinha = (texto) => String(texto ?? "").replace(/\s+/g, " ").trim();
const moeda = (valor) => (valor == null ? "-" : formatarMoeda(valor));

export function gerarGuiaPDF(guia, { agora = new Date() } = {}) {
  const das = guia.tipo === "das";
  const nomeGuia = das ? "DAS" : "DARF";
  const memoria = guia.memoria ?? {};
  const diferidos = memoria.diferidos ?? [];
  const temDiferido = Number(guia.valor_diferido) > 0;
  const competencia = nomeMesAno(Number(guia.periodo_mes), guia.periodo_ano);
  const titulo = `GUIA DE CONFERÊNCIA. NÃO É ${nomeGuia}. NÃO USE PARA PAGAR.`;
  const ondeEmitir = das
    ? "Emita o documento válido no PGDAS-D, no Portal do Simples Nacional."
    : "Emita o documento válido pela DCTFWeb, depois do fechamento do eSocial. Nunca pague por DARF comum.";

  return documentoParaBuffer((doc) => {
    const x0 = doc.page.margins.left;
    const largura = doc.page.width - x0 - doc.page.margins.right;
    const limiteInferior = doc.page.height - doc.page.margins.bottom;
    let y = 30;

    const fonte = (negrito, tamanho, cor = "black") =>
      doc.font(negrito ? "Helvetica-Bold" : "Helvetica").fontSize(tamanho).fillColor(cor);

    const garantir = (altura) => {
      if (y + altura <= limiteInferior) return;
      doc.addPage();
      y = doc.page.margins.top;
    };

    // Caixa com título e linhas de texto, na altura que o texto pedir.
    const caixa = (tituloCaixa, linhas, { cor = "black", preenchida = false, tamanhoTitulo = 11 } = {}) => {
      const opcoes = { width: largura - 20 };
      const alturaTitulo = fonte(true, tamanhoTitulo).heightOfString(tituloCaixa, opcoes);
      // Teto por linha: um aviso ou motivo enorme é cortado com "…" em vez de estourar a página.
      const alturas = linhas.map((linha) => Math.min(120, fonte(false, 9).heightOfString(linha, opcoes)));
      const altura = alturaTitulo + alturas.reduce((soma, h) => soma + h + 3, 0) + 14;
      garantir(altura);
      doc.lineWidth(1.5).rect(x0, y, largura, altura);
      if (preenchida) doc.fillAndStroke(cor, cor);
      else doc.stroke(cor);
      const corTexto = preenchida ? "white" : cor;
      fonte(true, tamanhoTitulo, corTexto).text(tituloCaixa, x0 + 10, y + 8, opcoes);
      let linhaY = y + 8 + alturaTitulo + 3;
      linhas.forEach((linha, i) => {
        fonte(false, 9, corTexto).text(linha, x0 + 10, linhaY, { ...opcoes, height: alturas[i] + 1, ellipsis: true });
        linhaY += alturas[i] + 3;
      });
      doc.strokeColor("black").lineWidth(0.5); // senão as tabelas herdam a cor da caixa
      y += altura + 10;
    };

    // Linha de campos com rótulo pequeno; a altura acompanha o maior valor.
    const campos = (itens, { tamanho = 11 } = {}) => {
      const larguraCampo = largura / itens.length;
      const opcoes = { width: larguraCampo - 12 };
      const alturaValor = Math.min(
        60,
        Math.max(...itens.map(([, valor]) => fonte(true, tamanho).heightOfString(valor, opcoes))),
      );
      const altura = alturaValor + 20;
      garantir(altura);
      itens.forEach(([rotulo, valor], i) => {
        const x = x0 + i * larguraCampo;
        doc.lineWidth(0.5).rect(x, y, larguraCampo, altura).stroke("black");
        fonte(false, 7).text(rotulo, x + 6, y + 4, opcoes);
        fonte(true, tamanho).text(valor, x + 6, y + 15, { ...opcoes, height: alturaValor + 1, ellipsis: true });
      });
      y += altura;
    };

    const tabela = (tituloTabela, colunas, linhas) => {
      garantir(60);
      y = desenharTabela(doc, { x0, larguraUtil: largura, limiteInferior }, y, tituloTabela, colunas, linhas);
    };

    // Nas páginas seguintes o alerta se repete na margem superior.
    doc.on("pageAdded", () => fonte(true, 10, VERMELHO).text(titulo, x0, 25, { width: largura, align: "center" }));

    caixa(titulo, [ondeEmitir], { cor: VERMELHO, preenchida: true, tamanhoTitulo: 14 });

    if (guia.status === "substituida") {
      caixa(
        "GUIA SUBSTITUÍDA. NÃO UTILIZE ESTES VALORES.",
        guia.motivo_substituicao ? [`Motivo: ${umaLinha(guia.motivo_substituicao)}`] : [],
        { cor: VERMELHO, tamanhoTitulo: 16 },
      );
    }
    // Só a pendente vence: paga, diferida e substituída não têm o que recolher com atraso.
    if (guia.status === "pendente" && String(guia.vencimento).slice(0, 10) < hojeNoBrasil(agora)) {
      caixa(
        "GUIA VENCIDA",
        [`Multa e juros NÃO estão incluídos. Gere o ${nomeGuia} com os valores atualizados no portal.`],
        { cor: VERMELHO },
      );
    }

    fonte(true, 13).text(das ? "Conferência do DAS (Simples Nacional)" : "Conferência do DARF de IRRF da folha", x0, y);
    y += 20;
    campos([["CONTRIBUINTE", umaLinha(guia.nome_contribuinte) || "-"]]);
    campos([
      ["CNPJ", mascararCnpj(guia.cnpj) || "-"],
      [das ? "COMPETÊNCIA" : "COMPETÊNCIA (MÊS DO PAGAMENTO)", competencia],
      ...(das ? [] : [["CÓDIGO DE RECEITA", String(guia.codigo_receita ?? "-")]]),
    ]);
    campos([
      ["VENCIMENTO", dataBR(guia.vencimento)],
      ["SITUAÇÃO", SITUACOES[guia.status] ?? String(guia.status ?? "-")],
    ]);
    campos(
      [
        ["VALOR APURADO", moeda(guia.valor)],
        ["VALOR DIFERIDO", moeda(guia.valor_diferido)],
        ["TOTAL A RECOLHER", moeda(guia.valor_total)],
      ],
      { tamanho: 15 },
    );
    y += 12;

    if (guia.status === "diferida") {
      caixa("VALOR DIFERIDO", [
        "Abaixo de R$ 10,00 não se recolhe agora: o valor é somado à competência seguinte.",
      ]);
    }
    if (guia.aviso) caixa("AVISO", [umaLinha(guia.aviso)], { cor: VERMELHO });
    if (das && temDiferido) {
      caixa("HÁ VALOR DIFERIDO: DESCONSIDERE O DAS COMUM E USE O \"DAS Avulso\"", [
        "No DAS Avulso, informe os valores por tributo de cada competência (a atual e as diferidas listadas abaixo).",
        "Este sistema NÃO calcula os valores por tributo.",
      ], { cor: VERMELHO });
    }

    if (das) {
      tabela(
        "MEMÓRIA DO CÁLCULO (para conferir e preencher no portal)",
        [
          { chave: "item", rotulo: "ITEM", largura: largura * 0.65 },
          { chave: "valor", rotulo: "VALOR", largura: largura * 0.35, alinhamento: "right" },
        ],
        [
          { item: "Receita do mês", valor: moeda(memoria.receita_mes) },
          { item: "RBT12 (receita bruta dos 12 meses anteriores)", valor: moeda(memoria.rbt12) },
          { item: "Anexo", valor: memoria.anexo ?? "-" },
          { item: "Alíquota efetiva", valor: percentual(memoria.aliquota_efetiva) },
          { item: "Folha dos 12 meses", valor: memoria.folha12 == null ? "não se aplica" : moeda(memoria.folha12) },
          // Sem folha12 o fator_r gravado é só sentinela do cálculo provisório.
          { item: "Fator R", valor: memoria.folha12 == null ? "não se aplica" : percentual(memoria.fator_r) },
        ],
      );
    } else {
      tabela(
        "MEMÓRIA DO CÁLCULO: folhas pagas no mês",
        [
          { chave: "referencia", rotulo: "REFERÊNCIA DA FOLHA", largura: largura * 0.35 },
          { chave: "pagamento", rotulo: "DATA DO PAGAMENTO", largura: largura * 0.3 },
          { chave: "valor", rotulo: "IRRF", largura: largura * 0.35, alinhamento: "right" },
        ],
        (memoria.folhas ?? []).map((folha) => ({
          referencia: dataBR(String(folha.mes_referencia ?? "").slice(0, 7)),
          pagamento: dataBR(folha.data_pagamento),
          valor: moeda(folha.valor),
        })),
      );
    }

    if (diferidos.length) {
      tabela(
        "VALORES DIFERIDOS DE COMPETÊNCIAS ANTERIORES",
        [
          { chave: "competencia", rotulo: "COMPETÊNCIA", largura: largura * 0.65 },
          { chave: "valor", rotulo: "VALOR", largura: largura * 0.35, alinhamento: "right" },
        ],
        diferidos.map((d) => ({ competencia: nomeMesAno(Number(d.mes), d.ano), valor: moeda(d.valor) })),
      );
    }
  });
}
