import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  gerarXmlS1200,
  gerarXmlS2200,
  gerarXmlS2205,
  gerarXmlS2206,
  gerarXmlS2230,
  gerarXmlS2298,
  gerarXmlS2299,
} from "../src/utils/esocial-xml.util.js";
import { rotularCamposFaltando } from "../../frontend/src/app/dashboard/dp/esocial/eventos/campos-faltando.js";
import { rotuloDoBloco } from "../../frontend/src/app/dashboard/dp/esocial/eventos/blocos.js";
import { novoIdentificador } from "../../frontend/src/app/dashboard/dp/esocial/eventos/demonstrativos.js";
import { gravarCaminho } from "../../frontend/src/app/dashboard/dp/esocial/eventos/caminhos.js";
import {
  dadosDasFontes,
  escolherFontes,
  mesclar,
} from "../../frontend/src/app/dashboard/dp/esocial/eventos/preenchimento.js";
import * as s1200 from "../../frontend/src/app/dashboard/dp/esocial/eventos/s1200.js";
import * as s2200 from "../../frontend/src/app/dashboard/dp/esocial/eventos/s2200.js";
import * as s2205 from "../../frontend/src/app/dashboard/dp/esocial/eventos/s2205.js";
import * as s2206 from "../../frontend/src/app/dashboard/dp/esocial/eventos/s2206.js";
import * as s2230 from "../../frontend/src/app/dashboard/dp/esocial/eventos/s2230.js";
import * as s2298 from "../../frontend/src/app/dashboard/dp/esocial/eventos/s2298.js";
import * as s2299 from "../../frontend/src/app/dashboard/dp/esocial/eventos/s2299.js";
import {
  CATEGORIAS_REMUNERACAO,
  CATEGORIAS_S2200,
  CONDICAO_INGRESSO,
  dataParaCampo,
  hojeIso,
} from "../../frontend/src/lib/esocial-tabelas.js";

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

/** `campos` usa caminhos: { "contrato.duracao.tpContr": "2" }. */
const preencherCampos = (form, campos) =>
  Object.entries(campos).reduce((atual, [caminho, valor]) => gravarCaminho(atual, caminho, valor), form);

const comoJson = (payload) => JSON.parse(JSON.stringify(payload));

function contrato(evento, gerar, base = VINCULO) {
  const montar = (campos) => preencherCampos(evento.formInicial(), { ...base, ...campos });
  const rotulo = evento.rotulo ?? ((campo) => evento.ROTULOS[campo]);
  const barra = (campos, campo) => {
    const form = montar(campos);
    const erros = evento.validarFormulario(form);
    assert.ok(erros[rotulo(campo)], `a tela deveria apontar ${campo}: ${JSON.stringify(erros)}`);
    return form;
  };
  return {
    aceita(campos = {}) {
      const form = montar(campos);
      assert.deepEqual(evento.validarFormulario(form), {});
      return gerar(comoJson(evento.montarPayload(form))).replace(/>\s+</g, "><");
    },
    // Barrado na tela, no campo esperado, e também recusado pelo gerador.
    recusa(campos, campo) {
      const form = barra(campos, campo);
      assert.throws(() => gerar(comoJson(evento.montarPayload(form))));
    },
    // Regra do leiaute que o gerador não confere: sem a tela, o erro só viria do governo.
    barra,
  };
}

const ENDERECO = {
  logradouro: "Rua A", numero: "10", cep: "29000000", codMunicipio: "3205309", uf: "ES",
};
const comEndereco = (base) =>
  Object.fromEntries(Object.entries(ENDERECO).map(([campo, valor]) => [`${base}.${campo}`, valor]));
const FILHO = {
  tipo: "03", nome: "JOSE DE TESTE", dataNascimento: "10/10/2015", cpf: "111.444.777-35", sexo: "",
  depIRRF: "S", depSF: "N", incTrab: "N", descricao: "",
};
const DATA_ANTIGA = "02/03/2026"; // antes das jornadas novas e do fim da cota
const DATA_ATUAL = emDias(0);

const ADMISSAO = {
  "funcionario.cpf": "529.982.247-25",
  "funcionario.nome": "MARIA DE TESTE",
  "funcionario.sexo": "F",
  "funcionario.racaCor": "3",
  "funcionario.grauInstr": "07",
  "funcionario.dataNascimento": "15/03/1992",
  ...comEndereco("funcionario.endereco"),
  "dadosAdmissao.empregador.nrInsc": "12345678000195",
  "dadosAdmissao.matricula": "MAT-001",
  "dadosAdmissao.codCateg": "101",
  "dadosAdmissao.dataAdmissao": "02/02/2026",
  "dadosAdmissao.indAdmissao": "1",
  "dadosAdmissao.tpRegJor": "1",
  "dadosAdmissao.natAtividade": "1",
  "dadosAdmissao.cnpjSindCategProf": "12345678000195",
  "dadosAdmissao.cargo.nome": "Analista",
  "dadosAdmissao.cargo.cbo": "252105",
  "dadosAdmissao.remuneracao.valorSalarioFixo": "3500,00",
  "dadosAdmissao.localTrabalho.nrInsc": "12345678000195",
  "dadosAdmissao.horContratual.qtdHrsSem": "44",
  "dadosAdmissao.horContratual.tpJornada": "9",
  "dadosAdmissao.horContratual.descricaoJornada": "Segunda a sexta",
};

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

describe("S-2205 — formulário × gerador", () => {
  const { matricula: _m, codCateg: _c, ...pessoa } = VINCULO;
  const { aceita, recusa, barra } = contrato(s2205, gerarXmlS2205, {
    ...pessoa,
    dataAlteracao: DATA_ATUAL,
    "funcionario.nome": "MARIA DE TESTE",
    "funcionario.sexo": "F",
    "funcionario.racaCor": "3",
    "funcionario.grauInstr": "07",
    ...comEndereco("funcionario.endereco"),
  });
  const dependentes = (...lista) => ({ "funcionario.dependentes": lista });

  it("cadastro mínimo, sem os grupos que não foram incluídos", () => {
    const xml = aceita({ "funcionario.contato.telefone": "2733334444", "funcionario.deficiencia.fisica": "S" });
    assert.match(xml, /<nmTrab>MARIA DE TESTE<\/nmTrab><sexo>F<\/sexo><racaCor>3<\/racaCor><grauInstr>07</);
    assert.doesNotMatch(xml, /trabImig|infoDeficiencia|dependente|contato/);
  });

  it("dependentes: sexo só no regime próprio, descrição só no tipo 99, CPF sem repetição", () => {
    assert.match(aceita(dependentes(FILHO)), /<cpfDep>11144477735<\/cpfDep><depIRRF>S</);
    assert.doesNotMatch(aceita(dependentes({ ...FILHO, sexo: "M", descricao: "sobra" })), /sexoDep|descrDep/);
    recusa({ tpRegPrev: "2", ...dependentes(FILHO) }, "dependentes.0.sexo");
    assert.match(aceita({ tpRegPrev: "2", ...dependentes({ ...FILHO, sexo: "M" }) }), /<sexoDep>M</);
    recusa(dependentes({ ...FILHO, dataNascimento: emDias(3) }), "dependentes.0.dataNascimento");
    barra(dependentes({ ...FILHO, cpf: "" }), "dependentes.0.cpf");
    barra(dependentes(FILHO, FILHO), "dependentes.1.cpf");
    barra(dependentes({ ...FILHO, tipo: "99" }), "dependentes.0.descricao");
  });

  it("estrangeiro: grupo só para nacionalidade diferente de brasileira", () => {
    const estrangeiro = { "funcionario.paisNacionalidade": "607", "funcionario.imigrante.condicaoIngresso": "6" };
    assert.match(aceita(estrangeiro), /<paisNac>607<\/paisNac>.*<trabImig><condIng>6<\/condIng><\/trabImig>/);
    barra({ "funcionario.paisNacionalidade": "607" }, "imigrante.condicaoIngresso");
    assert.doesNotMatch(aceita({ "funcionario.imigrante.condicaoIngresso": "6" }), /trabImig/);
    barra({ ...estrangeiro, "funcionario.imigrante.condicaoIngresso": "2", "funcionario.imigrante.tempoResidencia": "1" }, "imigrante.tempoResidencia");
    for (const { value } of CONDICAO_INGRESSO) aceita({ ...estrangeiro, "funcionario.imigrante.condicaoIngresso": value });
  });

  it("deficiência: cota só para CLT em alteração anterior a 26/10/2026", () => {
    const deficiencia = { incluiDeficiencia: true, "funcionario.deficiencia.visual": "S" };
    assert.match(aceita(deficiencia), /<defVisual>S<\/defVisual>.*<reabReadap>N<\/reabReadap><\/infoDeficiencia>/);
    assert.doesNotMatch(aceita({ ...deficiencia, "funcionario.deficiencia.cota": "S" }), /infoCota/);
    const antiga = { ...deficiencia, dataAlteracao: DATA_ANTIGA };
    recusa(antiga, "deficiencia.cota");
    assert.match(aceita({ ...antiga, "funcionario.deficiencia.cota": "S" }), /<infoCota>S</);
    assert.doesNotMatch(aceita({ ...antiga, tpRegTrab: "2" }), /infoCota/);
    recusa({ ...antiga, "funcionario.deficiencia.visual": "N", "funcionario.deficiencia.cota": "S" }, "deficiencia.cota");
    recusa({ ...deficiencia, "funcionario.deficiencia.fisica": "" }, "deficiencia.fisica");
    recusa({ ...deficiencia, "funcionario.deficiencia.observacao": "x".repeat(256) }, "deficiencia.observacao");
  });

  it("contato, endereço e militar das Forças Armadas", () => {
    const contato = { incluiContato: true, "funcionario.contato.telefone": "(27) 3333-4444" };
    assert.match(aceita(contato), /<fonePrinc>2733334444</);
    barra({ ...contato, "funcionario.contato.telefone": "33334444" }, "contato.telefone");
    recusa({ "funcionario.endereco.cep": "" }, "endereco.cep");
    const semEndereco = Object.fromEntries(Object.keys(comEndereco("funcionario.endereco")).map((c) => [c, ""]));
    recusa(semEndereco, "endereco.logradouro");
    const militar = aceita({ ...contato, ...semEndereco, tpRegPrev: "4", tpRegTrab: "2", incluiDeficiencia: true });
    assert.doesNotMatch(militar, /endereco|contato|infoDeficiencia/);
  });

  it("nome, raça/cor e data", () => {
    recusa({ "funcionario.nome": "x".repeat(71) }, "nome");
    recusa({ "funcionario.nome": "x" }, "nome");
    recusa({ "funcionario.racaCor": "6" }, "racaCor");
    recusa({ dataAlteracao: "" }, "dataAlteracao");
    recusa({ dataAlteracao: emDias(183) }, "dataAlteracao");
    aceita({ dataAlteracao: emDias(179) });
  });
});

const CONTRATO_CLT = {
  ...VINCULO,
  dataAdmissao: "02/02/2025",
  dataAlteracao: DATA_ANTIGA,
  "contrato.cargo.nome": "Analista",
  "contrato.cargo.cbo": "2521-05",
  "contrato.tpRegJor": "1",
  "contrato.natAtividade": "1",
  "contrato.cnpjSindCategProf": "12.345.678/0001-95",
  "contrato.remuneracao.valorSalarioFixo": "4.200,00",
  "contrato.localTrabalho.nrInsc": "12.345.678/0001-95",
  "contrato.horContratual.qtdHrsSem": "37,5",
  "contrato.horContratual.tpJornada": "9",
  "contrato.horContratual.descricaoJornada": "Segunda a sexta",
};

describe("S-2206 — formulário × gerador", () => {
  const { aceita, recusa, barra } = contrato(s2206, gerarXmlS2206, CONTRATO_CLT);
  const horario = (campos) =>
    Object.fromEntries(Object.entries(campos).map(([c, v]) => [`contrato.horContratual.${c}`, v]));

  it("celetista, com os textos opcionais e sem o que não foi incluído", () => {
    const xml = aceita({ dataEfeitos: "01/01/2026", descricaoAlteracao: " Promoção ", "contrato.observacoesContrato": "um\n\ndois" });
    assert.match(xml, /<dtAlteracao>2026-03-02<\/dtAlteracao><dtEf>2026-01-01<\/dtEf><dscAlt>Promoção</);
    assert.match(xml, /<CBOCargo>252105<\/CBOCargo><codCateg>101<\/codCateg><remuneracao><vrSalFx>4200.00</);
    assert.match(xml, /<qtdHrsSem>37.50</);
    assert.match(xml, /<observacao>um<\/observacao>.*<observacao>dois</);
    assert.doesNotMatch(xml, /nmFuncao|aprend|trabTemporario|alvaraJudicial|acumCargo|infoEstatutario/);
  });

  it("jornada pela data da alteração", () => {
    aceita(horario({ tpJornada: "4" }));
    recusa(horario({ tpJornada: "13" }), "horContratual.tpJornada");
    const atual = { dataAlteracao: DATA_ATUAL };
    assert.match(aceita({ ...atual, ...horario({ tpJornada: "13" }) }), /<tpJornada>13</);
    recusa({ ...atual, ...horario({ tpJornada: "4" }) }, "horContratual.tpJornada");
    recusa({ ...atual, ...horario({ tpJornada: "2", tmpParc: "2", qtdHrsSem: "20" }) }, "horContratual.tmpParc");
    recusa({ ...atual, ...horario({ tmpParc: "3" }) }, "horContratual.qtdHrsSem");
    recusa(horario({ qtdHrsSem: "abc" }), "horContratual.qtdHrsSem");
  });

  it("horário é opcional para quem não está sujeito a ele", () => {
    assert.doesNotMatch(aceita({ "contrato.tpRegJor": "2" }), /horContratual/);
    assert.match(aceita({ "contrato.tpRegJor": "2", incluiHorario: true }), /horContratual/);
  });

  it("prazo do contrato e remuneração variável", () => {
    recusa({ "contrato.duracao.tpContr": "2" }, "duracao.dataTermino");
    recusa({ "contrato.duracao.tpContr": "2", "contrato.duracao.dataTermino": "01/02/2025" }, "duracao.dataTermino");
    recusa({ "contrato.duracao.tpContr": "3" }, "duracao.objetoDeterminante");
    const prazo = { "contrato.duracao.dataTermino": "01/02/2027", "contrato.duracao.objetoDeterminante": "Safra" };
    assert.match(aceita({ ...prazo, "contrato.duracao.tpContr": "2" }), /<tpContr>2<\/tpContr><dtTerm>2027-02-01<\/dtTerm><\/duracao>/);
    assert.match(aceita({ ...prazo, "contrato.duracao.tpContr": "3" }), /<objDet>Safra</);
    assert.match(aceita(prazo), /<duracao><tpContr>1<\/tpContr><\/duracao>/);

    const variavel = { "contrato.remuneracao.unidadeSalarioFixo": "7", "contrato.remuneracao.valorSalarioFixo": "0" };
    recusa(variavel, "remuneracao.descricaoSalarioVariavel");
    aceita({ ...variavel, "contrato.remuneracao.descricaoSalarioVariavel": "Comissão de 10%" });
    recusa({ "contrato.remuneracao.valorSalarioFixo": "0" }, "remuneracao.valorSalarioFixo");
  });

  it("aprendiz, temporário e doméstico levam o que a categoria pede", () => {
    const aprendiz = { codCateg: "103", "contrato.duracao.tpContr": "2", "contrato.duracao.dataTermino": "01/02/2027" };
    recusa(aprendiz, "aprendiz.indAprend");
    const direta = { ...aprendiz, "contrato.aprendiz.indAprend": "1", "contrato.aprendiz.cnpjEntQual": "11.222.333/0001-81" };
    assert.match(aceita(direta), /<aprend><indAprend>1<\/indAprend><cnpjEntQual>11222333000181</);
    recusa({ ...direta, "contrato.duracao.tpContr": "1" }, "duracao.tpContr");
    barra({ ...direta, "contrato.aprendiz.cnpjEntQual": "" }, "aprendiz.cnpjEntQual");
    const indireta = { ...direta, "contrato.aprendiz.indAprend": "2", "contrato.aprendiz.tpInsc": "1" };
    barra(indireta, "aprendiz.nrInsc");
    const xml = aceita({ ...indireta, "contrato.aprendiz.nrInsc": "11.222.333/0001-81" });
    assert.match(xml, /<aprend><indAprend>2<\/indAprend><tpInsc>1<\/tpInsc><nrInsc>11222333000181<\/nrInsc><\/aprend>/);
    assert.doesNotMatch(aceita({ ...direta, codCateg: "101" }), /aprend/);

    const local = comEndereco("contrato.localTrabalho.endereco");
    recusa({ codCateg: "106" }, "localTrabalho.endereco.cep");
    const temporario = { ...local, "contrato.justificativaProrrogacao": "Demanda sazonal" };
    assert.match(aceita({ ...temporario, codCateg: "106" }), /<justProrr>Demanda sazonal<.*<localTrabGeral>.*<localTempDom>/);
    assert.doesNotMatch(aceita(temporario), /trabTemporario|localTempDom/);

    assert.doesNotMatch(aceita({ codCateg: "104", ...local }), /localTrabGeral/);
    barra({ codCateg: "104", ...local, "contrato.natAtividade": "2" }, "natAtividade");
  });

  it("estatutário: grupo do regime próprio, sem remuneração; cargo ou função", () => {
    const estatutario = { codCateg: "301" };
    assert.doesNotMatch(aceita(estatutario), /infoCeletista|infoEstatutario|remuneracao|duracao/);
    const rpps = { ...estatutario, tpRegPrev: "2" };
    recusa(rpps, "estatutario.tpPlanRP");
    const grupo = { "contrato.estatutario.tpPlanRP": "0", "contrato.estatutario.indTetoRGPS": "S", "contrato.estatutario.indAbonoPerm": "N" };
    assert.match(aceita({ ...rpps, ...grupo }), /<infoEstatutario><tpPlanRP>0</);

    const semCargo = { "contrato.cargo.nome": "", "contrato.cargo.cbo": "" };
    const funcao = { incluiFuncao: true, "contrato.funcao.nome": "Assessor", "contrato.funcao.cbo": "252105" };
    recusa({ ...estatutario, ...semCargo }, "cargo.nome");
    assert.match(aceita({ ...estatutario, ...semCargo, ...funcao }), /<infoContrato><nmFuncao>Assessor</);
    recusa({ ...semCargo, ...funcao }, "cargo.nome"); // celetista precisa do cargo
  });

  it("datas, regime, matrícula e limites de texto", () => {
    recusa({ dataAlteracao: "01/02/2025" }, "dataAlteracao");
    recusa({ dataEfeitos: "01/02/2025" }, "dataEfeitos");
    recusa({ dataAlteracao: emDias(183) }, "dataAlteracao");
    recusa({ dataAdmissao: "" }, "dataAdmissao");
    recusa({ tpRegPrev: "2" }, "tpRegPrev");
    recusa({ matricula: "" }, "matricula");
    recusa({ descricaoAlteracao: "x".repeat(151) }, "descricaoAlteracao");
    recusa({ "contrato.localTrabalho.nrInsc": "123" }, "localTrabalho.nrInsc");
    recusa({ "contrato.localTrabalho.tpInsc": "2" }, "localTrabalho.tpInsc");
    barra({ "contrato.cargo.cbo": "2521" }, "cargo.cbo");
    barra({ "contrato.alvaraJudicial": "123" }, "alvaraJudicial");
    assert.match(aceita({ "contrato.alvaraJudicial": "0001234-56.2025.5.02.0001" }), /<nrProcJud>00012345620255020001</);
  });

  it("toda categoria oferecida gera XML", () => {
    for (const { value: codCateg } of CATEGORIAS_S2200) {
      aceita({
        codCateg,
        ...comEndereco("contrato.localTrabalho.endereco"),
        "contrato.natAtividade": codCateg === "102" ? "2" : "1",
        ...(codCateg === "103"
          ? {
              "contrato.duracao.tpContr": "2", "contrato.duracao.dataTermino": "01/02/2027",
              "contrato.aprendiz.indAprend": "1", "contrato.aprendiz.cnpjEntQual": "11.222.333/0001-81",
            }
          : {}),
      });
    }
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

  it("S-2205, S-2206 e S-2200: dependente, grupo com nota e grupo inteiro ausente", () => {
    const pessoa = { empregador: vinculo.empregador, cpf: vinculo.cpf, tpRegPrev: 1, dataAlteracao: "2026-03-02" };
    const funcionario = { nome: "Maria", sexo: "F", racaCor: 1, grauInstr: "07", endereco: ENDERECO };
    assert.deepEqual(rotulos(gerarXmlS2205, { ...pessoa, funcionario: { ...funcionario, nome: "" } }, s2205), ["Nome"]);
    assert.deepEqual(rotulos(gerarXmlS2205, { ...pessoa, funcionario: { ...funcionario, dependentes: [{ nome: "x" }] } }, s2205), [
      "Dependente — data de nascimento", "Dependente — dependente de IRRF",
      "Dependente — dependente de salário-família", "Dependente — incapacidade para o trabalho",
    ]);
    const contratual = {
      ...vinculo, codCateg: 101, tpRegTrab: 1, tpRegPrev: 1, dataAdmissao: "2025-01-01", dataAlteracao: "2026-03-02",
      contrato: { tpRegJor: 1, natAtividade: 1, cnpjSindCategProf: "12345678000195", cargo: { nome: "A", cbo: "252105" } },
    };
    assert.deepEqual(rotulos(gerarXmlS2206, contratual, s2206), ["Remuneração", "Duração do contrato", "Local de trabalho"]);
    assert.deepEqual(rotulos(gerarXmlS2206, { ...contratual, matricula: "" }, s2206), ["Matrícula"]);
  });

  it("mostra o nome original quando não conhece o campo", () => {
    assert.deepEqual(rotularCamposFaltando({ erro: "x", camposFaltando: ["novo"] }, s2230), ["novo"]);
    assert.deepEqual(rotularCamposFaltando(undefined, s2230), []);
  });
});

describe("S-2200 — regras que passaram a valer também na admissão", () => {
  const gerar = ({ funcionario, dadosAdmissao }) => gerarXmlS2200(funcionario, dadosAdmissao);
  const { aceita, recusa, barra } = contrato({ ...s2200, rotulo: s2200.rotuloDoCaminho }, gerar, ADMISSAO);

  it("doméstico informa o endereço do local em vez do estabelecimento", () => {
    const domestico = { "dadosAdmissao.codCateg": "104" };
    recusa(domestico, "localTrabalho.endereco.cep");
    const xml = aceita({ ...domestico, ...comEndereco("dadosAdmissao.localTrabalho.endereco") });
    assert.match(xml, /<localTrabalho><localTempDom>/);
  });

  it("horas com vírgula, objeto só no contrato por fato e CBO completo", () => {
    assert.match(aceita({ "dadosAdmissao.horContratual.qtdHrsSem": "37,5" }), /<qtdHrsSem>37.50</);
    const prazo = {
      "dadosAdmissao.duracao.tpContr": "2", "dadosAdmissao.duracao.dataTermino": "01/02/2027",
      "dadosAdmissao.duracao.clausulaAssecuratoria": "N", "dadosAdmissao.duracao.objetoDeterminante": "Safra",
    };
    assert.match(aceita(prazo), /<clauAssec>N<\/clauAssec><\/duracao>/);
    barra({ "dadosAdmissao.cargo.cbo": "2521" }, "cargo.cbo");
  });
});

describe("preenchimento com a situação atual", () => {
  const evento = (id, tipo_evento, status, criado_em, dados_formulario) => ({ id, tipo_evento, status, criado_em, dados_formulario });
  const ids = (eventos, tipos) => escolherFontes(eventos, tipos).map((e) => e.id);
  const abrir = (definicao, fontes) =>
    mesclar(definicao.formInicial(), definicao.formInicial(), definicao.preencher({ funcionario: MARIA, ...fontes }));
  const MARIA = {
    cpf: "52998224725", nome: "MARIA NO CADASTRO", cargo: "Auxiliar", cbo: "411005", salario: 1800.5,
    data_admissao: "2025-02-02", data_desligamento: "2026-01-10", endereco: ENDERECO,
  };
  const admissao = comoJson(
    s2200.montarPayload(
      preencherCampos(s2200.formInicial(), {
        ...ADMISSAO,
        "funcionario.dependentes": [FILHO],
        incluiContato: true,
        "funcionario.contato.email": "maria@teste.local",
        "dadosAdmissao.observacoesContrato": "um\ndois",
      }),
    ),
  );

  it("usa o evento válido mais recente de cada tipo e ignora os anteriores à admissão", () => {
    const eventos = [
      evento("antiga", "S-2200", "transmitido", "2025-01-01"),
      evento("alteracao-antiga", "S-2206", "aceito", "2025-06-01"),
      evento("admissao", "S-2200", "aprovado", "2026-01-01"),
      evento("rascunho", "S-2200", "rascunho", "2026-02-01"),
      evento("rejeitado", "S-2200", "rejeitado", "2026-03-01"),
      evento("cadastral-1", "S-2205", "aceito", "2026-03-02"),
      evento("cadastral-2", "S-2205", "aprovado", "2026-04-01"),
      evento("cadastral-3", "S-2205", "rascunho", "2026-05-01"),
    ];
    assert.deepEqual(ids(eventos, ["S-2200", "S-2205", "S-2206"]), ["admissao", "cadastral-2"]);
    assert.deepEqual(ids(eventos, ["S-2200", "S-2206"]), ["admissao"]);
    assert.deepEqual(ids([evento("so-alteracao", "S-2206", "aceito", "2026-01-01")], ["S-2200", "S-2206"]), ["so-alteracao"]);
    assert.deepEqual(ids([], ["S-2200"]), []);
  });

  it("pela admissão feita na tela, nas alterações só falta a data", () => {
    const cadastral = abrir(s2205, { admissao });
    assert.deepEqual(Object.keys(s2205.validarFormulario(cadastral)), ["Data da alteração"]);
    assert.equal(cadastral.funcionario.nome, "MARIA DE TESTE");
    assert.deepEqual(cadastral.funcionario.dependentes, [FILHO]);
    assert.equal(cadastral.incluiContato, true);
    gerarXmlS2205(comoJson(s2205.montarPayload({ ...cadastral, dataAlteracao: DATA_ATUAL })));

    const contratual = abrir(s2206, { admissao });
    assert.deepEqual(Object.keys(s2206.validarFormulario(contratual)), ["Data da alteração"]);
    assert.equal(contratual.dataAdmissao, "02/02/2026");
    assert.equal(contratual.contrato.observacoesContrato, "um\ndois");
    gerarXmlS2206(comoJson(s2206.montarPayload({ ...contratual, dataAlteracao: DATA_ANTIGA })));
  });

  it("a última alteração vale mais que a admissão, para todos os eventos", () => {
    const contratual = comoJson(
      s2206.montarPayload(preencherCampos(s2206.formInicial(), { ...CONTRATO_CLT, codCateg: "301", tpRegPrev: "2", incluiFuncao: true, "contrato.funcao.nome": "Chefe" })),
    );
    const cadastral = { funcionario: { nome: "MARIA CASADA", deficiencia: { visual: true }, dependentes: [] } };
    const fontes = { admissao, contratual, cadastral };
    assert.equal(abrir(s2230, fontes).codCateg, "301");
    assert.equal(abrir(s2206, fontes).contrato.funcao.nome, "Chefe");
    assert.equal(abrir(s2206, fontes).incluiFuncao, true);
    const form = abrir(s2205, fontes);
    assert.equal(form.funcionario.nome, "MARIA CASADA");
    assert.deepEqual([form.tpRegTrab, form.tpRegPrev], ["2", "2"]);
    assert.deepEqual([form.incluiDeficiencia, form.funcionario.deficiencia.visual, form.funcionario.deficiencia.fisica], [true, "S", "N"]);
    assert.deepEqual([form.incluiContato, form.funcionario.dependentes], [false, []]);
  });

  it("sem evento no sistema, usa o que o cadastro tem", () => {
    const contratual = abrir(s2206, {});
    assert.equal(contratual.contrato.cargo.nome, "Auxiliar");
    assert.equal(contratual.contrato.remuneracao.valorSalarioFixo, "1800.5");
    assert.equal(contratual.dataAdmissao, "02/02/2025");
    const cadastral = abrir(s2205, {});
    assert.equal(cadastral.funcionario.nome, "MARIA NO CADASTRO");
    assert.equal(cadastral.funcionario.endereco.cep, "29000000");
    assert.equal(abrir(s2298, {}).dataDesligamento, "10/01/2026");
    assert.equal(abrir(s2230, {}).cpf, "52998224725");
  });

  it("não mexe no que a pessoa já digitou enquanto os dados chegavam", () => {
    const digitado = preencherCampos(s2206.formInicial(), { nrInsc: "98", "contrato.cargo.nome": "Gerente" });
    const doEvento = { ...s2206.preencher({ funcionario: MARIA, admissao }), tpInsc: "2" };
    const form = mesclar(s2206.formInicial(), digitado, doEvento);
    assert.deepEqual([form.tpInsc, form.nrInsc], ["1", "98"]);
    assert.equal(form.contrato.cargo.nome, "Gerente");
    assert.equal(form.contrato.cargo.cbo, "252105");
    assert.equal(form.matricula, "MAT-001");
  });

  it("dadosDasFontes separa os dados por tipo de evento", () => {
    assert.deepEqual(dadosDasFontes([evento("a", "S-2200", "", "", 1), evento("b", "S-2206", "", "", 2)]), { admissao: 1, contratual: 2 });
  });
});

const RUBRICA = { codigo: "1000", tabela: "TAB1", quantidade: "", fator: "", valor: "1.500,50", indApurIR: "0" };

describe("S-2299 — formulário × gerador", () => {
  const ESTAB = "demonstrativos.0.estabelecimentos.0";
  const { aceita, recusa, barra } = contrato(s2299, gerarXmlS2299, {
    ...VINCULO,
    motivo: "02",
    data: "10/03/2026",
    indPagtoAPI: "N",
    pensaoTipo: "0",
    [`${ESTAB}.nrInsc`]: "12.345.678/0001-95",
    [`${ESTAB}.codLotacao`]: "LOT1",
    [`${ESTAB}.grauExp`]: "1",
    [`${ESTAB}.rubricas.0`]: RUBRICA,
  });
  // O que cada motivo pede; o que sobra não pode aparecer no XML.
  const EXTRAS = {
    sucessoraNrInsc: "11.222.333/0001-81",
    substitutoCpf: "111.444.777-35",
    substitutoNascimento: "01/01/1980",
    novoCpf: "111.444.777-35",
    indPDV: "S",
  };

  it("demissão com aviso, pensão e verbas", () => {
    const xml = aceita({
      dataAvisoPrevio: "10/03/2026", indPagtoAPI: "S", dataProjFimAPI: "09/04/2026",
      pensaoTipo: "3", pensaoPercentual: "30", pensaoValor: "850,00", observacoes: "Linha um\n\n  Linha dois ",
    });
    assert.match(xml, /<mtvDeslig>02<\/mtvDeslig><dtDeslig>2026-03-10<\/dtDeslig><dtAvPrv>2026-03-10<\/dtAvPrv><indPagtoAPI>S<\/indPagtoAPI><dtProjFimAPI>2026-04-09</);
    assert.match(xml, /<pensAlim>3<\/pensAlim><percAliment>30.00<\/percAliment><vrAlim>850.00</);
    assert.match(xml, /<observacao>Linha um<\/observacao>.*<observacao>Linha dois</);
    assert.match(xml, /<ideDmDev>RESCISAO<\/ideDmDev>.*<codLotacao>LOT1<\/codLotacao><detVerbas><codRubr>1000<\/codRubr><ideTabRubr>TAB1<\/ideTabRubr><vrRubr>1500.50<\/vrRubr><indApurIR>0<\/indApurIR><\/detVerbas><infoAgNocivo><grauExp>1</);
  });

  it("todo motivo de cada categoria é aceito, só com os grupos dele", () => {
    const grupos = { sucessaoVinc: "11 12 13 29 37 43", transfTit: "34", mudancaCPF: "36" };
    for (const { value: codCateg } of CATEGORIAS_S2200) {
      const intermitente = codCateg === "111" ? { "intermitente.dias": { 3: "" } } : {};
      for (const { value: motivo } of s2299.motivosDaCategoria(codCateg, "")) {
        const xml = aceita({ codCateg, motivo, ...EXTRAS, ...intermitente });
        for (const [grupo, motivos] of Object.entries(grupos)) {
          assert.equal(xml.includes(`<${grupo}>`), motivos.split(" ").includes(motivo), `${grupo} no motivo ${motivo}`);
        }
      }
    }
  });

  it("verbas e PDV só somem nos motivos que o leiaute proíbe", () => {
    const sem = (tag) =>
      s2299.motivosDaCategoria("101", "").map((m) => m.value)
        .filter((motivo) => !aceita({ motivo, ...EXTRAS }).includes(tag)).join(" ");
    assert.equal(sem("<verbasResc>"), "11 12 13 30 36 43 44");
    assert.equal(sem("<indPDV>"), "10 11 12 13 30 36 43 44");
    assert.doesNotMatch(aceita({ incluiVerbas: false }), /verbasResc/);
  });

  it("motivo de outra categoria", () => {
    barra({ motivo: "34" }, "motivo");
    barra({ motivo: "11", codCateg: "104", ...EXTRAS }, "motivo");
    barra({ motivo: "41" }, "motivo");
    recusa({ motivo: "" }, "motivo");
  });

  it("estatutário não leva pensão nem verbas; grau de exposição só no Regime Geral", () => {
    const xml = aceita({ codCateg: "301", tpRegPrev: "2", motivo: "23", pensaoTipo: "2", pensaoValor: "10,00" });
    assert.doesNotMatch(xml, /pensAlim|vrAlim|verbasResc/);
    assert.doesNotMatch(aceita({ tpRegPrev: "3" }), /infoAgNocivo/);
    barra({ tpRegPrev: "2" }, "tpRegPrev");
    recusa({ [`${ESTAB}.grauExp`]: "" }, `${ESTAB}.grauExp`);
  });

  it("datas", () => {
    aceita({ data: emDias(10) });
    barra({ data: emDias(13) }, "data");
    recusa({ dataAvisoPrevio: "11/03/2026" }, "dataAvisoPrevio");
    recusa({ indPagtoAPI: "S" }, "dataProjFimAPI");
    recusa({ indPagtoAPI: "S", dataProjFimAPI: "09/03/2026" }, "dataProjFimAPI");
    recusa({ indPagtoAPI: "" }, "indPagtoAPI");
    barra({ admissaoEm: "2026-03-11" }, "data");
    barra({ retornoEm: "2026-03-11" }, "data");
    barra({ admissaoEm: "2026-02-02", dataAvisoPrevio: "01/02/2026" }, "dataAvisoPrevio");
    const depois = { incluiRemunApos: true, indRemun: "1", dataFimRemun: "10/06/2026" };
    assert.match(aceita(depois), /<remunAposDeslig><indRemun>1<\/indRemun><dtFimRemun>2026-06-10</);
    recusa({ ...depois, dataFimRemun: "10/03/2026" }, "dataFimRemun");
    recusa({ ...depois, indRemun: "" }, "indRemun");
  });

  it("pensão, processo, sucessora, substituto, novo CPF e observações", () => {
    recusa({ pensaoTipo: "" }, "pensaoTipo");
    recusa({ pensaoTipo: "1", pensaoPercentual: "101" }, "pensaoPercentual");
    recusa({ pensaoTipo: "2", pensaoValor: "0" }, "pensaoValor");
    recusa({ nrProcTrab: "123" }, "nrProcTrab");
    recusa({ motivo: "11" }, "sucessoraNrInsc");
    barra({ motivo: "11", sucessoraNrInsc: "12.345.678/0002-76" }, "sucessoraNrInsc");
    recusa({ motivo: "36", novoCpf: "111.444.777-00" }, "novoCpf");
    barra({ motivo: "36", novoCpf: VINCULO.cpf }, "novoCpf");
    recusa({ codCateg: "104", motivo: "34", ...EXTRAS, substitutoNascimento: "" }, "substitutoNascimento");
    recusa({ observacoes: "x".repeat(256) }, "observacoes");
  });

  it("intermitente: dias trabalhados e horas só para pessoa física", () => {
    const intermitente = (campos) => ({ codCateg: "111", ...campos });
    recusa(intermitente({}), "intermitente");
    const dias = { "intermitente.dias": { 10: "", 2: "08:00" } };
    assert.match(aceita(intermitente(dias)), /<infoInterm><dia>2<\/dia><\/infoInterm><infoInterm><dia>10<\/dia><\/infoInterm>/);
    assert.match(aceita(intermitente({ "intermitente.semTrabalho": true, ...dias })), /<infoInterm><dia>0<\/dia><\/infoInterm><verbasResc>/);
    const fisica = { tpInsc: "2", nrInsc: "111.444.777-35" };
    barra(intermitente({ ...fisica, ...dias }), "intermitente.dias.10");
    recusa(intermitente({ ...fisica, "intermitente.dias": { 2: "24:00" } }), "intermitente.dias.2");
    assert.match(aceita(intermitente({ ...fisica, "intermitente.dias": { 2: "08:00" } })), /<hrsTrab>0800</);
    barra(intermitente({ data: "10/02/2026", "intermitente.dias": { 30: "" } }), "intermitente");
  });

  it("rubricas: número, tamanho, inscrição e identificador repetido", () => {
    const rubrica = (campos) => ({ [`${ESTAB}.rubricas.1`]: { ...RUBRICA, ...campos } });
    assert.match(
      aceita(rubrica({ quantidade: "7,5", fator: "50", valor: "R$ 10" })),
      /<qtdRubr>7.50<\/qtdRubr><fatorRubr>50.00<\/fatorRubr><vrRubr>10.00</,
    );
    for (const [campo, valor] of [
      ["valor", ""], ["valor", "0"], ["valor", "-5"], ["valor", "abc"], ["valor", "1.500"], ["valor", "0,001"],
      ["fator", "1000"], ["quantidade", "0"], ["codigo", ""], ["codigo", "x".repeat(31)], ["tabela", "x".repeat(9)],
    ]) recusa(rubrica({ [campo]: valor }), `${ESTAB}.rubricas.1.${campo}`);
    barra(rubrica({ valor: "10,555" }), `${ESTAB}.rubricas.1.valor`);
    recusa(rubrica({ indApurIR: "" }), `${ESTAB}.rubricas.1.indApurIR`);
    assert.doesNotMatch(aceita({ data: "30/06/2021" }), /indApurIR/);
    recusa({ [`${ESTAB}.tpInsc`]: "4" }, `${ESTAB}.nrInsc`);
    aceita({ [`${ESTAB}.tpInsc`]: "4", [`${ESTAB}.nrInsc`]: "123456789012" });
    recusa({ [`${ESTAB}.codLotacao`]: " " }, `${ESTAB}.codLotacao`);

    const [primeiro] = s2299.formInicial().demonstrativos;
    const estabelecimentos = [{ ...primeiro.estabelecimentos[0], nrInsc: "12345678000195", codLotacao: "L", grauExp: "1", rubricas: [RUBRICA] }];
    const dois = (outro) => ({ demonstrativos: [{ ...primeiro, estabelecimentos }, { ideDmDev: outro, estabelecimentos }] });
    const semBase = contrato(s2299, gerarXmlS2299, { ...VINCULO, motivo: "02", data: "10/03/2026", indPagtoAPI: "N", pensaoTipo: "0" });
    semBase.recusa(dois("RESCISAO"), "demonstrativos.1.ideDmDev");
    semBase.aceita(dois(novoIdentificador(dois("x").demonstrativos.slice(0, 1), "RESCISAO")));
  });

  it("422 do gerador aponta o campo da tela", () => {
    const form = preencherCampos(s2299.formInicial(), {
      ...VINCULO, motivo: "02", data: "10/03/2026", indPagtoAPI: "N", pensaoTipo: "1",
    });
    const apontado = (mudar) => {
      const payload = comoJson(s2299.montarPayload(form));
      mudar(payload);
      try {
        gerarXmlS2299(payload);
      } catch (e) {
        return rotularCamposFaltando({ erro: e.message, camposFaltando: e.camposFaltando }, s2299);
      }
      return assert.fail("o gerador deveria recusar");
    };
    assert.deepEqual(apontado(() => {}), ["Percentual da pensão"]);
    const semPensao = (p) => { p.desligamento.pensaoAlimenticia = { tipo: "0" }; };
    assert.deepEqual(apontado((p) => { semPensao(p); delete p.desligamento.motivo; }), ["Motivo do desligamento"]);
    const estabelecimento = { tpInsc: "1", nrInsc: "12345678000195", codLotacao: "L", rubricas: [{ codigo: "1", tabela: "T", indApurIR: "0" }] };
    const comVerbas = (p) => {
      semPensao(p);
      p.verbasRescisorias = { demonstrativos: [{ ideDmDev: "R", estabelecimentos: [estabelecimento] }] };
    };
    assert.deepEqual(apontado(comVerbas), ["Demonstrativo 1 — Estabelecimento 1 — Rubrica 1 — valor"]);
    assert.deepEqual(
      apontado((p) => { comVerbas(p); estabelecimento.rubricas[0].valor = "1"; }),
      ["Demonstrativo 1 — Estabelecimento 1 — grau de exposição a agentes nocivos"],
    );
    assert.deepEqual(apontado((p) => { semPensao(p); p.codCateg = "111"; }), ["Dias trabalhados no mês"]);
  });

  it("preenche com o vínculo, o local de trabalho e o desligamento do cadastro", () => {
    const admissao = {
      dadosAdmissao: {
        empregador: { tpInsc: "1", nrInsc: "12345678000195" }, matricula: "MAT-9", codCateg: "101", tpRegPrev: "1",
        dataAdmissao: "02/02/2026", localTrabalho: { tpInsc: "4", nrInsc: "123456789012" },
      },
    };
    const funcionario = { cpf: "52998224725", data_desligamento: "2026-03-10" };
    const form = mesclar(s2299.formInicial(), s2299.formInicial(), s2299.preencher({ funcionario, admissao }));
    assert.equal(form.data, "10/03/2026");
    assert.equal(form.admissaoEm, "2026-02-02");
    assert.equal(form.matricula, "MAT-9");
    const [estabelecimento] = form.demonstrativos[0].estabelecimentos;
    assert.deepEqual([estabelecimento.tpInsc, estabelecimento.nrInsc], ["4", "123456789012"]);

    // Depois da reintegração, a data antiga do cadastro não serve.
    const reintegracao = { dataRetorno: "01/05/2026" };
    const outra = mesclar(s2299.formInicial(), s2299.formInicial(), s2299.preencher({ funcionario, admissao, reintegracao }));
    assert.equal(outra.data, "");
    assert.equal(outra.retornoEm, "2026-05-01");
  });
});

describe("S-1200 — formulário × gerador", () => {
  const ESTAB = "demonstrativos.0.estabelecimentos.0";
  const REMUN = `${ESTAB}.remuneracoes.0`;
  const BASE = {
    nrInsc: VINCULO.nrInsc,
    cpf: VINCULO.cpf,
    perApur: "03/2026",
    "demonstrativos.0.codCateg": "101",
    [`${ESTAB}.nrInsc`]: "12.345.678/0001-95",
    [`${ESTAB}.codLotacao`]: "LOT1",
    [`${REMUN}.matricula`]: "MAT-001",
    [`${REMUN}.grauExp`]: "1",
    [`${REMUN}.rubricas.0`]: RUBRICA,
  };
  const { aceita, recusa, barra } = contrato(s1200, gerarXmlS1200, BASE);
  const categoria = (codCateg, campos) => ({ "demonstrativos.0.codCateg": codCateg, ...campos });
  const AUTONOMO = { semCadastro: true, nome: "JOAO DE TESTE", dataNascimento: "01/01/1980" };
  const OCUPACAO = "demonstrativos.0.infoComplCont";

  it("folha do mês", () => {
    const xml = aceita();
    assert.match(xml, /<indApuracao>1<\/indApuracao><perApur>2026-03<\/perApur>/);
    assert.match(xml, /<ideDmDev>FOLHA<\/ideDmDev><codCateg>101<\/codCateg>.*<remunPerApur><matricula>MAT-001<\/matricula><itensRemun><codRubr>1000</);
    assert.match(xml, /<vrRubr>1500.50<\/vrRubr><indApurIR>0<\/indApurIR><\/itensRemun><infoAgNocivo><grauExp>1</);
    assert.doesNotMatch(xml, /infoComplem|infoComplCont|infoInterm|qtdDiasAv|indSimples/);
  });

  it("competência", () => {
    const mes = hojeIso().slice(0, 7).split("-").reverse().join("/");
    aceita({ perApur: mes });
    const [ano] = hojeIso().split("-").map(Number);
    barra({ perApur: `01/${ano + 1}` }, "perApur");
    recusa({ perApur: "2026" }, "perApur");
    recusa({ perApur: "13/2026" }, "perApur");
    assert.match(aceita({ indApuracao: "2", perApur: "2025" }), /<indApuracao>2<\/indApuracao><perApur>2025</);
    recusa({ indApuracao: "2", perApur: "03/2026" }, "perApur");
    barra({ indApuracao: "2", perApur: String(ano + 1) }, "perApur");
    assert.doesNotMatch(aceita({ perApur: "06/2021" }), /indApurIR/);
    assert.doesNotMatch(aceita({ indApuracao: "2", perApur: "2020" }), /indApurIR/);
    assert.match(aceita({ perApur: "07/2021" }), /indApurIR/);
  });

  it("toda categoria oferecida é aceita, com e sem cadastro no eSocial", () => {
    const comVinculo = new Set(CATEGORIAS_S2200.map((c) => c.value));
    for (const { value } of CATEGORIAS_REMUNERACAO) {
      const campos = categoria(value, {
        [`${ESTAB}.qtdDiasAvulso`]: "10", [`${OCUPACAO}.codCBO`]: "252105", "intermitente.dias": { 3: "" },
      });
      const xml = aceita(campos);
      assert.doesNotMatch(xml, /infoComplCont/);
      assert.equal(xml.includes("<qtdDiasAv>"), value.startsWith("2"));
      if (comVinculo.has(value)) barra({ ...campos, ...AUTONOMO }, "demonstrativos.0.codCateg");
      else assert.doesNotMatch(aceita({ ...campos, ...AUTONOMO }), /<matricula>/);
    }
  });

  it("autônomo: nome, nascimento e CBO; sem matrícula nem grau de exposição", () => {
    const autonomo = categoria("701", { ...AUTONOMO, [`${OCUPACAO}.codCBO`]: "2521-05", [`${OCUPACAO}.natAtividade`]: "1" });
    const xml = aceita(autonomo);
    assert.match(xml, /<infoComplem><nmTrab>JOAO DE TESTE<\/nmTrab><dtNascto>1980-01-01</);
    assert.match(xml, /<infoComplCont><codCBO>252105<\/codCBO><natAtividade>1<\/natAtividade><\/infoComplCont>/);
    assert.doesNotMatch(xml, /matricula|infoAgNocivo/);
    recusa({ ...autonomo, nome: "" }, "nome");
    recusa({ ...autonomo, dataNascimento: "" }, "dataNascimento");
    barra({ ...autonomo, dataNascimento: emDias(3) }, "dataNascimento");
    barra({ ...autonomo, [`${OCUPACAO}.codCBO`]: "" }, `${OCUPACAO}.codCBO`);
    const bolsista = categoria("903", AUTONOMO);
    assert.doesNotMatch(aceita(bolsista), /infoComplCont/);
    barra({ ...bolsista, [`${OCUPACAO}.natAtividade`]: "2" }, `${OCUPACAO}.codCBO`);
  });

  it("matrícula, grau de exposição, avulso, Simples e intermitente", () => {
    barra({ [`${REMUN}.matricula`]: "" }, `${REMUN}.matricula`);
    recusa({ [`${REMUN}.matricula`]: "x".repeat(31) }, `${REMUN}.matricula`);
    recusa({ [`${REMUN}.grauExp`]: "" }, `${REMUN}.grauExp`);
    aceita(categoria("723", { [`${REMUN}.grauExp`]: "", [`${REMUN}.matricula`]: "" }));
    barra(categoria("201", {}), `${ESTAB}.qtdDiasAvulso`);
    recusa(categoria("201", { [`${ESTAB}.qtdDiasAvulso`]: "32" }), `${ESTAB}.qtdDiasAvulso`);
    assert.match(aceita({ [`${REMUN}.indSimples`]: "3" }), /<indSimples>3</);
    recusa(categoria("111", {}), "intermitente");
    const dias = { "intermitente.dias": { 5: "" } };
    assert.match(aceita(categoria("111", dias)), /<infoInterm><dia>5</);
    assert.doesNotMatch(aceita(categoria("111", { ...dias, indApuracao: "2", perApur: "2025" })), /infoInterm/);
    recusa({ "demonstrativos.0.codCateg": "" }, "demonstrativos.0.codCateg");
    recusa({ [`${REMUN}.rubricas.0`]: { ...RUBRICA, valor: "" } }, `${REMUN}.rubricas.0.valor`);
  });

  it("segurado especial: dias do contribuinte individual rural", () => {
    const fisica = categoria("701", {
      ...AUTONOMO, tpInsc: "2", nrInsc: "111.444.777-35",
      [`${OCUPACAO}.codCBO`]: "621005", [`${OCUPACAO}.natAtividade`]: "2", [`${OCUPACAO}.qtdDiasTrab`]: "12",
    });
    assert.match(aceita(fisica), /<qtdDiasTrab>12</);
    recusa({ ...fisica, [`${OCUPACAO}.qtdDiasTrab`]: "32" }, `${OCUPACAO}.qtdDiasTrab`);
    assert.doesNotMatch(aceita({ ...fisica, [`${OCUPACAO}.natAtividade`]: "1" }), /qtdDiasTrab/);
  });

  it("422 do gerador aponta o campo da tela", () => {
    const payload = comoJson(s1200.montarPayload(preencherCampos(s1200.formInicial(), BASE)));
    const apontado = (mudar) => {
      const copia = comoJson(payload);
      mudar(copia);
      try {
        gerarXmlS1200(copia);
      } catch (e) {
        return rotularCamposFaltando({ erro: e.message, camposFaltando: e.camposFaltando }, s1200);
      }
      return assert.fail("o gerador deveria recusar");
    };
    const remuneracao = (p) => p.demonstrativos[0].estabelecimentos[0].remuneracoes[0];
    assert.deepEqual(apontado((p) => { delete p.perApur; delete p.cpf; }), ["Competência", "CPF do trabalhador"]);
    assert.deepEqual(apontado((p) => { p.infoComplementar = { nome: "JOAO" }; }), ["Data de nascimento"]);
    assert.deepEqual(
      apontado((p) => { delete remuneracao(p).rubricas[0].tabela; }),
      ["Demonstrativo 1 — Estabelecimento 1 — Remuneração 1 — Rubrica 1 — tabela"],
    );
    assert.deepEqual(
      apontado((p) => { p.demonstrativos[0].infoComplCont = { natAtividade: 1 }; }),
      ["Demonstrativo 1 — CBO"],
    );
  });

  it("da última remuneração vem a estrutura, nunca os valores", () => {
    const anterior = comoJson(s1200.montarPayload(preencherCampos(s1200.formInicial(), {
      ...BASE, [`${REMUN}.rubricas.0`]: { ...RUBRICA, quantidade: "30", fator: "50" }, [`${REMUN}.indSimples`]: "2",
    })));
    const admissao = {
      dadosAdmissao: { empregador: { tpInsc: "1", nrInsc: "12345678000195" }, matricula: "MAT-001", codCateg: "101" },
    };
    const abrir = (fontes) => mesclar(s1200.formInicial(), s1200.formInicial(), s1200.preencher(fontes));
    const funcionario = { cpf: "52998224725", nome: "MARIA DE TESTE" };

    const form = abrir({ funcionario, admissao, remuneracao: anterior });
    assert.equal(form.perApur, "");
    const [demonstrativo] = form.demonstrativos;
    const [remuneracao] = demonstrativo.estabelecimentos[0].remuneracoes;
    assert.equal(demonstrativo.estabelecimentos[0].codLotacao, "LOT1");
    assert.deepEqual([remuneracao.matricula, remuneracao.indSimples, remuneracao.grauExp], ["MAT-001", "2", "1"]);
    assert.deepEqual(remuneracao.rubricas, [{ ...RUBRICA, valor: "" }]);

    // Categoria alterada no contrato depois da última remuneração.
    const contratual = { matricula: "MAT-001", codCateg: "103" };
    assert.equal(abrir({ funcionario, admissao, contratual, remuneracao: anterior }).demonstrativos[0].codCateg, "103");

    // Sem remuneração anterior, ou com a do 13º, começa pelo vínculo.
    for (const remuneracaoAnterior of [undefined, { ...anterior, indApuracao: "2" }]) {
      const [novo] = abrir({ funcionario, admissao, remuneracao: remuneracaoAnterior }).demonstrativos;
      assert.equal(novo.codCateg, "101");
      assert.equal(novo.estabelecimentos[0].remuneracoes[0].matricula, "MAT-001");
      assert.equal(novo.estabelecimentos[0].remuneracoes[0].rubricas[0].codigo, "");
    }

    // Autônomo cadastrado como funcionário: nome, nascimento e CBO vêm da última remuneração.
    const doAutonomo = comoJson(s1200.montarPayload(preencherCampos(s1200.formInicial(), {
      ...BASE, ...categoria("701", { ...AUTONOMO, [`${OCUPACAO}.codCBO`]: "252105" }),
    })));
    const autonomo = abrir({ funcionario, remuneracao: doAutonomo });
    assert.equal(autonomo.semCadastro, true);
    assert.equal(autonomo.nome, "JOAO DE TESTE");
    assert.equal(autonomo.nrInsc, "12345678000195");
    assert.equal(autonomo.demonstrativos[0].infoComplCont.codCBO, "252105");
  });
});

describe("S-2200 — temporário e aprendiz pela categoria", () => {
  const gerar = ({ funcionario, dadosAdmissao }) => gerarXmlS2200(funcionario, dadosAdmissao);
  const { aceita, recusa, barra } = contrato({ ...s2200, rotulo: rotuloDoBloco }, gerar, ADMISSAO);
  const T = "dadosAdmissao.trabalhadorTemporario";
  const TEMPORARIO = {
    "dadosAdmissao.codCateg": "106",
    "dadosAdmissao.duracao.tpContr": "2",
    "dadosAdmissao.duracao.dataTermino": "02/06/2026",
    "dadosAdmissao.duracao.clausulaAssecuratoria": "N",
    ...comEndereco("dadosAdmissao.localTrabalho.endereco"),
    [`${T}.hipoteseLegal`]: "2",
    [`${T}.justificativa`]: "Demanda sazonal",
    [`${T}.estabelecimentoVinculo.nrInsc`]: "11.222.333/0001-81",
  };

  it("temporário leva o tomador e, na substituição, quem será substituído", () => {
    const xml = aceita({ ...TEMPORARIO, [`${T}.trabalhadoresSubstituidos`]: "111.444.777-35" });
    assert.match(xml, /<trabTemporario><hipLeg>2<\/hipLeg><justContr>Demanda sazonal<\/justContr><ideEstabVinc><tpInsc>1<\/tpInsc><nrInsc>11222333000181</);
    assert.doesNotMatch(xml, /ideTrabSubstituido/);
    const substituicao = { ...TEMPORARIO, [`${T}.hipoteseLegal`]: "1" };
    recusa(substituicao, "trabalhadorTemporario.trabalhadoresSubstituidos");
    recusa({ ...substituicao, [`${T}.trabalhadoresSubstituidos`]: "123" }, "trabalhadorTemporario.trabalhadoresSubstituidos");
    assert.match(
      aceita({ ...substituicao, [`${T}.trabalhadoresSubstituidos`]: "111.444.777-35, 529.982.247-25" }),
      /<cpfTrabSubst>11144477735<.*<cpfTrabSubst>52998224725</,
    );
  });

  it("temporário incompleto ou com o próprio empregador como tomador", () => {
    recusa({ ...TEMPORARIO, [`${T}.hipoteseLegal`]: "" }, "trabalhadorTemporario.hipoteseLegal");
    recusa({ ...TEMPORARIO, [`${T}.justificativa`]: " " }, "trabalhadorTemporario.justificativa");
    recusa({ ...TEMPORARIO, [`${T}.estabelecimentoVinculo.nrInsc`]: "" }, "trabalhadorTemporario.estabelecimentoVinculo.nrInsc");
    barra({ ...TEMPORARIO, [`${T}.estabelecimentoVinculo.nrInsc`]: "12345678000195" }, "trabalhadorTemporario.estabelecimentoVinculo.nrInsc");
    assert.doesNotMatch(aceita({ ...TEMPORARIO, "dadosAdmissao.codCateg": "101" }), /trabTemporario/);
  });

  it("aprendiz: dados obrigatórios para a categoria 103, e só para ela", () => {
    const aprendiz = { "dadosAdmissao.codCateg": "103", "dadosAdmissao.aprendiz.indAprend": "1", "dadosAdmissao.aprendiz.cnpjEntQual": "11.222.333/0001-81" };
    assert.match(aceita(aprendiz), /<aprend><indAprend>1</);
    barra({ "dadosAdmissao.codCateg": "103" }, "aprendiz.indAprend");
    aceita({ "dadosAdmissao.codCateg": "103", "dadosAdmissao.dataAdmissao": "02/01/2024" });
    assert.doesNotMatch(aceita({ ...aprendiz, "dadosAdmissao.codCateg": "101" }), /<aprend>/);
  });
});
