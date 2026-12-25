// #799: regra dos 15 dias. Os valores esperados foram contados no calendário (e o caso de 2019 é o
// exemplo do manual do eSocial, item 5.2). Nenhum saiu do código.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calcularAfastamentos, dentroDaJanela, diasNoMes, planejarPendencias, prazoTermino, regraDos15DiasSeAplica,
} from "../src/utils/afastamento.util.js";

const af = (id, data_inicio, data_fim, anterior_id = null, extra = {}) =>
  ({ id, data_inicio, data_fim, anterior_id, retorno_confirmado_em: null, ...extra });
const calcular = (...lista) => calcularAfastamentos(lista);
const resumo = (c) => [c.dias, c.dias_empresa, c.dias_inss, c.inicio_inss, c.retorno];

describe("conta dos 15 dias (Lei 8.213 art. 60)", () => {
  for (const [nome, inicio, fim, esperado] of [
    ["3 dias", "2026-08-10", "2026-08-12", [3, 3, 0, null, "2026-08-13"]],
    ["exatamente 15 dias", "2026-09-01", "2026-09-15", [15, 15, 0, null, "2026-09-16"]],
    ["16 dias", "2026-09-01", "2026-09-16", [16, 15, 1, "2026-09-16", "2026-09-17"]],
    ["20 dias cruzando o mês", "2027-01-25", "2027-02-13", [20, 15, 5, "2027-02-09", "2027-02-14"]],
    ["16 dias passando por 29/02", "2028-02-20", "2028-03-06", [16, 15, 1, "2028-03-06", "2028-03-07"]],
    ["1 dia na virada do ano", "2026-12-31", "2026-12-31", [1, 1, 0, null, "2027-01-01"]],
  ]) {
    it(nome, () => assert.deepEqual(resumo(calcular(af("a", inicio, fim)).get("a")), esperado));
  }
});

describe("mesma doença em 60 dias (Decreto 3.048 art. 75)", () => {
  const manual = [
    af("a1", "2019-03-01", "2019-03-03"),
    af("a2", "2019-03-08", "2019-03-17", "a1"),
    af("a3", "2019-04-13", "2019-04-15", "a2"),
  ];

  it("exemplo do manual: 3 + 10 + 3 dias chega ao INSS em 15/04/2019", () => {
    const c = calcular(...manual);
    assert.deepEqual(resumo(c.get("a2")), [10, 10, 0, null, "2019-03-18"]);
    assert.deepEqual(resumo(c.get("a3")), [3, 2, 1, "2019-04-15", "2019-04-16"]);
    assert.equal(c.get("a3").dias_anteriores, 13);
  });

  it("a soma obriga o S-2230 dos três, até o dia que completa 16", () => {
    const pendencias = planejarPendencias(manual, calcular(...manual));
    const envios = pendencias.filter((p) => p.tipo.startsWith("s2230"));
    assert.deepEqual(envios, ["a1", "a2", "a3"].map((id) =>
      ({ afastamento_id: id, tipo: "s2230_completo", prazo: "2019-04-15" })));
    assert.deepEqual(pendencias.filter((p) => p.tipo === "pericia"),
      [{ afastamento_id: "a3", tipo: "pericia", prazo: "2019-04-15" }]);
  });

  it("doença diferente não soma", () => {
    const lista = [af("a", "2026-09-01", "2026-09-10"), af("b", "2026-09-20", "2026-09-29")];
    const c = calcular(...lista);
    assert.equal(c.get("b").dias_inss, 0);
    assert.deepEqual(planejarPendencias(lista, c), []);
  });

  it("depois de benefício, a empresa não paga nenhum dia e o prazo é o primeiro dia", () => {
    const lista = [af("a", "2026-09-01", "2026-09-20"), af("b", "2026-10-05", "2026-10-07", "a")];
    const c = calcular(...lista);
    assert.deepEqual(resumo(c.get("b")), [3, 0, 3, "2026-10-05", "2026-10-08"]);
    assert.ok(planejarPendencias(lista, c).some(
      (p) => p.afastamento_id === "b" && p.tipo === "s2230_completo" && p.prazo === "2026-10-05"));
  });

  it("limite: retorno em 11/09; o 60º dia é 10/11 e o 61º já não soma", () => {
    const anterior = af("a", "2026-09-01", "2026-09-10");
    assert.equal(dentroDaJanela(anterior, "2026-11-10"), true);
    assert.equal(dentroDaJanela(anterior, "2026-11-11"), false);
    const c = calcular(anterior, af("b", "2026-11-11", "2026-11-20", "a"));
    assert.equal(c.get("b").dias_inss, 0);
  });
});

describe("pendências do afastamento", () => {
  const tipos = (lista, opcoes) => planejarPendencias(lista, calcular(...lista), opcoes)
    .map((p) => [p.tipo, p.prazo]);

  it("15 dias não gera nada; 20 dias gera perícia e início até o 16º dia", () => {
    assert.deepEqual(tipos([af("a", "2026-09-01", "2026-09-15")]), []);
    assert.deepEqual(tipos([af("a", "2027-01-25", "2027-02-13")]),
      [["pericia", "2027-02-09"], ["s2230_inicio", "2027-02-09"]]);
  });

  it("o término só aparece com o retorno registrado, até o dia 15 do mês seguinte", () => {
    const voltou = { retorno_confirmado_em: "2027-02-14T12:00:00Z" };
    assert.deepEqual(tipos([af("a", "2027-01-25", "2027-02-13", null, voltou)]).at(-1), ["s2230_termino", "2027-03-15"]);
    // Último dia 30/11: o retorno (01/12) já é da competência seguinte.
    assert.equal(prazoTermino("2026-11-30"), "2027-01-15");
  });

  it("início já gerado e retorno antecipado: falta só o término", () => {
    const lista = [af("a", "2026-09-01", "2026-09-12", null, { retorno_confirmado_em: "x" })];
    assert.deepEqual(tipos(lista, { inicioGerado: new Set(["a"]) }), [["s2230_termino", "2026-10-15"]]);
  });
});

describe("folha e categoria", () => {
  it("divide os 20 dias entre janeiro e fevereiro", () => {
    const a = af("a", "2027-01-25", "2027-02-13");
    const c = calcular(a).get("a");
    assert.deepEqual(diasNoMes(a, c, 2027, 1), { dias_empresa: 7, dias_inss: 0 });
    assert.deepEqual(diasNoMes(a, c, 2027, 2), { dias_empresa: 8, dias_inss: 5 });
    assert.deepEqual(diasNoMes(a, c, 2027, 3), { dias_empresa: 0, dias_inss: 0 });
  });

  it("só empregado, exceto doméstico", () => {
    assert.deepEqual(["101", "103", "104", "701", "722", ""].map(regraDos15DiasSeAplica),
      [true, true, false, false, false, false]);
  });
});
