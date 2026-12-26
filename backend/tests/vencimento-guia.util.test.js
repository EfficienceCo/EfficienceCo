import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ehDiaUtilBancario, vencimentoDas, vencimentoDarfIrrf } from "../src/utils/vencimento-guia.util.js";

describe("ehDiaUtilBancario", () => {
  it("sábado, domingo e feriados nacionais fixos não são úteis", () => {
    for (const data of [
      "2026-06-20", "2026-09-20", "2026-01-01", "2026-04-21", "2026-05-01", "2026-09-07",
      "2026-10-12", "2026-11-02", "2028-11-15", "2026-12-25", "2026-11-20", "2024-11-20",
    ]) assert.equal(ehDiaUtilBancario(data), false, data);
  });

  it("Carnaval, Sexta-feira Santa e Corpus Christi não são úteis; Quarta de Cinzas é", () => {
    for (const data of ["2026-02-16", "2026-02-17", "2026-04-03", "2026-06-04"]) {
      assert.equal(ehDiaUtilBancario(data), false, data);
    }
    assert.equal(ehDiaUtilBancario("2026-02-18"), true);
  });

  it("20/11 só é feriado nacional de 2024 em diante (Lei 14.759/2023)", () => {
    assert.equal(ehDiaUtilBancario("2023-11-20"), true);
    assert.equal(ehDiaUtilBancario("2024-11-20"), false);
  });

  it("data inválida lança erro claro", () => {
    for (const data of ["2026-02-30", "2026-13-01", "20/10/2026", "", null, undefined, new Date()]) {
      assert.throws(() => ehDiaUtilBancario(data), /Data inválida/, String(data));
    }
  });
});

describe("vencimentoDas (dia não útil posterga)", () => {
  for (const [mes, ano, esperado] of [
    [9, 2026, "2026-10-20"],
    [5, 2026, "2026-06-22"], // sábado
    [8, 2026, "2026-09-21"], // domingo
    [10, 2026, "2026-11-23"], // feriado na sexta
    [10, 2025, "2025-11-21"],
    [3, 2025, "2025-04-22"], // domingo seguido de Tiradentes
    [1, 2023, "2023-02-22"], // Carnaval
    [10, 2023, "2023-11-20"], // 20/11 ainda não era nacional
    [11, 2026, "2026-12-21"],
    [12, 2026, "2027-01-20"], // vira o ano
    [5, 2030, "2030-06-21"], // Corpus Christi
  ]) {
    it(`competência ${mes}/${ano} vence em ${esperado}`, () => {
      assert.equal(vencimentoDas(ano, mes), esperado);
    });
  }

  it("competência inválida lança erro claro", () => {
    for (const [ano, mes] of [[2026, 0], [2026, 13], [2026, 1.5], [null, 1], ["26", 1], [2026, undefined]]) {
      assert.throws(() => vencimentoDas(ano, mes), /Competência inválida/, `${ano}/${mes}`);
    }
  });
});

describe("vencimentoDarfIrrf (dia não útil antecipa)", () => {
  for (const [pagamento, esperado] of [
    ["2026-12-05", "2027-01-20"],
    ["2026-05-05", "2026-06-19"],
    ["2026-08-31", "2026-09-18"],
    ["2026-10-01", "2026-11-19"],
    ["2025-03-07", "2025-04-17"], // dia 20 domingo, 19 sábado, 18 Sexta-feira Santa
    ["2023-01-06", "2023-02-17"], // Carnaval
    ["2026-11-30", "2026-12-18"],
    ["2022-12-29", "2023-01-20"],
  ]) {
    it(`pagamento em ${pagamento} vence em ${esperado}`, () => {
      assert.equal(vencimentoDarfIrrf(pagamento), esperado);
    });
  }

  it("data de pagamento inválida lança erro claro", () => {
    for (const data of ["2026-02-30", "2026-12", null]) {
      assert.throws(() => vencimentoDarfIrrf(data), /Data inválida/, String(data));
    }
  });
});
