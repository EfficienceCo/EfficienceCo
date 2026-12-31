// S-2200 (admissão): valores iniciais, validação e payload. Sem React e com imports
// `.js` explícitos, para o teste de contrato do backend poder carregar este arquivo.
import {
  CATEGORIAS_ESTATUTARIAS,
  CATEGORIAS_S2200,
  dataParaIso,
  soDigitos,
  validarCpf,
} from '../../../../../lib/esocial-tabelas.js';
import {
  ENDERECO_VAZIO,
  criarRegras,
  montarAprendiz,
  montarDependentes,
  montarDuracao,
  montarHorario,
  montarLocal,
  montarObservacoes,
  rotuloDoBloco,
  validarAprendiz,
  validarCargo,
  validarCeletista,
  validarContato,
  validarDependentes,
  validarDuracao,
  validarEndereco,
  validarFuncao,
  validarHorario,
  validarLocal,
  validarPessoais,
  validarRemuneracao,
} from './blocos.js';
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
      endereco: ENDERECO_VAZIO,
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
      localTrabalho: { tpInsc: '1', nrInsc: '', descricaoComplementar: '', endereco: ENDERECO_VAZIO },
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

  const dependentes = montarDependentes(f.dependentes, { tpRegPrev: a.tpRegPrev });
  if (dependentes) funcionario.dependentes = dependentes;

  const dadosAdmissao = {
    empregador: { tpInsc: a.empregador.tpInsc, nrInsc: a.empregador.nrInsc },
    matricula: a.matricula,
    codCateg: a.codCateg,
    dataAdmissao: a.dataAdmissao,
    tpRegTrab: a.tpRegTrab,
    tpRegPrev: a.tpRegPrev,
    cadIni: a.cadIni,
    cargo: limparVazios(a.cargo),
    localTrabalho: montarLocal(a.localTrabalho, { codCateg: a.codCateg }),
    horContratual: montarHorario(a.horContratual),
  };

  // remuneracao/duracao só existem para o regime celetista — o gerador
  // (montarInfoContrato em esocial-xml.util.js) rejeita esses grupos quando
  // tpRegTrab=2 (estatutário).
  if (!estatutaria) {
    dadosAdmissao.remuneracao = limparVazios(a.remuneracao);
    dadosAdmissao.duracao = montarDuracao(a.duracao, { comClausula: true });
  }

  if (form.incluiFuncao) {
    const funcao = limparVazios(a.funcao);
    if (funcao) dadosAdmissao.funcao = funcao;
  }

  const observacoes = montarObservacoes(a.observacoesContrato);
  if (observacoes) dadosAdmissao.observacoesContrato = observacoes;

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
      const aprendiz = montarAprendiz(a.aprendiz);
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
  const erro = (caminho, mensagem) => {
    erros[rotuloDoBloco(caminho)] ??= mensagem;
  };
  const { exigir, data } = criarRegras(erro);
  const dataAdmissao = dataParaIso(a.dataAdmissao);

  // Trabalhador
  if (!f.cpf) erro('cpf', 'Campo obrigatório.');
  else if (!validarCpf(f.cpf)) erro('cpf', 'CPF inválido (dígitos verificadores não conferem).');
  validarPessoais(f, erro, { data: dataAdmissao });
  data('dataNascimento', f.dataNascimento);
  // Nesta versão o wizard só cobre trabalhador nascido no Brasil — o gerador
  // do S-2200 não emite o grupo de imigrante, e não há campos para isso.
  if ((f.paisNascimento || '105') !== '105') {
    erro(
      'paisNascimento',
      'Admissão de trabalhador nascido no exterior ainda não é suportada nesta versão.',
    );
  }
  validarEndereco(f.endereco, erro);
  if (form.incluiContato) validarContato(f.contato, erro);
  validarDependentes(f.dependentes, erro, {
    tpRegPrev: a.tpRegPrev,
    sexoObrigatorio: a.cadIni === 'N',
  });

  // Vínculo
  exigir('empregador.tpInsc', a.empregador.tpInsc);
  exigir('empregador.nrInsc', a.empregador.nrInsc);
  exigir('matricula', a.matricula);
  exigir('codCateg', a.codCateg);
  if (!CATEGORIAS_S2200.some((c) => c.value === a.codCateg)) {
    erro('codCateg', 'Categoria não aceita pelo S-2200.');
  }
  data('dataAdmissao', a.dataAdmissao);
  exigir('tpRegPrev', a.tpRegPrev);
  exigir('cadIni', a.cadIni);

  // tpRegTrab é derivado da categoria (campo read-only na UI); este guard só
  // cobre um estado inconsistente vindo de fora do fluxo normal.
  const estatutaria = CATEGORIAS_ESTATUTARIAS.has(a.codCateg);
  if (a.codCateg && estatutaria !== (a.tpRegTrab === '2')) {
    erro('tpRegTrab', 'Regime trabalhista inconsistente com a categoria selecionada.');
  }

  // infoContrato. Remuneração e duração só existem no regime celetista: o
  // gerador (montarInfoContrato) rejeita esses grupos para tpRegTrab=2.
  validarCargo(a.cargo, erro);
  if (!estatutaria) {
    validarRemuneracao(a.remuneracao, erro);
    validarDuracao(a.duracao, erro, { comClausula: true });
  }
  validarLocal(a.localTrabalho, erro, { codCateg: a.codCateg });
  validarHorario(a.horContratual, erro, { codCateg: a.codCateg, data: dataAdmissao });

  // Regime-específico
  if (estatutaria) {
    exigir('estatutario.tpProv', a.estatutario.tpProv);
    data('estatutario.dataExercicio', a.estatutario.dataExercicio);
    // Os campos de RPPS só existem para tpRegPrev=2: o gerador
    // (montarInfoEstatutario) os rejeita fora desse regime.
    if (a.tpRegPrev === '2') exigir('estatutario.indTetoRGPS', a.estatutario.indTetoRGPS);
  } else {
    exigir('tpAdmissao', a.tpAdmissao);
    exigir('indAdmissao', a.indAdmissao);
    if (a.indAdmissao === '3' && soDigitos(a.nrProcTrab).length !== 20) {
      erro('nrProcTrab', 'Informe os 20 dígitos do processo judicial.');
    }
    validarCeletista(a, erro, { codCateg: a.codCateg });
  }

  if (form.incluiFuncao) validarFuncao(a.funcao, erro);
  if (form.incluiAprendiz && !estatutaria) validarAprendiz(a.aprendiz, erro);
  if (form.incluiFgts && !estatutaria) {
    data('fgts.dataOpcao', a.fgts.dataOpcao, { obrigatoria: false });
  }
  if (form.incluiAfastamento) {
    data('afastamento.dataInicio', a.afastamento.dataInicio);
    exigir('afastamento.codMotivo', a.afastamento.codMotivo);
  }
  if (form.incluiDesligamento) {
    data('desligamento.data', a.desligamento.data);
    exigir('desligamento.motivo', a.desligamento.motivo);
  }

  return erros;
}

// Nome do campo no 422 do gerador → rótulo da tela.
export function rotuloDoCaminho(caminho) {
  return rotuloDoBloco(caminho.replace(/^(funcionario|dadosAdmissao)\./, ''));
}
