import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { gerarXmlS2230, gerarXmlEvento, ErroXmlESocial } from "../src/utils/esocial-xml.util.js";

// #798 — S-2230. Esperados tirados do evtAfastTemp.xsd e da Tabela 18
// (leiaute S-1.3 NT 08/2026), ver docs/validacao-s2230-xsd.md.

const base = (afastamento, extra = {}) => ({
  empregador: { tpInsc: 1, nrInsc: "12.345.678/0001-95" },
  cpf: "123.456.789-09",
  matricula: "EMP0001",
  codCateg: 101,
  tpRegTrab: 1,
  afastamento,
  dataHoraGeracao: new Date(Date.UTC(2026, 11, 22, 9, 0, 0)),
  ...extra,
});

const tags = (xml) => [...xml.matchAll(/<([A-Za-z]+)[ >/]/g)].map((m) => m[1]);

function lanca(dados, regex) {
  assert.throws(() => gerarXmlS2230(dados), (e) => e instanceof ErroXmlESocial && regex.test(e.message));
}

describe("gerarXmlS2230", () => {
  it("início e término na ordem do XSD, sem codCateg quando há matrícula", () => {
    const xml = gerarXmlEvento("S-2230", base({
      dataInicio: "2026-12-01", motivo: "03", mesmoMotivo: false, dataFim: "2026-12-20",
    }));
    assert.match(xml, /schema\/evt\/evtAfastTemp\/v_S_01_03_00/);
    assert.deepEqual(tags(xml).slice(tags(xml).indexOf("ideVinculo")), [
      "ideVinculo", "cpfTrab", "matricula", "infoAfastamento",
      "iniAfastamento", "dtIniAfast", "codMotAfast", "infoMesmoMtv",
      "fimAfastamento", "dtTermAfast",
    ]);
  });

  it("retorno sozinho não emite iniAfastamento", () => {
    const xml = gerarXmlS2230(base({ dataFim: "20/12/2026" }));
    assert.match(xml, /<dtTermAfast>2026-12-20<\/dtTermAfast>/);
    assert.doesNotMatch(xml, /iniAfastamento/);
  });

  it("sem matrícula usa codCateg", () => {
    const xml = gerarXmlS2230(base({ dataFim: "2026-12-20" }, { matricula: "", codCateg: 721 }));
    assert.match(xml, /<codCateg>721<\/codCateg>/);
    assert.doesNotMatch(xml, /<matricula>/);
  });

  it("grupos condicionais: férias, mandato sindical", () => {
    const ferias = gerarXmlS2230(base({
      dataInicio: "2027-01-10", motivo: "15", periodoAquisitivo: { dataInicio: "2025-12-01" },
    }));
    assert.match(ferias, /<perAquis>\s*<dtInicio>2025-12-01<\/dtInicio>\s*<\/perAquis>/);
    const sindical = gerarXmlS2230(base({
      dataInicio: "2026-12-01", motivo: "24", mandatoSindical: { cnpj: "98765432000198", onus: 1 },
    }));
    assert.match(sindical, /<cnpjSind>98765432000198<\/cnpjSind>\s*<infOnusRemun>1<\/infOnusRemun>/);
  });

  it("campo obrigatório ausente", () => {
    lanca(base({ dataInicio: "2026-12-01" }), /motivo/);
    lanca(base({ motivo: "03" }), /dataInicio/);
    lanca(base({ observacao: "x", dataFim: "2026-12-01" }), /dataInicio/);
    lanca(base({}), /afastamento/);
    lanca(base({ dataFim: "2026-12-20" }, { matricula: "", codCateg: "" }), /matricula/);
    lanca(base({ dataInicio: "2026-12-01", motivo: "21" }), /observacao/);
    lanca(base({ dataInicio: "2026-12-01", motivo: "15" }), /periodoAquisitivo/);
    lanca(base({ dataInicio: "2026-12-01", motivo: "24" }), /mandatoSindical/);
  });

  it("data fora de ordem ou futura demais", () => {
    lanca(base({ dataInicio: "2026-12-10", motivo: "03", dataFim: "2026-12-09" }), /anterior a dataInicio/);
    lanca(base({ dataInicio: "2026-12-23", motivo: "03" }), /futuro/);
    lanca(base({ dataInicio: "2027-02-21", motivo: "15", periodoAquisitivo: { dataInicio: "2025-12-01" } }), /futuro/);
    lanca(base({ dataInicio: "2026-12-01", motivo: "15", periodoAquisitivo: { dataInicio: "2025-12-01", dataFim: "2025-12-01" } }), /posterior/);
  });

  it("categoria ou motivo inválido", () => {
    lanca(base({ dataFim: "2026-12-20" }, { matricula: "", codCateg: 101 }), /codCateg/);
    lanca(base({ dataFim: "2026-12-20" }, { matricula: "", codCateg: 999 }), /codCateg/);
    lanca(base({ dataInicio: "2026-12-01", motivo: "05" }), /incompatível/);
    lanca(base({ dataInicio: "2026-12-01", motivo: "99" }), /Tabela 18/);
    lanca(base({ dataInicio: "2026-12-01", motivo: "14" }), /não vigente/);
    lanca(base({ dataInicio: "2026-12-01", motivo: "17", tipoAcidenteTransito: 1 }), /01 e 03/);
  });
});
