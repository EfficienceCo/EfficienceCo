// Entradas fixas da regressão do XML de S-2200, S-2299 e S-1200.
const EMPREGADOR = { tpInsc: 1, nrInsc: "12.345.678/0001-95" };
const GERACAO = { ambiente: "homologacao", dataHoraGeracao: new Date(Date.UTC(2026, 9, 12, 9, 0, 0)), sequencial: 1 };
const rubrica = { codigo: "1000", tabela: "TAB01", valor: 3500.5, indApurIR: 0 };
const estabelecimento = { tpInsc: 1, nrInsc: "12345678000195", codLotacao: "LOT01" };

export const ENTRADAS = {
  "S-2200": [
    {
      cpf: "123.456.789-09", nome: "Maria Teste", sexo: "F", racaCor: 3, grauInstr: "07",
      estadoCivil: 2, dataNascimento: "1990-05-10",
      endereco: { logradouro: "Rua A", numero: "10", cep: "29000-000", codMunicipio: 3205309, uf: "ES" },
      dependentes: [{ tipo: "03", nome: "Filho Teste", dataNascimento: "2020-01-01", depIRRF: "S", depSF: "S", incTrab: "N" }],
      contato: { telefone: "(27) 99999-0000", email: "teste@example.com" },
    },
    {
      empregador: EMPREGADOR, matricula: "EMP0001", codCateg: 101, dataAdmissao: "2026-08-01",
      tpRegTrab: 1, tpRegPrev: 1, cadIni: false, tpAdmissao: 1, indAdmissao: 1, tpRegJor: 1,
      natAtividade: 1, cnpjSindCategProf: "98765432000198",
      cargo: { nome: "Analista", cbo: "252210" },
      remuneracao: { valorSalarioFixo: 4200, unidadeSalarioFixo: 5 },
      duracao: { tpContr: 2, dataTermino: "2027-08-01", clausulaAssecuratoria: true },
      localTrabalho: { tpInsc: 1, nrInsc: "12345678000195" },
      horContratual: { tpJornada: 2, tmpParc: 0, qtdHrsSem: 44, horarioNoturno: false, descricaoJornada: "Segunda a sexta" },
      afastamento: { dataInicio: "2026-09-01", codMotivo: "03" },
      ...GERACAO,
    },
  ],
  "S-2299": [{
    empregador: EMPREGADOR, cpf: "123.456.789-09", matricula: "EMP0001", tpRegTrab: 1, codCateg: 101,
    desligamento: {
      motivo: 2, data: "2026-10-05", dataAvisoPrevio: "2026-10-01", indPagtoAPI: true,
      dataProjFimAPI: "2026-11-04", pensaoAlimenticia: { tipo: 0 }, observacoes: ["Teste"],
    },
    verbasRescisorias: {
      demonstrativos: [{ ideDmDev: "RESC-2026-10", estabelecimentos: [{ ...estabelecimento, grauExp: 1, rubricas: [rubrica] }] }],
    },
    ...GERACAO,
  }],
  "S-1200": [{
    empregador: EMPREGADOR, indApuracao: 1, perApur: "2026-09", cpf: "123.456.789-09",
    demonstrativos: [{
      ideDmDev: "FOLHA-2026-09", codCateg: 101,
      estabelecimentos: [{ ...estabelecimento, remuneracoes: [{ matricula: "EMP0001", grauExp: 1, rubricas: [rubrica] }] }],
    }],
    ...GERACAO,
  }],
};
