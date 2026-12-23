import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { TP_JORNADA as TP_JORNADA_BACK } from "../src/utils/esocial-xml.util.js";
import { TP_JORNADA as TP_JORNADA_FRONT, MOTIVOS_AFASTAMENTO } from "../../frontend/src/lib/esocial-tabelas.js";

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
    for (const codigo of TP_JORNADA_BACK) {
      assert.ok(
        codigosFront.has(codigo),
        `back aceita tpJornada=${codigo}, mas o front não oferece essa opção`,
      );
    }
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
});
