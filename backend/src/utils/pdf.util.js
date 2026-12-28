// Desenho comum dos PDFs (folha, conciliação, balancete): caixa com borda, grade de
// células e tabela que quebra de página redesenhando o cabeçalho.
import PDFDocument from "pdfkit";

// Mesmo formato da UI (Intl pt-BR/BRL): "R$ 6.562,01". O Intl separa "R$" do número
// com NBSP; troca por espaço comum para o texto extraído do PDF bater com a tela.
const FORMATADOR_MOEDA = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function formatarMoeda(valor) {
  return FORMATADOR_MOEDA.format(Number(valor ?? 0)).replace(/\s/g, " ");
}

export function formatarDataHora(data) {
  const dia = String(data.getDate()).padStart(2, "0");
  const mes = String(data.getMonth() + 1).padStart(2, "0");
  const ano = data.getFullYear();
  const hora = String(data.getHours()).padStart(2, "0");
  const minuto = String(data.getMinutes()).padStart(2, "0");
  return `${dia}/${mes}/${ano} ${hora}:${minuto}`;
}

export function documentoParaBuffer(montarConteudo) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 50 });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    montarConteudo(doc);
    doc.end();
  });
}

// Célula com borda e, opcionalmente, um rótulo pequeno acima do valor (rótulo em cima,
// valor embaixo, sem centralização vertical).
export function desenharCelula(doc, x, y, largura, altura, texto, opcoes = {}) {
  const { rotulo, alinhamento = "left", negrito = false, tamanho = 8 } = opcoes;
  const padding = 3;
  doc.lineWidth(0.5).rect(x, y, largura, altura).stroke();
  if (rotulo) {
    doc.font("Helvetica").fontSize(6).fillColor("black")
      .text(rotulo, x + padding, y + 2, { width: largura - padding * 2 });
    doc.font(negrito ? "Helvetica-Bold" : "Helvetica").fontSize(tamanho).fillColor("black")
      .text(texto, x + padding, y + 11, { width: largura - padding * 2, align: alinhamento });
  } else {
    const offsetY = (altura - tamanho) / 2;
    doc.font(negrito ? "Helvetica-Bold" : "Helvetica").fontSize(tamanho).fillColor("black")
      .text(texto, x + padding, y + offsetY, { width: largura - padding * 2, align: alinhamento });
  }
}

export function desenharLinhaCelulas(doc, x, y, altura, colunas) {
  let cursorX = x;
  colunas.forEach((coluna) => {
    desenharCelula(doc, cursorX, y, coluna.largura, altura, coluna.texto, coluna);
    cursorX += coluna.largura;
  });
}

export function desenharHeaderTabela(doc, x, y, colunas) {
  let cursorX = x;
  colunas.forEach((coluna) => {
    doc.font("Helvetica-Bold").fontSize(7).fillColor("black")
      .text(coluna.rotulo, cursorX + 3, y + 5, { width: coluna.largura - 6, align: coluna.alinhamento || "left" });
    cursorX += coluna.largura;
  });
}

const ALTURA_LINHA_MINIMA = 14;
// Uma linha nunca passa disso (cabe folgada numa página A4): o texto que sobra é cortado com "…".
// Sem teto, uma descrição com muitas quebras viraria uma linha mais alta que a página e o pdfkit
// empurraria cada coluna para uma página diferente.
const ALTURA_LINHA_MAXIMA = 120;
const PADDING_VERTICAL_LINHA = 4;

// Quebras de linha e espaços repetidos viram um espaço só: um MEMO com muitas quebras
// resultaria numa célula alta e quase vazia.
function textoDaCelula(linha, coluna) {
  return String(linha[coluna.chave] ?? "").replace(/\s+/g, " ").trim();
}

function opcoesDaCelula(coluna) {
  return { width: coluna.largura - 6, align: coluna.alinhamento || "left" };
}

// O texto que não cabe na largura da coluna quebra em mais linhas: a altura da linha é a da
// célula mais alta, senão a linha seguinte é desenhada por cima da continuação.
export function alturaDaLinha(doc, colunas, linha) {
  doc.font("Helvetica").fontSize(8);
  const alturaTexto = Math.max(
    ...colunas.map((coluna) => doc.heightOfString(textoDaCelula(linha, coluna), opcoesDaCelula(coluna))),
  );
  return Math.min(ALTURA_LINHA_MAXIMA, Math.max(ALTURA_LINHA_MINIMA, alturaTexto + PADDING_VERTICAL_LINHA));
}

export function desenharLinhaTabela(doc, x, y, colunas, linha, alturaLinha) {
  let cursorX = x;
  colunas.forEach((coluna) => {
    doc.font("Helvetica").fontSize(8).fillColor("black")
      .text(textoDaCelula(linha, coluna), cursorX + 3, y + 3, {
        ...opcoesDaCelula(coluna),
        height: alturaLinha - PADDING_VERTICAL_LINHA,
        ellipsis: true,
      });
    cursorX += coluna.largura;
  });
}

export function fecharSegmentoTabela(doc, x, yTopo, yFim, colunas) {
  const larguraTotal = colunas.reduce((soma, coluna) => soma + coluna.largura, 0);
  doc.lineWidth(0.5).rect(x, yTopo, larguraTotal, yFim - yTopo).stroke();
  let cursorX = x;
  for (let i = 0; i < colunas.length - 1; i++) {
    cursorX += colunas[i].largura;
    doc.moveTo(cursorX, yTopo).lineTo(cursorX, yFim).stroke();
  }
}

// Título de seção + tabela com paginação própria (quebra de página redesenha o
// header da tabela no topo da nova página). Usado 2x (matches e itens sem par)
// com o mesmo mecanismo, só mudando colunas/linhas.
export function desenharTabela(doc, { x0, larguraUtil, limiteInferior }, y, titulo, colunas, linhas) {
  doc.font("Helvetica-Bold").fontSize(10).fillColor("black").text(titulo, x0, y, { width: larguraUtil });
  y += 16;

  const alturaHeader = 16;

  let yTopo = y;
  desenharHeaderTabela(doc, x0, y, colunas);
  y += alturaHeader;

  linhas.forEach((linha) => {
    const alturaLinha = alturaDaLinha(doc, colunas, linha);
    if (y + alturaLinha > limiteInferior) {
      fecharSegmentoTabela(doc, x0, yTopo, y, colunas);
      doc.addPage();
      y = doc.page.margins.top;
      yTopo = y;
      desenharHeaderTabela(doc, x0, y, colunas);
      y += alturaHeader;
    }
    desenharLinhaTabela(doc, x0, y, colunas, linha, alturaLinha);
    y += alturaLinha;
  });
  fecharSegmentoTabela(doc, x0, yTopo, y, colunas);

  return y + 14;
}
