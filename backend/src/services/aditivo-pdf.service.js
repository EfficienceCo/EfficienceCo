// Aditivo contratual do reajuste, montado só com os dados congelados na confirmação.
import { documentoParaBuffer, formatarMoeda } from "./conciliacao-relatorio.service.js";

const NOMES_INDICE = { IPCA: "IPCA (IBGE)", INPC: "INPC (IBGE)", IGPM: "IGP-M (FGV)" };

export const dataBr = (iso) => String(iso).slice(0, 10).split("-").reverse().join("/");

export function formatarDocumento(documento) {
  return String(documento ?? "").length === 11
    ? documento.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4")
    : String(documento ?? "").replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
}

/** "IPCA (IBGE) acumulado de 01/12/2025 a 30/11/2026: 4,82%" */
export function descreverIndice({ indice, percentual, periodo_inicio: inicio, periodo_fim: fim }) {
  const taxa = `${Number(percentual).toFixed(2).replace(".", ",")}%`;
  if (indice === "FIXO") return `percentual fixo de ${taxa}`;
  return `${NOMES_INDICE[indice]} acumulado de ${dataBr(inicio)} a ${dataBr(fim)}: ${taxa}`;
}

export function gerarAditivoPDF(reajuste) {
  const cnpj = reajuste.escritorio_cnpj ? `, CNPJ ${formatarDocumento(reajuste.escritorio_cnpj)}` : "";
  return documentoParaBuffer((doc) => {
    doc.font("Helvetica-Bold").fontSize(13)
      .text("ADITIVO CONTRATUAL - REAJUSTE DE HONORÁRIOS", { align: "center" });
    doc.moveDown(2);
    doc.font("Helvetica").fontSize(11);
    doc.text(`CONTRATADA: ${reajuste.escritorio_nome}${cnpj}`);
    doc.text(`CONTRATANTE: ${reajuste.empresa_nome}, documento ${formatarDocumento(reajuste.empresa_documento)}`);
    doc.text(`Contrato: ${reajuste.contrato}`);
    doc.moveDown();
    doc.text("As partes registram o reajuste anual dos honorários previstos no contrato acima.");
    doc.moveDown();
    doc.text(`Valor mensal anterior: ${formatarMoeda(reajuste.valor_antigo)}`);
    doc.text(`Índice de referência: ${descreverIndice(reajuste)}`);
    doc.text(`Novo valor mensal: ${formatarMoeda(reajuste.valor_novo)}`);
    doc.text(`Vigência: a partir de ${dataBr(reajuste.vigencia)}`);
    doc.moveDown();
    doc.text("As demais cláusulas do contrato permanecem inalteradas.");
    for (const parte of [reajuste.escritorio_nome, reajuste.empresa_nome]) {
      doc.moveDown(4);
      doc.text("________________________________________");
      doc.text(parte);
    }
  });
}
