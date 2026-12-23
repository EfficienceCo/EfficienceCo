import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { gerarXmlS2298, gerarXmlEvento, ErroXmlESocial } from "../src/utils/esocial-xml.util.js";

// #798 — S-2298. Esperados tirados do evtReintegr.xsd e do leiaute S-1.3
// NT 08/2026, ver docs/validacao-s2298-xsd.md.

const base = (extra = {}) => ({
  empregador: { tpInsc: 1, nrInsc: "12.345.678/0001-95" },
  cpf: "123.456.789-09",
  matricula: "EMP0001",
  tpReint: 1,
  numeroProcesso: "0000001-23.2026.5.17.0001",
  dataDesligamento: "2026-10-05",
  dataRetorno: "2026-12-01",
  dataEfeito: "2026-10-06",
  dataHoraGeracao: new Date(Date.UTC(2026, 11, 22, 9, 0, 0)),
  ...extra,
});

function lanca(dados, regex) {
  assert.throws(() => gerarXmlS2298(dados), (e) => e instanceof ErroXmlESocial && regex.test(e.message));
}

describe("gerarXmlS2298", () => {
  it("decisão judicial na ordem do XSD", () => {
    const xml = gerarXmlEvento("S-2298", base());
    assert.match(xml, /schema\/evt\/evtReintegr\/v_S_01_03_00/);
    assert.match(xml, /<infoReintegr>\s*<tpReint>1<\/tpReint>\s*<nrProcJud>00000012320265170001<\/nrProcJud>\s*<dtEfetRetorno>2026-12-01<\/dtEfetRetorno>\s*<dtEfeito>2026-10-06<\/dtEfeito>/);
  });

  it("anistia leva a lei e não leva processo", () => {
    const xml = gerarXmlS2298(base({ tpReint: 2, numeroProcesso: "", leiAnistia: "88781994" }));
    assert.match(xml, /<nrLeiAnistia>88781994<\/nrLeiAnistia>/);
    assert.doesNotMatch(xml, /nrProcJud/);
  });

  it("campo obrigatório ausente ou fora da condição", () => {
    lanca(base({ numeroProcesso: "" }), /numeroProcesso/);
    lanca(base({ numeroProcesso: "123" }), /20 dígitos/);
    lanca(base({ tpReint: 2, numeroProcesso: "" }), /leiAnistia/);
    lanca(base({ tpReint: 2, numeroProcesso: "", leiAnistia: "8878/1994" }), /sem pontuação/);
    lanca(base({ tpReint: 9 }), /só vale para tpReint=1/);
    lanca(base({ dataDesligamento: "" }), /dataDesligamento/);
  });

  it("data fora de ordem", () => {
    lanca(base({ dataRetorno: "2026-10-05" }), /dataRetorno/);
    lanca(base({ dataRetorno: "2027-01-22" }), /30 dias/);
    lanca(base({ dataEfeito: "2026-10-05" }), /dataEfeito/);
    lanca(base({ dataEfeito: "2026-12-02" }), /dataEfeito/);
  });

  it("tipo inválido", () => {
    lanca(base({ tpReint: 7 }), /tpReint/);
  });
});
