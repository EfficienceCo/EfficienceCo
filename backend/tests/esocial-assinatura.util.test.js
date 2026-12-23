import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SignedXml } from "xml-crypto";
import { gerarXmlS2200 } from "../src/utils/esocial-xml.util.js";
import { assinarXmlEvento } from "../src/utils/esocial-assinatura.util.js";
import { gerarPfxTeste } from "./fixtures/esocial-cert-fixture.js";

function funcionarioCLT() {
  return {
    cpf: "123.456.789-09",
    nome: "Maria Aparecida de Souza",
    sexo: "F",
    racaCor: 1,
    grauInstr: "07",
    dataNascimento: "1990-05-14",
    naturalidade: { codMunicipio: "3550308", uf: "SP" },
    endereco: {
      logradouro: "das Acácias",
      numero: "120",
      bairro: "Centro",
      cep: "01311-000",
      codMunicipio: "3550308",
      uf: "SP",
    },
  };
}

function admissaoCLT() {
  return {
    empregador: { tpInsc: 1, nrInsc: "12.345.678/0001-95" },
    matricula: "EMP0001",
    codCateg: 101,
    dataAdmissao: "2026-08-01",
    tpRegTrab: 1,
    tpRegPrev: 1,
    cadIni: false,
    tpAdmissao: 1,
    indAdmissao: 1,
    tpRegJor: 1,
    natAtividade: 1,
    cnpjSindCategProf: "12345678000195",
    // fgts omitido: dtAdm 2026-08-01 é posterior à obrigatoriedade do FGTS
    // (1988-10-05) — o grupo <FGTS> do XSD é proibido nesse caso.
    cargo: { nome: "Analista Contábil", cbo: "2522-10" },
    remuneracao: { valorSalarioFixo: 3500.5, unidadeSalarioFixo: 5 },
    duracao: { tpContr: 1 },
    localTrabalho: { tpInsc: 1, nrInsc: "12.345.678/0001-95" },
    horContratual: {
      qtdHrsSem: 44,
      tpJornada: 5,
      tmpParc: 0,
      horarioNoturno: false,
      descricaoJornada: "Segunda a sexta",
    },
    ambiente: "homologacao",
    dataHoraGeracao: new Date(Date.UTC(2026, 7, 27, 9, 0, 0)),
    sequencial: 1,
  };
}

describe("esocial-assinatura.util", () => {
  it("A3.1 assina S-2200 com Signature e X509Certificate", () => {
    const xml = gerarXmlS2200(funcionarioCLT(), admissaoCLT());
    const { privateKeyPem, certificatePem } = gerarPfxTeste();
    const assinado = assinarXmlEvento(xml, { privateKeyPem, certificatePem });
    assert.match(assinado, /<Signature/);
    assert.match(assinado, /<X509Certificate>/);
    assert.match(assinado, /rsa-sha256/i);
  });

  // Esperado tirado do Manual do Desenvolvedor v1.16, §6.7: <Signature> depois
  // do evento, dentro de <eSocial>, com URI vazia (mesma ordem do XSD).
  it("A3.3 assinatura é irmã do evento, com URI vazia, e confere", () => {
    const xml = gerarXmlS2200(funcionarioCLT(), admissaoCLT());
    const { privateKeyPem, certificatePem } = gerarPfxTeste();
    const assinado = assinarXmlEvento(xml, { privateKeyPem, certificatePem });
    assert.match(assinado, /<\/evtAdmissao>\s*<Signature [\s\S]*<\/Signature><\/eSocial>$/);
    assert.match(assinado, /<Reference URI="">/);

    const confere = (documento) => {
      const verificador = new SignedXml({ publicCert: certificatePem });
      verificador.loadSignature(documento.match(/<Signature [\s\S]*<\/Signature>/)[0]);
      try {
        return verificador.checkSignature(documento);
      } catch {
        return false;
      }
    };
    assert.equal(confere(assinado), true);
    assert.equal(confere(assinado.replace("EMP0001", "EMP0002")), false);
  });
});
