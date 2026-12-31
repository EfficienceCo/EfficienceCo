// S-2200 (admissão): valores iniciais, validação e payload. Sem React e com imports
// `.js` explícitos, para o teste de contrato do backend poder carregar este arquivo.
import {
  CATEGORIAS_ESTATUTARIAS,
  CATEGORIAS_S2200,
  MES_DATA_BASE,
  dataParaIso,
  errosDaJornada,
  parseValorMonetario,
  validarCpf,
  validarDataCivil,
} from '../../../../../lib/esocial-tabelas.js';
import { limparVazios } from './limpar-vazios.js';

// Skeleton do formulário — o shape aninhado é o que gerarXmlS2200(funcionario,
// dadosAdmissao) espera (ver JSDoc em backend/src/utils/esocial-xml.util.js).
export function formInicial() {
  return {
    funcionario: {
      cpf: '',
      nome: '',
      sexo: '',
      racaCor: '',
      grauInstr: '',
      dataNascimento: '',
      nomeSocial: '',
      estadoCivil: '',
      paisNascimento: '105',
      paisNacionalidade: '105',
      endereco: {
        tipoLogradouro: '',
        logradouro: '',
        numero: '',
        complemento: '',
        bairro: '',
        cep: '',
        codMunicipio: '',
        uf: '',
      },
      contato: { telefone: '', email: '' },
      dependentes: [],
    },
    dadosAdmissao: {
      empregador: { tpInsc: '1', nrInsc: '' },
      matricula: '',
      codCateg: '',
      dataAdmissao: '',
      tpRegTrab: '1',
      tpRegPrev: '1',
      cadIni: 'N',
      // celetista
      tpAdmissao: '1',
      indAdmissao: '',
      nrProcTrab: '',
      tpRegJor: '',
      natAtividade: '',
      dtBase: '',
      cnpjSindCategProf: '',
      fgts: { dataOpcao: '' },
      aprendiz: { indAprend: '', cnpjEntQual: '', tpInsc: '', nrInsc: '', cnpjPrat: '' },
      // estatutário
      estatutario: {
        tpProv: '',
        dataExercicio: '',
        indTetoRGPS: '',
        tpPlanRP: '',
        indAbonoPerm: '',
        dataInicioAbono: '',
      },
      // infoContrato
      cargo: { nome: '', cbo: '', dataIngresso: '' },
      funcao: { nome: '', cbo: '' },
      remuneracao: { valorSalarioFixo: '', unidadeSalarioFixo: '5', descricaoSalarioVariavel: '' },
      duracao: { tpContr: '1', dataTermino: '', clausulaAssecuratoria: '', objetoDeterminante: '' },
      localTrabalho: { tpInsc: '1', nrInsc: '', descricaoComplementar: '' },
      horContratual: {
        qtdHrsSem: '',
        tpJornada: '',
        tmpParc: '0',
        horarioNoturno: 'N',
        descricaoJornada: '',
      },
      observacoesContrato: '',
      afastamento: { dataInicio: '', codMotivo: '' },
      desligamento: { data: '', motivo: '' },
    },
    // toggles de grupos opcionais (não vão no payload)
    incluiFuncao: false,
    incluiAprendiz: false,
    incluiFgts: false,
    incluiContato: false,
    incluiAfastamento: false,
    incluiDesligamento: false,
  };
}

// Constrói { funcionario, dadosAdmissao } removendo os grupos opcionais que o
// usuário não preencheu — o gerador chama exigir() em qualquer sub-objeto
// truthy, então mandar { dataInicio:'' } quebraria a geração.
export function montarPayload(form) {
  const f = form.funcionario;
  const a = form.dadosAdmissao;
  const estatutaria = CATEGORIAS_ESTATUTARIAS.has(a.codCateg);

  const funcionario = {
    cpf: f.cpf,
    nome: f.nome,
    sexo: f.sexo,
    racaCor: f.racaCor,
    grauInstr: f.grauInstr,
    dataNascimento: f.dataNascimento,
    nomeSocial: f.nomeSocial || undefined,
    estadoCivil: f.estadoCivil || undefined,
    paisNascimento: f.paisNascimento || '105',
    paisNacionalidade: f.paisNacionalidade || '105',
    endereco: limparVazios(f.endereco),
  };

  const contato = form.incluiContato ? limparVazios(f.contato) : undefined;
  if (contato) funcionario.contato = contato;

  const dependentes = (f.dependentes || [])
    .map((dep) => limparVazios(dep))
    .filter(Boolean);
  if (dependentes.length) funcionario.dependentes = dependentes;

  const dadosAdmissao = {
    empregador: { tpInsc: a.empregador.tpInsc, nrInsc: a.empregador.nrInsc },
    matricula: a.matricula,
    codCateg: a.codCateg,
    dataAdmissao: a.dataAdmissao,
    tpRegTrab: a.tpRegTrab,
    tpRegPrev: a.tpRegPrev,
    cadIni: a.cadIni,
    cargo: limparVazios(a.cargo),
    localTrabalho: limparVazios(a.localTrabalho),
    horContratual: limparVazios(a.horContratual),
  };

  // remuneracao/duracao só existem para o regime celetista — o gerador
  // (montarInfoContrato em esocial-xml.util.js) rejeita esses grupos quando
  // tpRegTrab=2 (estatutário).
  if (!estatutaria) {
    dadosAdmissao.remuneracao = limparVazios(a.remuneracao);
    dadosAdmissao.duracao = limparVazios(a.duracao);
  }

  if (form.incluiFuncao) {
    const funcao = limparVazios(a.funcao);
    if (funcao) dadosAdmissao.funcao = funcao;
  }

  const observacoes = (a.observacoesContrato || '')
    .split('\n')
    .map((linha) => linha.trim())
    .filter(Boolean);
  if (observacoes.length) dadosAdmissao.observacoesContrato = observacoes;

  if (estatutaria) {
    // tpPlanRP/indTetoRGPS/indAbonoPerm/dataInicioAbono são exclusivos do
    // RPPS (tpRegPrev=2) — o gerador (montarInfoEstatutario) rejeita esses
    // campos para RGPS/RPPE, então eles só entram no payload nesse regime.
    const estatutario = { ...a.estatutario };
    if (a.tpRegPrev !== '2') {
      delete estatutario.tpPlanRP;
      delete estatutario.indTetoRGPS;
      delete estatutario.indAbonoPerm;
      delete estatutario.dataInicioAbono;
    }
    dadosAdmissao.estatutario = limparVazios(estatutario);
  } else {
    dadosAdmissao.tpAdmissao = a.tpAdmissao;
    dadosAdmissao.indAdmissao = a.indAdmissao || undefined;
    dadosAdmissao.nrProcTrab = a.indAdmissao === '3' ? a.nrProcTrab || undefined : undefined;
    dadosAdmissao.tpRegJor = a.tpRegJor;
    dadosAdmissao.natAtividade = a.natAtividade;
    dadosAdmissao.dtBase = a.dtBase || undefined;
    dadosAdmissao.cnpjSindCategProf = a.cnpjSindCategProf || undefined;
    if (form.incluiFgts && a.fgts.dataOpcao) {
      dadosAdmissao.fgts = { dataOpcao: a.fgts.dataOpcao };
    }
    if (form.incluiAprendiz) {
      const aprendiz = limparVazios(a.aprendiz);
      if (aprendiz) dadosAdmissao.aprendiz = aprendiz;
    }
  }

  if (form.incluiAfastamento) {
    const afastamento = limparVazios(a.afastamento);
    if (afastamento) dadosAdmissao.afastamento = afastamento;
  }
  if (form.incluiDesligamento) {
    const desligamento = limparVazios(a.desligamento);
    if (desligamento) dadosAdmissao.desligamento = desligamento;
  }

  return { funcionario, dadosAdmissao };
}

// Validação client-side espelhando as regras de gerarXmlS2200. Devolve um mapa
// { rótulo: mensagem } — usado pra bloquear o botão "Revisar" e listar as
// pendências.
export function validarFormulario(form) {
  const erros = {};
  const f = form.funcionario;
  const a = form.dadosAdmissao;

  const exigir = (valor, rotulo) => {
    if (valor === '' || valor === null || valor === undefined) erros[rotulo] = 'Campo obrigatório.';
  };

  // Trabalhador
  if (!f.cpf) erros['CPF'] = 'Campo obrigatório.';
  else if (!validarCpf(f.cpf)) erros['CPF'] = 'CPF inválido (dígitos verificadores não conferem).';
  exigir(f.nome, 'Nome');
  exigir(f.sexo, 'Sexo');
  exigir(f.racaCor, 'Raça/cor');
  exigir(f.grauInstr, 'Grau de instrução');
  if (!f.dataNascimento) erros['Data de nascimento'] = 'Campo obrigatório.';
  else if (!validarDataCivil(f.dataNascimento)) {
    erros['Data de nascimento'] = 'Use dd/mm/aaaa e uma data existente.';
  }

  // Nesta versão o wizard só cobre trabalhador nascido no Brasil — o gerador
  // do S-2200 não emite o grupo de imigrante, e não há campos para isso.
  if ((f.paisNascimento || '105') !== '105') {
    erros['País de nascimento'] =
      'Admissão de trabalhador nascido no exterior ainda não é suportada nesta versão.';
  }

  // Endereço
  exigir(f.endereco.logradouro, 'Endereço — logradouro');
  exigir(f.endereco.numero, 'Endereço — número');
  if (!/^\d{8}$/.test(String(f.endereco.cep || ''))) {
    erros['Endereço — CEP'] = 'Informe 8 dígitos.';
  }
  if (!/^\d{7}$/.test(String(f.endereco.codMunicipio || ''))) {
    erros['Endereço — código do município'] = 'Informe o código IBGE de 7 dígitos.';
  }
  exigir(f.endereco.uf, 'Endereço — UF');

  // Contato (opcional, mas valida e-mail se preenchido)
  if (form.incluiContato && f.contato.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.contato.email)) {
    erros['Contato — e-mail'] = 'E-mail inválido.';
  }

  // Dependentes
  (f.dependentes || []).forEach((dep, indice) => {
    const prefixo = `Dependente ${indice + 1}`;
    exigir(dep.tipo, `${prefixo} — tipo`);
    exigir(dep.nome, `${prefixo} — nome`);
    if (!dep.dataNascimento || !validarDataCivil(dep.dataNascimento)) {
      erros[`${prefixo} — data de nascimento`] = 'Use dd/mm/aaaa e uma data existente.';
    }
    if (dep.cpf && !validarCpf(dep.cpf)) erros[`${prefixo} — CPF`] = 'CPF inválido.';
    exigir(dep.depIRRF, `${prefixo} — dependente de IRRF`);
    exigir(dep.depSF, `${prefixo} — dependente de salário-família`);
    exigir(dep.incTrab, `${prefixo} — incapacidade para o trabalho`);
  });

  // Vínculo
  exigir(a.empregador.tpInsc, 'Empregador — tipo de inscrição');
  exigir(a.empregador.nrInsc, 'Empregador — número de inscrição');
  exigir(a.matricula, 'Matrícula');
  if (!a.codCateg) {
    erros['Categoria do trabalhador'] = 'Campo obrigatório.';
  } else if (!CATEGORIAS_S2200.some((c) => c.value === a.codCateg)) {
    erros['Categoria do trabalhador'] = 'Categoria não aceita pelo S-2200.';
  }
  if (!a.dataAdmissao || !validarDataCivil(a.dataAdmissao)) {
    erros['Data de admissão'] = 'Use dd/mm/aaaa e uma data existente.';
  }
  exigir(a.tpRegPrev, 'Regime previdenciário');
  exigir(a.cadIni, 'Cadastramento inicial (cadIni)');

  // tpRegTrab é derivado da categoria (campo read-only na UI); este guard só
  // cobre um estado inconsistente vindo de fora do fluxo normal.
  const estatutaria = CATEGORIAS_ESTATUTARIAS.has(a.codCateg);
  if (a.codCateg && ((estatutaria && a.tpRegTrab !== '2') || (!estatutaria && a.tpRegTrab === '2'))) {
    erros['Regime trabalhista'] = 'Regime trabalhista inconsistente com a categoria selecionada.';
  }

  // infoContrato (sempre obrigatório)
  exigir(a.cargo.nome, 'Cargo — nome');
  exigir(a.cargo.cbo, 'Cargo — CBO');
  // remuneracao/duracao só se aplicam ao regime celetista — o backend
  // (montarInfoContrato) rejeita esses grupos para tpRegTrab=2 (estatutário).
  if (!estatutaria) {
    const salarioFixo = parseValorMonetario(a.remuneracao.valorSalarioFixo);
    if (!a.remuneracao.valorSalarioFixo || !Number.isFinite(salarioFixo) || salarioFixo <= 0) {
      erros['Remuneração — salário fixo'] = 'Informe um valor válido maior que zero (ex.: 2500,00).';
    }
    exigir(a.remuneracao.unidadeSalarioFixo, 'Remuneração — unidade');
    exigir(a.duracao.tpContr, 'Duração — tipo de contrato');
    if (a.duracao.tpContr === '2' && (!a.duracao.dataTermino || !validarDataCivil(a.duracao.dataTermino))) {
      erros['Duração — data de término'] =
        'Obrigatória para contrato por prazo determinado com data (dd/mm/aaaa).';
    }
    if (a.duracao.tpContr === '3') {
      exigir(a.duracao.objetoDeterminante, 'Duração — objeto determinante');
    }
  }
  exigir(a.localTrabalho.tpInsc, 'Local de trabalho — tipo de inscrição');
  exigir(a.localTrabalho.nrInsc, 'Local de trabalho — número de inscrição');
  exigir(a.horContratual.tpJornada, 'Horário — tipo de jornada');
  exigir(a.horContratual.tmpParc, 'Horário — tempo parcial');
  exigir(a.horContratual.descricaoJornada, 'Horário — descrição da jornada');
  // Espelha montarHorContratual em esocial-xml.util.js: qtdHrsSem e
  // horarioNoturno são obrigatórios para qualquer categoria, exceto 111
  // (contrato intermitente).
  if (a.codCateg !== '111') {
    exigir(a.horContratual.qtdHrsSem, 'Horário — quantidade de horas semanais');
    exigir(a.horContratual.horarioNoturno, 'Horário — trabalho noturno');
  }
  // Espelha a checagem de montarHorContratual em esocial-xml.util.js: o
  // tempo parcial de 25h (tmpParc=1) só existe para empregado doméstico
  // (codCateg=104); as demais categorias usam 30h ou 26h (tmpParc=2/3).
  if (a.horContratual.tmpParc === '1' && a.codCateg !== '104') {
    erros['Horário — tempo parcial'] =
      'Tempo parcial de 25h semanais (opção 1) só é válido para a categoria 104 — Empregado doméstico.';
  } else if (['2', '3'].includes(a.horContratual.tmpParc) && a.codCateg === '104') {
    erros['Horário — tempo parcial'] =
      'A categoria 104 — Empregado doméstico só admite tempo parcial de 25h semanais (opção 1), não 30h/26h.';
  }

  const jornada = errosDaJornada(a.horContratual, dataParaIso(a.dataAdmissao));
  if (jornada.tpJornada) erros['Horário — tipo de jornada'] = jornada.tpJornada;
  if (jornada.tmpParc) erros['Horário — tempo parcial'] = jornada.tmpParc;
  if (jornada.qtdHrsSem) erros['Horário — quantidade de horas semanais'] = jornada.qtdHrsSem;

  // Regime-específico
  if (estatutaria) {
    exigir(a.estatutario.tpProv, 'Estatutário — tipo de provimento');
    if (!a.estatutario.dataExercicio || !validarDataCivil(a.estatutario.dataExercicio)) {
      erros['Estatutário — data de exercício'] = 'Use dd/mm/aaaa e uma data existente.';
    }
    // indTetoRGPS (e os demais campos de RPPS) só existem para tpRegPrev=2
    // (RPPS) — o gerador (montarInfoEstatutario) rejeita esses campos fora
    // desse regime, então aqui a obrigatoriedade é o espelho exato.
    if (a.tpRegPrev === '2') exigir(a.estatutario.indTetoRGPS, 'Estatutário — indicador de teto do RGPS');
  } else {
    exigir(a.tpAdmissao, 'Celetista — tipo de admissão');
    exigir(a.indAdmissao, 'Celetista — indicativo de admissão');
    if (a.indAdmissao === '3' && !/^\d{20}$/.test(String(a.nrProcTrab || '').replace(/\D/g, ''))) {
      erros['Celetista — processo trabalhista'] = 'Informe os 20 dígitos do processo judicial.';
    }
    if (!/^\d{14}$/.test(String(a.cnpjSindCategProf || '').replace(/\D/g, ''))) {
      erros['Celetista — CNPJ do sindicato da categoria'] = 'Informe o CNPJ do sindicato com 14 dígitos.';
    }
    exigir(a.tpRegJor, 'Celetista — regime de jornada');
    exigir(a.natAtividade, 'Celetista — natureza da atividade');
    if (a.dtBase && !MES_DATA_BASE.some((mes) => mes.value === String(a.dtBase))) {
      erros['Celetista — mês da data-base'] = 'Escolha o mês.';
    }
  }

  if (form.incluiFuncao) {
    exigir(a.funcao.nome, 'Função — nome');
    exigir(a.funcao.cbo, 'Função — CBO');
  }
  if (form.incluiAprendiz && !estatutaria) exigir(a.aprendiz.indAprend, 'Aprendiz — indicador');
  if (form.incluiFgts && !estatutaria && a.fgts.dataOpcao && !validarDataCivil(a.fgts.dataOpcao)) {
    erros['FGTS — data de opção'] = 'Use dd/mm/aaaa e uma data existente.';
  }
  if (form.incluiAfastamento) {
    if (!a.afastamento.dataInicio || !validarDataCivil(a.afastamento.dataInicio)) {
      erros['Afastamento — data de início'] = 'Use dd/mm/aaaa e uma data existente.';
    }
    exigir(a.afastamento.codMotivo, 'Afastamento — motivo');
  }
  if (form.incluiDesligamento) {
    if (!a.desligamento.data || !validarDataCivil(a.desligamento.data)) {
      erros['Desligamento — data'] = 'Use dd/mm/aaaa e uma data existente.';
    }
    exigir(a.desligamento.motivo, 'Desligamento — motivo');
  }

  return erros;
}
