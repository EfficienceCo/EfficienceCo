import test from "node:test";
import assert from "node:assert/strict";
import { calcularBalancete } from "../src/utils/balancete.util.js";
import { PLANO_CONTAS_PADRAO } from "../src/data/plano-contas-itg1000.js";
import { gerarBalancetePDF } from "../src/services/balancete-pdf.service.js";
import { CONTAS, LANCAMENTOS, ESPERADO_NOVEMBRO, TOTAIS_NOVEMBRO } from "./fixtures/balancete/conta-manual.js";

const contas = PLANO_CONTAS_PADRAO.map(([codigo, nome, analitica]) => ({ id: codigo, codigo, nome, analitica }));
const lancamentos = LANCAMENTOS.map(([data_lancamento, debito, credito, valor]) => ({
  data_lancamento, valor, conta_debito_id: CONTAS[debito], conta_credito_id: CONTAS[credito],
}));
const resumo = (l) => [l.saldo_anterior, l.debitos, l.creditos, l.saldo_atual, l.variacao_percentual, l.destaque];
const calcular = (mes, percentual = 20) => calcularBalancete({ contas, lancamentos, ano: 2026, mes, percentual });

test("balancete de novembro confere com a conta feita à mão e fecha", () => {
  const { linhas, totais } = calcular(11);
  for (const [apelido, esperado] of Object.entries(ESPERADO_NOVEMBRO)) {
    assert.deepEqual(resumo(linhas.find((l) => l.codigo === CONTAS[apelido])), esperado, apelido);
  }
  assert.deepEqual(totais, TOTAIS_NOVEMBRO);
  const ativo = linhas.find((l) => l.codigo === "1");
  assert.deepEqual([ativo.saldo_anterior, ativo.saldo_atual], [15300, 18040]);
});

test("primeiro mês não tem comparação; percentual muda o que é destacado", () => {
  const outubro = calcular(10);
  assert.equal(outubro.totais.debitos, 19700);
  assert.equal(outubro.totais.creditos, 19700);
  assert.ok(outubro.linhas.every((l) => !l.destaque && l.variacao_percentual === null));
  const destacadas = calcular(11, 40).linhas.filter((l) => l.destaque && l.analitica).map((l) => l.codigo);
  assert.deepEqual(destacadas, [CONTAS.fornecedores, CONTAS.receita]);
});

test("soma em centavos não acumula erro de ponto flutuante", () => {
  const tres = [0.1, 0.1, 0.1].map((valor) => ({ ...lancamentos[0], valor }));
  const { totais } = calcularBalancete({ contas, lancamentos: tres, ano: 2026, mes: 10, percentual: 20 });
  assert.equal(totais.debitos, 0.3);
});

test("plano padrão: códigos únicos e toda conta pendurada numa sintética", () => {
  const porCodigo = new Map(contas.map((c) => [c.codigo, c]));
  assert.equal(porCodigo.size, contas.length);
  for (const { codigo } of contas.filter((c) => c.codigo.includes("."))) {
    assert.equal(porCodigo.get(codigo.slice(0, codigo.lastIndexOf(".")))?.analitica, false, codigo);
  }
});

test("PDF é gerado com o balancete", async () => {
  const pdf = await gerarBalancetePDF({
    cliente: { nome: "Cliente sintético", cnpj: null }, ano: 2026, mes: 11, percentual: 20,
    geradoEm: new Date(), ...calcular(11),
  });
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
});
