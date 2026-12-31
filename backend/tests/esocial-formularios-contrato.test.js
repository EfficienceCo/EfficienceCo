import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { gerarXmlS2230, gerarXmlS2298 } from "../src/utils/esocial-xml.util.js";
import { rotularCamposFaltando } from "../../frontend/src/app/dashboard/dp/esocial/eventos/campos-faltando.js";
import * as s2230 from "../../frontend/src/app/dashboard/dp/esocial/eventos/s2230.js";
import * as s2298 from "../../frontend/src/app/dashboard/dp/esocial/eventos/s2298.js";
import {
  completarVazios,
  escolherAdmissao,
  lerVinculo,
} from "../../frontend/src/app/dashboard/dp/esocial/eventos/vinculo.js";
import { dataParaCampo, hojeIso } from "../../frontend/src/lib/esocial-tabelas.js";

// #818: o que a tela aceita tem que gerar XML, e o que o gerador recusa a tela tem que
// barrar antes. Usa a validação e o payload reais do formulário com o gerador real.

const VINCULO = {
  tpInsc: "1",
  nrInsc: "12.345.678/0001-95",
  cpf: "529.982.247-25",
  matricula: "MAT-001",
  codCateg: "101",
};
const emDias = (dias) => dataParaCampo(hojeIso(dias));

function contrato(evento, gerar) {
  const montar = (campos) => ({ ...evento.formInicial(), ...VINCULO, ...campos });
  return {
    aceita(campos) {
      const form = montar(campos);
      assert.deepEqual(evento.validarFormulario(form), {});
      return gerar(JSON.parse(JSON.stringify(evento.montarPayload(form)))).replace(/>\s+</g, "><");
    },
    // Barrado na tela, no campo esperado, e também recusado pelo gerador.
    recusa(campos, campo) {
      const form = montar(campos);
      assert.ok(
        evento.validarFormulario(form)[evento.ROTULOS[campo]],
        `a tela deveria apontar ${campo}: ${JSON.stringify(evento.validarFormulario(form))}`,
      );
      assert.throws(() => gerar(JSON.parse(JSON.stringify(evento.montarPayload(form)))));
    },
  };
}

describe("S-2230 — formulário × gerador", () => {
  const { aceita, recusa } = contrato(s2230, gerarXmlS2230);
  const inicio = (campos) => ({ dataInicio: "05/01/2026", ...campos });

  it("início por doença, com os campos do motivo", () => {
    const xml = aceita(inicio({ motivo: "03", mesmoMotivo: "N", tipoAcidenteTransito: "2" }));
    assert.match(xml, /<dtIniAfast>2026-01-05<\/dtIniAfast><codMotAfast>03<\/codMotAfast>/);
    assert.match(xml, /<infoMesmoMtv>N<\/infoMesmoMtv><tpAcidTransito>2<\/tpAcidTransito>/);
    assert.doesNotMatch(xml, /fimAfastamento/);
  });

  it("só término não leva os dados do início que ficaram no formulário", () => {
    const xml = aceita(inicio({ motivo: "01", mesmoMotivo: "S", tipoInformacao: "termino", dataFim: "20/01/2026" }));
    assert.match(xml, /<dtTermAfast>2026-01-20<\/dtTermAfast>/);
    assert.doesNotMatch(xml, /iniAfastamento/);
  });

  it("trocar o motivo não leva os campos do motivo anterior", () => {
    const xml = aceita(
      inicio({ motivo: "16", mesmoMotivo: "S", cnpjSindicato: "11.222.333/0001-81", onusSindicato: "1", aquisitivoInicio: "01/01/2025" }),
    );
    assert.doesNotMatch(xml, /infoMesmoMtv|infoMandSind|perAquis/);
  });

  it("férias: período aquisitivo obrigatório para celetista, opcional para estatutário", () => {
    const periodo = { aquisitivoInicio: "01/01/2025", aquisitivoFim: "31/12/2025" };
    assert.match(
      aceita(inicio({ motivo: "15", tipoInformacao: "ambos", dataFim: "03/02/2026", ...periodo })),
      /<perAquis><dtInicio>2025-01-01<\/dtInicio><dtFim>2025-12-31<\/dtFim><\/perAquis>/,
    );
    recusa(inicio({ motivo: "15" }), "aquisitivoInicio");
    recusa(inicio({ motivo: "15", ...periodo, aquisitivoFim: "01/01/2025" }), "aquisitivoFim");
    aceita(inicio({ motivo: "15", codCateg: "301" }));
  });

  it("mandato sindical e mandato eletivo", () => {
    const sindicato = { motivo: "24", cnpjSindicato: "11.222.333/0001-81", onusSindicato: "3" };
    assert.match(aceita(inicio(sindicato)), /<infOnusRemun>3<\/infOnusRemun>/);
    recusa(inicio({ ...sindicato, cnpjSindicato: "12.345.678/0001-95" }), "cnpjSindicato");
    recusa(inicio({ ...sindicato, onusSindicato: "" }), "onusSindicato");

    const mandato = { motivo: "22", cnpjMandato: "11.222.333/0001-81" };
    aceita(inicio({ motivo: "22" }));
    aceita(inicio({ ...mandato, remuneradoPeloCargo: "S" })); // 101: o campo não aparece nem vai
    aceita(inicio({ ...mandato, codCateg: "301", remuneradoPeloCargo: "N" }));
    recusa(inicio({ ...mandato, codCateg: "301" }), "remuneradoPeloCargo");
  });

  it("datas, vigência, categoria e observação", () => {
    recusa(inicio({ motivo: "16", tipoInformacao: "ambos", dataFim: "04/01/2026" }), "dataFim");
    recusa({ motivo: "03", dataInicio: emDias(3) }, "dataInicio");
    recusa(inicio({ motivo: "46" }), "dataInicio"); // só a partir de 2027
    recusa(inicio({ motivo: "05" }), "motivo"); // só categorias 3XX
    recusa(inicio({ motivo: "21" }), "observacao");
    recusa(inicio({ motivo: "21", observacao: "x".repeat(256) }), "observacao");
    aceita(inicio({ motivo: "21", observacao: "  Licença sem remuneração a pedido" }));
    aceita({ motivo: "18", dataInicio: emDias(119) });
    aceita({ motivo: "15", dataInicio: emDias(59), aquisitivoInicio: "01/01/2025" });
    recusa({ motivo: "18", dataInicio: emDias(123) }, "dataInicio");
  });

  it("todo motivo oferecido para uma categoria é aceito pelo gerador", () => {
    for (const codCateg of ["101", "106", "301", "303", "314"]) {
      for (const { value: motivo, inicio: desde } of s2230.motivosDaCategoria(codCateg, "")) {
        if (desde > hojeIso()) continue;
        aceita(
          inicio({
            codCateg, motivo, observacao: "Texto", aquisitivoInicio: "01/01/2025",
            cnpjSindicato: "11.222.333/0001-81", onusSindicato: "1",
          }),
        );
      }
    }
  });
});

describe("S-2298 — formulário × gerador", () => {
  const { aceita, recusa } = contrato(s2298, gerarXmlS2298);
  const datas = { dataDesligamento: "10/01/2026", dataRetorno: "02/03/2026", dataEfeito: "11/01/2026" };

  it("reintegração judicial, por anistia e outras", () => {
    const processo = "0001234-56.2025.5.02.0001";
    assert.match(
      aceita({ ...datas, tpReint: "1", numeroProcesso: processo }),
      /<nrProcJud>00012345620255020001<\/nrProcJud><dtEfetRetorno>2026-03-02<\/dtEfetRetorno><dtEfeito>2026-01-11</,
    );
    assert.match(aceita({ ...datas, tpReint: "2", leiAnistia: "88781994" }), /<nrLeiAnistia>88781994</);
    assert.doesNotMatch(
      aceita({ ...datas, tpReint: "9", numeroProcesso: processo, leiAnistia: "88781994" }),
      /nrProcJud|nrLeiAnistia/,
    );
  });

  it("recusa dados incompletos e datas fora de ordem", () => {
    recusa({ ...datas, tpReint: "" }, "tpReint");
    recusa({ ...datas, tpReint: "1", numeroProcesso: "123" }, "numeroProcesso");
    recusa({ ...datas, tpReint: "2", leiAnistia: "8.878/1994" }, "leiAnistia");
    recusa({ ...datas, tpReint: "9", dataRetorno: "10/01/2026" }, "dataRetorno");
    recusa({ ...datas, tpReint: "9", dataRetorno: emDias(33) }, "dataRetorno");
    recusa({ ...datas, tpReint: "9", dataEfeito: "10/01/2026" }, "dataEfeito");
    recusa({ ...datas, tpReint: "9", dataEfeito: "03/03/2026" }, "dataEfeito");
  });
});

describe("vínculo nos dois eventos", () => {
  for (const [nome, evento, gerar, extras] of [
    ["S-2230", s2230, gerarXmlS2230, { motivo: "16", dataInicio: "05/01/2026" }],
    ["S-2298", s2298, gerarXmlS2298, {
      tpReint: "9", dataDesligamento: "10/01/2026", dataRetorno: "02/03/2026", dataEfeito: "11/01/2026",
    }],
  ]) {
    it(`${nome}: aceita CPF como empregador e recusa inscrição, CPF e matrícula inválidos`, () => {
      const { aceita, recusa } = contrato(evento, gerar);
      aceita({ ...extras, tpInsc: "2", nrInsc: "529.982.247-25" });
      recusa({ ...extras, nrInsc: "123" }, "nrInsc");
      recusa({ ...extras, nrInsc: "" }, "nrInsc");
      recusa({ ...extras, tpInsc: "3" }, "tpInsc");
      recusa({ ...extras, cpf: "111.111.111-11" }, "cpf");
      recusa({ ...extras, matricula: " " }, "matricula");
    });
  }
});

describe("campos do 422 → rótulos da tela", () => {
  const rotulos = (gerar, dados, evento) => {
    try {
      gerar(dados);
    } catch (e) {
      return rotularCamposFaltando({ erro: e.message, camposFaltando: e.camposFaltando }, evento);
    }
    return assert.fail("o gerador deveria recusar");
  };
  const vinculo = { empregador: { tpInsc: 1, nrInsc: "12345678000195" }, cpf: "52998224725", matricula: "1" };

  it("traduz o campo de cada grupo, sem confundir os que têm o mesmo nome", () => {
    assert.deepEqual(rotulos(gerarXmlS2230, { ...vinculo, cpf: "", afastamento: {} }, s2230), ["CPF do funcionário"]);
    assert.deepEqual(rotulos(gerarXmlS2230, { ...vinculo, afastamento: { motivo: "03" } }, s2230), [
      "Primeiro dia de afastamento",
    ]);
    const semPeriodo = { motivo: "15", dataInicio: "2026-01-05", periodoAquisitivo: { dataFim: "2025-12-31" } };
    assert.deepEqual(rotulos(gerarXmlS2230, { ...vinculo, afastamento: semPeriodo }, s2230), [
      "Início do período aquisitivo",
    ]);
    assert.deepEqual(rotulos(gerarXmlS2298, vinculo, s2298), [
      "Tipo de reintegração", "Data do desligamento", "Data do retorno ao trabalho", "Início dos efeitos financeiros",
    ]);
  });

  it("mostra o nome original quando não conhece o campo", () => {
    assert.deepEqual(rotularCamposFaltando({ erro: "x", camposFaltando: ["novo"] }, s2230), ["novo"]);
    assert.deepEqual(rotularCamposFaltando(undefined, s2230), []);
  });
});

describe("preenchimento pela admissão", () => {
  const evento = (id, status, criado_em, tipo_evento = "S-2200") => ({ id, status, criado_em, tipo_evento });

  it("usa o S-2200 aprovado mais recente e ignora rascunho, rejeitado e outros eventos", () => {
    const eventos = [
      evento("antigo", "transmitido", "2025-01-01"),
      evento("certo", "aprovado", "2026-01-01"),
      evento("rascunho", "rascunho", "2026-02-01"),
      evento("rejeitado", "rejeitado", "2026-03-01"),
      evento("ferias", "aprovado", "2026-04-01", "S-2230"),
    ];
    assert.equal(escolherAdmissao(eventos).id, "certo");
    assert.equal(escolherAdmissao([]), null);
  });

  it("completa só o que está vazio", () => {
    const admissao = {
      dados_formulario: {
        funcionario: { cpf: "52998224725" },
        dadosAdmissao: { empregador: { tpInsc: "2", nrInsc: "52998224725" }, matricula: "MAT-1", codCateg: 101 },
      },
    };
    const vinculo = lerVinculo({ cpf: "11144477735" }, admissao);
    const form = completarVazios({ ...s2230.formInicial(), matricula: "DIGITADA" }, vinculo);
    assert.equal(form.tpInsc, "2");
    assert.equal(form.nrInsc, "52998224725");
    assert.equal(form.cpf, "11144477735");
    assert.equal(form.codCateg, "101");
    assert.equal(form.matricula, "DIGITADA");
    assert.deepEqual(completarVazios(s2230.formInicial(), lerVinculo(null, null)), s2230.formInicial());
  });
});
