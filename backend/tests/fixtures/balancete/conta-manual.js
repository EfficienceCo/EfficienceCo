// Conta feita à mão (#800): 12 lançamentos, competências 10 e 11/2026. Saldo + = devedor.
export const CONTAS = {
  banco: "1.1.1.02.01", caixa: "1.1.1.01.01", estoque: "1.1.3.01.01", fornecedores: "2.1.2.01.01",
  capital: "2.3.1.01.01", receita: "3.1.1.01.01", aluguel: "3.3.2.02.01", energia: "3.3.2.02.07",
};

// [data, débito, crédito, valor]
export const LANCAMENTOS = [
  ["2026-10-05", "banco", "capital", 10000],
  ["2026-10-06", "caixa", "banco", 1000],
  ["2026-10-08", "estoque", "fornecedores", 3000],
  ["2026-10-10", "banco", "receita", 4000],
  ["2026-10-15", "aluguel", "banco", 1500],
  ["2026-10-20", "energia", "caixa", 200],
  ["2026-11-03", "fornecedores", "banco", 2000],
  ["2026-11-05", "banco", "receita", 6000],
  ["2026-11-10", "aluguel", "banco", 1500],
  ["2026-11-12", "energia", "caixa", 260],
  ["2026-11-18", "estoque", "fornecedores", 500],
  ["2026-11-25", "caixa", "banco", 300],
];

// Novembro, percentual 20: [saldo anterior, débitos, créditos, saldo atual, variação %, destaque]
export const ESPERADO_NOVEMBRO = {
  banco: [11500, 6000, 3800, 13700, 19.13, false],
  caixa: [800, 300, 260, 840, 5, false],
  estoque: [3000, 500, 0, 3500, 16.67, false],
  fornecedores: [-3000, 2000, 500, -1500, -50, true],
  capital: [-10000, 0, 0, -10000, 0, false],
  receita: [-4000, 0, 6000, -10000, 50, true],
  aluguel: [1500, 1500, 0, 3000, 0, false],
  energia: [200, 260, 0, 460, 30, true],
};

export const TOTAIS_NOVEMBRO = { debitos: 10560, creditos: 10560, saldo_devedor: 21500, saldo_credor: 21500 };
