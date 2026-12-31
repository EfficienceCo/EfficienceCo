import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { TABELA_18, TP_JORNADA as TP_JORNADA_BACK } from "../src/utils/esocial-xml.util.js";
import {
  CATEGORIAS_REMUNERACAO,
  CATEGORIAS_S2200,
  IND_APRENDIZ,
  MES_DATA_BASE,
  MOTIVOS_AFASTAMENTO,
  MOTIVOS_DESLIGAMENTO,
  TP_DEPENDENTE,
  TP_JORNADA as TP_JORNADA_FRONT,
  TP_PLANO_RP,
  TP_REG_PREV,
  jornadasNaData,
  motivoServe,
} from "../../frontend/src/lib/esocial-tabelas.js";
import { PAISES } from "../../frontend/src/lib/esocial-paises.js";

// Bug #436 (reconciliação de tabelas de domínio): o formulário do wizard
// (frontend) e o gerador de XML (backend/src/utils/esocial-xml.util.js) mantêm
// listas de domínio próprias. Se o front oferecer um código que o back
// rejeita, o usuário só descobre no submit (ErroXmlESocial); se o back aceitar
// um código que o front nunca mostra, esse tipo de jornada fica inacessível
// no produto. Este teste garante que as duas fontes ficam sincronizadas.
describe("TP_JORNADA — sincronia front/back", () => {
  it("todo código oferecido pelo front é aceito pelo gerador de XML do back", () => {
    for (const opcao of TP_JORNADA_FRONT) {
      const codigo = Number(opcao.value);
      assert.ok(
        TP_JORNADA_BACK.has(codigo),
        `front oferece tpJornada=${opcao.value}, mas o back não aceita`,
      );
    }
  });

  it("todo código aceito pelo back está disponível como opção no front", () => {
    const codigosFront = new Set(TP_JORNADA_FRONT.map((o) => Number(o.value)));
    for (const codigo of TP_JORNADA_BACK.keys()) {
      assert.ok(
        codigosFront.has(codigo),
        `back aceita tpJornada=${codigo}, mas o front não oferece essa opção`,
      );
    }
  });

  it("as datas de vigência são as mesmas do gerador", () => {
    for (const { value, desde, ate } of TP_JORNADA_FRONT) {
      const [desdeBack, ateBack] = TP_JORNADA_BACK.get(Number(value));
      assert.equal(desde ?? null, desdeBack ?? null, `início da jornada ${value}`);
      assert.equal(ate ?? null, ateBack ?? null, `fim da jornada ${value}`);
    }
  });

  it("a partir de 16/12/2026 só valem 2, 7, 9 e 13 a 19", () => {
    const em = (data) => jornadasNaData(data).map((j) => j.value).join(" ");
    assert.equal(em("2026-11-30"), "2 3 4 5 6 7 9");
    assert.equal(em("2026-12-15"), "2 3 4 5 6 7 9 13 14 15 16 17 18 19");
    assert.equal(em("2026-12-16"), "2 7 9 13 14 15 16 17 18 19");
  });
});

// Esperado tirado da Tabela 18 oficial (leiaute S-1.3 NT 08/2026). Fora: os
// encerrados (08, 14, 23, 26, 28, 30, 33, 37) e os de categorias que o S-2200
// não admite (34, 38, 40).
describe("MOTIVOS_AFASTAMENTO — Tabela 18", () => {
  const rotulo = (codigo) => MOTIVOS_AFASTAMENTO.find((o) => o.value === codigo).label;

  it("oferece exatamente os motivos vigentes", () => {
    assert.deepEqual(
      MOTIVOS_AFASTAMENTO.map((o) => o.value),
      ("01 03 05 06 07 10 11 12 13 15 16 17 18 19 20 21 22 24 25 27 29 31 35 36 39 41 42 43 44 45 " +
        "46 47 48 49 50 51 52 53").split(" "),
    );
  });

  it("o rótulo corresponde ao código", () => {
    assert.match(rotulo("15"), /Férias/);
    assert.match(rotulo("17"), /^17 — Licença-maternidade$/);
    assert.match(rotulo("18"), /Empresa Cidadã/);
    assert.match(rotulo("21"), /não remunerada/);
  });

  it("categorias e início de vigência são os mesmos do gerador", () => {
    for (const { value, categorias, inicio } of MOTIVOS_AFASTAMENTO) {
      const [inicioBack, fimBack, categoriasBack] = TABELA_18[value];
      assert.equal(categorias, categoriasBack, `categorias do motivo ${value}`);
      assert.equal(inicio ?? "2014-01-01", inicioBack, `início do motivo ${value}`);
      assert.ok(!fimBack, `motivo ${value} já foi encerrado`);
    }
  });
});

// Esperado tirado das tabelas oficiais (leiaute S-1.3 NT 08/2026), só com códigos vigentes.
describe("demais tabelas — códigos e rótulos oficiais", () => {
  const codigos = (tabela) => tabela.map((o) => o.value).join(" ");
  const rotulo = (tabela, codigo) => tabela.find((o) => o.value === codigo).label;

  it("motivos de desligamento (Tabela 19)", () => {
    assert.equal(
      codigos(MOTIVOS_DESLIGAMENTO),
      "01 02 03 04 05 06 07 08 09 10 11 12 13 16 17 21 22 23 24 25 26 27 29 30 32 33 34 36 37 38 39 " +
        "40 41 42 43 44 45 46 47 48 49",
    );
    assert.match(rotulo(MOTIVOS_DESLIGAMENTO, "02"), /sem justa causa, por iniciativa do empregador/);
    assert.match(rotulo(MOTIVOS_DESLIGAMENTO, "07"), /iniciativa do empregado/);
    assert.match(rotulo(MOTIVOS_DESLIGAMENTO, "10"), /Falecimento do empregado/);
    assert.match(rotulo(MOTIVOS_DESLIGAMENTO, "17"), /indireta/);
    assert.match(rotulo(MOTIVOS_DESLIGAMENTO, "33"), /Acordo entre as partes/);
  });

  it("motivos de desligamento de cada categoria (Tabela 19)", () => {
    const motivos = (codCateg) => codigos(MOTIVOS_DESLIGAMENTO.filter((m) => motivoServe(m, codCateg)));
    const TODOS = "01 02 03 04 05 06 07 08 09 10";
    assert.equal(motivos("101"), `${TODOS} 11 12 13 16 17 26 27 30 33 36 38 43 44 47 48`);
    assert.equal(motivos("103"), `${TODOS} 11 12 13 16 17 26 27 30 33 36 41 42 43 44 47 48`);
    assert.equal(motivos("104"), `${TODOS} 17 27 33 34 36 44 49`);
    assert.equal(motivos("301"), `${TODOS} 11 12 13 16 17 23 24 25 26 27 29 30 33 36 37 38 39 40 43 44 47 48`);
    assert.equal(motivos("314"), `${TODOS} 11 12 13 16 17 21 22 23 24 25 26 27 29 30 32 33 36 37 38 40 43 44 45 46 47 48`);
  });

  it("categorias da remuneração (Tabela 01): todas as vigentes", () => {
    assert.equal(
      CATEGORIAS_REMUNERACAO.map((o) => o.value).sort().join(" "),
      "101 102 103 104 105 106 107 108 111 201 202 301 302 303 304 305 306 307 309 310 311 312 313 314 " +
        "401 410 501 701 711 712 721 722 723 731 734 738 741 751 761 771 781 901 902 903 904 906",
    );
    assert.match(rotulo(CATEGORIAS_REMUNERACAO, "723"), /Empresário, sócio/);
    assert.match(rotulo(CATEGORIAS_REMUNERACAO, "901"), /Estagiário/);
  });

  it("categorias (Tabela 01)", () => {
    assert.equal(
      codigos(CATEGORIAS_S2200),
      "101 102 103 104 105 106 107 108 111 301 302 303 306 307 309 310 312 314",
    );
    assert.match(rotulo(CATEGORIAS_S2200, "104"), /doméstico/);
    assert.match(rotulo(CATEGORIAS_S2200, "111"), /intermitente/);
    assert.match(rotulo(CATEGORIAS_S2200, "307"), /Militar dos Estados/);
  });

  it("dependentes, aprendiz, plano, regime previdenciário e data-base", () => {
    assert.equal(codigos(TP_DEPENDENTE), "01 02 03 06 09 10 11 12 99");
    assert.equal(codigos(IND_APRENDIZ), "1 2");
    assert.equal(codigos(TP_PLANO_RP), "0 1 2 3");
    assert.equal(codigos(TP_REG_PREV), "1 2 3 4");
    assert.equal(codigos(MES_DATA_BASE), "1 2 3 4 5 6 7 8 9 10 11 12");
  });

  it("países (Tabela 06)", () => {
    assert.match(PAISES[0].label, /^105 — Brasil$/);
    for (const [codigo, nome] of [
      ["063", /Argentina/], ["158", /Chile/], ["249", /Estados Unidos/], ["341", /Haiti/],
      ["586", /Paraguai/], ["607", /Portugal/], ["845", /Uruguai/], ["850", /Venezuela/],
    ]) assert.match(rotulo(PAISES, codigo), nome);
    assert.ok(!PAISES.some((p) => p.value === "008")); // extinto em 1996
    assert.equal(new Set(PAISES.map((p) => p.value)).size, PAISES.length);
  });

  it("jornada (tpJornada)", () => {
    assert.match(rotulo(TP_JORNADA_FRONT, "2"), /12 x 36/);
    assert.match(rotulo(TP_JORNADA_FRONT, "4"), /folga fixa no domingo/);
    assert.match(rotulo(TP_JORNADA_FRONT, "7"), /Turno ininterrupto/);
  });
});
