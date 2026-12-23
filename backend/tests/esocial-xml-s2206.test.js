import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { gerarXmlS2206, gerarXmlEvento, ErroXmlESocial } from "../src/utils/esocial-xml.util.js";

// #798 — S-2206. Esperados tirados do evtAltContratual.xsd e do leiaute S-1.3
// NT 08/2026, ver docs/validacao-s2206-xsd.md.

const clt = () => ({
  tpRegJor: 1, natAtividade: 1, dtBase: 5, cnpjSindCategProf: "98765432000198",
  cargo: { nome: "Analista", cbo: "252210" },
  remuneracao: { valorSalarioFixo: 4200, unidadeSalarioFixo: 5 },
  duracao: { tpContr: 1 },
  localTrabalho: { tpInsc: 1, nrInsc: "12345678000195" },
  horContratual: { tpJornada: 2, tmpParc: 0, qtdHrsSem: 44, horarioNoturno: false, descricaoJornada: "Segunda a sexta, 8h48" },
});
const base = (contrato = clt(), extra = {}) => ({
  empregador: { tpInsc: 1, nrInsc: "12345678000195" }, cpf: "12345678909", matricula: "EMP0001",
  codCateg: 101, tpRegTrab: 1, tpRegPrev: 1, dataAdmissao: "2025-03-01", dataAlteracao: "2026-12-01",
  contrato, dataHoraGeracao: new Date(Date.UTC(2026, 11, 22, 9, 0, 0)), ...extra,
});

const tags = (xml) => [...xml.matchAll(/<([A-Za-z]+)[ >/]/g)].map((m) => m[1]);

function lanca(dados, regex) {
  assert.throws(() => gerarXmlS2206(dados), (e) => e instanceof ErroXmlESocial && regex.test(e.message));
}

describe("gerarXmlS2206", () => {
  it("grupos na ordem do XSD, sem campos exclusivos da admissão", () => {
    const xml = gerarXmlEvento("S-2206", base({ ...clt(), cargo: { nome: "Analista", cbo: "252210", dataIngresso: "2025-03-01" }, acumulavel: false }));
    assert.match(xml, /schema\/evt\/evtAltContratual\/v_S_01_03_00/);
    assert.deepEqual(tags(xml).slice(tags(xml).indexOf("altContratual"), tags(xml).indexOf("remuneracao") + 1), [
      "altContratual", "dtAlteracao", "vinculo", "tpRegPrev", "infoRegimeTrab", "infoCeletista",
      "tpRegJor", "natAtividade", "dtBase", "cnpjSindCategProf", "infoContrato",
      "nmCargo", "CBOCargo", "acumCargo", "codCateg", "remuneracao",
    ]);
    assert.doesNotMatch(xml, /dtIngrCargo|tpAdmissao|dtAdm|FGTS/);
  });

  it("prazo determinado não leva cláusula assecuratória e termina depois da admissão", () => {
    const prazo = (dataTermino) => base({ ...clt(), duracao: { tpContr: 2, dataTermino } });
    assert.match(gerarXmlS2206(prazo("2027-12-01")), /<dtTerm>2027-12-01<\/dtTerm>\s*<\/duracao>/);
    lanca(prazo("2025-02-28"), /dataTermino/);
  });

  it("campo obrigatório ausente", () => {
    lanca(base({ ...clt(), remuneracao: undefined }), /dadosContrato\.contrato.*remuneracao/);
    lanca(base({ ...clt(), cargo: undefined }), /cargo/);
    lanca(base({ ...clt(), cnpjSindCategProf: "" }), /cnpjSindCategProf/);
    lanca(base(clt(), { matricula: "" }), /matricula/);
    lanca(base(clt(), { codCateg: 103 }), /aprendiz/);
  });

  it("data fora de ordem", () => {
    lanca(base(clt(), { dataAlteracao: "2025-02-28" }), /anterior à admissão/);
    lanca(base(clt(), { dataEfeitos: "2025-02-28" }), /anterior à admissão/);
    lanca(base(clt(), { dataAlteracao: "2027-06-21" }), /180 dias/);
  });

  it("categoria inválida ou incompatível", () => {
    lanca(base(clt(), { codCateg: 721 }), /não é válido para S-2206/);
    lanca(base(clt(), { codCateg: 301 }), /estatutária/);
    lanca(base(clt(), { tpRegPrev: 2 }), /incompatível/);
    lanca(base({ ...clt(), justificativaProrrogacao: "x" }), /106/);
  });
});
