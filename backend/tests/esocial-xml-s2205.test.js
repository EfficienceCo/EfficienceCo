import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { gerarXmlS2205, gerarXmlEvento, ErroXmlESocial } from "../src/utils/esocial-xml.util.js";

// #798 — S-2205. Esperados tirados do evtAltCadastral.xsd e do leiaute S-1.3
// NT 08/2026, ver docs/validacao-s2205-xsd.md.

const funcionario = (extra = {}) => ({
  nome: "Maria Teste",
  sexo: "F",
  racaCor: 3,
  grauInstr: "07",
  endereco: { logradouro: "Rua A", numero: "10", cep: "29000-000", codMunicipio: 3205309, uf: "ES" },
  ...extra,
});

const base = (f = funcionario(), extra = {}) => ({
  empregador: { tpInsc: 1, nrInsc: "12.345.678/0001-95" },
  cpf: "123.456.789-09",
  tpRegPrev: 1,
  tpRegTrab: 1,
  dataAlteracao: "2026-12-01",
  funcionario: f,
  dataHoraGeracao: new Date(Date.UTC(2026, 11, 22, 9, 0, 0)),
  ...extra,
});

const tags = (xml) => [...xml.matchAll(/<([A-Za-z]+)[ >/]/g)].map((m) => m[1]);
const deficiencia = { fisica: "N", visual: "S", auditiva: "N", mental: "N", intelectual: "N", reabilitado: "N" };

function lanca(dados, regex) {
  assert.throws(() => gerarXmlS2205(dados), (e) => e instanceof ErroXmlESocial && regex.test(e.message));
}

describe("gerarXmlS2205", () => {
  it("grupos na ordem do XSD", () => {
    const xml = gerarXmlEvento("S-2205", base());
    assert.match(xml, /schema\/evt\/evtAltCadastral\/v_S_01_03_00/);
    assert.deepEqual(tags(xml).slice(tags(xml).indexOf("ideTrabalhador")), [
      "ideTrabalhador", "cpfTrab", "alteracao", "dtAlteracao", "dadosTrabalhador",
      "nmTrab", "sexo", "racaCor", "grauInstr", "paisNac",
      "endereco", "brasil", "dscLograd", "nrLograd", "cep", "codMunic", "uf",
    ]);
  });

  it("campo obrigatório ausente", () => {
    lanca(base(funcionario({ nome: "" })), /funcionario\.nome/);
    lanca(base(funcionario({ endereco: undefined })), /endereco/);
    lanca(base(funcionario(), { dataAlteracao: "" }), /dataAlteracao/);
    lanca(base(funcionario({ paisNacionalidade: "249", imigrante: { tempoResidencia: 1 } })), /condicaoIngresso/);
    lanca(base(funcionario({ deficiencia }), { dataAlteracao: "2026-10-25" }), /cota/);
    lanca(base(funcionario(), { tpRegPrev: 2, funcionario: funcionario({
      dependentes: [{ nome: "Filho", dataNascimento: "2020-01-01", depIRRF: "S", depSF: "S", incTrab: "N" }],
    }) }), /sexo/);
  });

  it("data fora de ordem", () => {
    assert.ok(gerarXmlS2205(base(funcionario(), { dataAlteracao: "2027-06-20" }))); // 180 dias
    lanca(base(funcionario(), { dataAlteracao: "2027-06-21" }), /180 dias/);
    lanca(base(funcionario({
      dependentes: [{ nome: "Filho", dataNascimento: "2026-12-23", depIRRF: "S", depSF: "S", incTrab: "N" }],
    })), /futura/);
  });

  it("domínio inválido ou grupo fora da condição", () => {
    lanca(base(funcionario({ racaCor: 6 })), /racaCor/);
    lanca(base(funcionario({ sexo: "X" })), /sexo/);
    lanca(base(funcionario({ grauInstr: "13" })), /grauInstr/);
    lanca(base(funcionario({ imigrante: { condicaoIngresso: 1 } })), /estrangeira/);
    lanca(base(funcionario({ deficiencia: { ...deficiencia, cota: "S" } })), /cota/);
  });
});
