import { mascararCnpj } from "../utils/comum.util.js";
import { documentoParaBuffer, desenharTabela, formatarDataHora, formatarMoeda } from "../utils/pdf.util.js";

// Saldo com a natureza no padrão contábil: D (devedor) ou C (credor).
export function formatarSaldo(valor) {
  if (!valor) return formatarMoeda(0);
  return `${formatarMoeda(Math.abs(valor))} ${valor > 0 ? "D" : "C"}`;
}

export function formatarVariacao({ destaque, variacao_percentual: variacao }) {
  const texto = variacao === null ? (destaque ? "nova" : "-") : `${variacao.toFixed(2).replace(".", ",")}%`;
  return destaque ? `* ${texto}` : texto;
}

export function gerarBalancetePDF({ cliente, ano, mes, percentual, geradoEm, linhas, totais }) {
  return documentoParaBuffer((doc) => {
    const x0 = doc.page.margins.left;
    const larguraUtil = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const limiteInferior = doc.page.height - doc.page.margins.bottom;
    let y = doc.page.margins.top;

    doc.font("Helvetica-Bold").fontSize(12).text("BALANCETE DE VERIFICAÇÃO", x0, y, { width: larguraUtil, align: "center" });
    y += 22;
    doc.fontSize(10).text(`${cliente.nome}${cliente.cnpj ? `  -  CNPJ ${mascararCnpj(cliente.cnpj)}` : ""}`, x0, y, { width: larguraUtil });
    y += 16;
    doc.font("Helvetica").fontSize(8).text(
      `Competência ${String(mes).padStart(2, "0")}/${ano}   Gerado em ${formatarDataHora(geradoEm)}   * variação acima de ${percentual}% sobre o mês anterior`,
      x0,
      y,
      { width: larguraUtil },
    );
    y += 20;

    const coluna = (chave, rotulo, proporcao, alinhamento = "right") => ({
      chave, rotulo, largura: larguraUtil * proporcao, alinhamento,
    });
    y = desenharTabela(
      doc,
      { x0, larguraUtil, limiteInferior },
      y,
      "CONTAS",
      [
        coluna("codigo", "CÓDIGO", 0.11, "left"),
        coluna("nome", "CONTA", 0.27, "left"),
        coluna("anterior", "SALDO ANTERIOR", 0.14),
        coluna("debitos", "DÉBITOS", 0.13),
        coluna("creditos", "CRÉDITOS", 0.13),
        coluna("atual", "SALDO ATUAL", 0.14),
        coluna("variacao", "VAR.", 0.08),
      ],
      linhas.map((l) => ({
        codigo: l.codigo,
        nome: l.analitica ? l.nome : l.nome.toUpperCase(),
        anterior: formatarSaldo(l.saldo_anterior),
        debitos: formatarMoeda(l.debitos),
        creditos: formatarMoeda(l.creditos),
        atual: formatarSaldo(l.saldo_atual),
        variacao: formatarVariacao(l),
      })),
    );

    if (y + 30 > limiteInferior) {
      doc.addPage();
      y = doc.page.margins.top;
    }
    doc.font("Helvetica-Bold").fontSize(9).text(
      `Débitos ${formatarMoeda(totais.debitos)}   Créditos ${formatarMoeda(totais.creditos)}\n` +
        `Saldos devedores ${formatarMoeda(totais.saldo_devedor)}   Saldos credores ${formatarMoeda(totais.saldo_credor)}`,
      x0,
      y,
      { width: larguraUtil },
    );
  });
}
