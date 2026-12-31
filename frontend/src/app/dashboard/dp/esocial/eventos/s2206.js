// S-2206 (alteração de contrato de trabalho): valores iniciais, validação e payload. Espelha
// gerarXmlS2206 (backend/src/utils/esocial-xml.util.js). Sem React.
import { CATEGORIAS_S2200, hojeIso, soDigitos } from '../../../../../lib/esocial-tabelas.js';
import {
  ENDERECO_VAZIO,
  criarRegras,
  montarAprendiz,
  montarDuracao,
  montarHorario,
  montarLocal,
  montarObservacoes,
  rotuloDoBloco,
  validarAprendiz,
  validarCargo,
  validarCeletista,
  validarDuracao,
  validarFuncao,
  validarHorario,
  validarLocal,
  validarRemuneracao,
} from './blocos.js';
import { limparVazios } from './limpar-vazios.js';
import { valoresDe } from './preenchimento.js';
import {
  ROTULOS_VINCULO,
  VINCULO_INICIAL,
  montarVinculo,
  preencherVinculo,
  regimeDaCategoria,
  validarData,
  validarVinculo,
} from './vinculo.js';

export { FONTES_DO_VINCULO as FONTES } from './vinculo.js';

const ROTULOS = {
  ...ROTULOS_VINCULO,
  dataAlteracao: 'Data da alteração',
  dataEfeitos: 'Início dos efeitos na remuneração',
  descricaoAlteracao: 'Descrição da alteração',
};
export const rotulo = (caminho) => ROTULOS[caminho] ?? rotuloDoBloco(caminho);

/** Nome do campo no 422 do gerador → rótulo da tela. */
export function rotuloDoCaminho(caminho) {
  return rotulo(caminho.replace(/^dadosContrato\.((empregador|contrato)\.)?/, ''));
}

export function formInicial() {
  return {
    ...VINCULO_INICIAL,
    tpRegPrev: '1',
    dataAdmissao: '',
    dataAlteracao: '',
    dataEfeitos: '',
    descricaoAlteracao: '',
    contrato: {
      cargo: { nome: '', cbo: '' },
      funcao: { nome: '', cbo: '' },
      acumulavel: '',
      tpRegJor: '',
      natAtividade: '',
      dtBase: '',
      cnpjSindCategProf: '',
      aprendiz: { indAprend: '', cnpjEntQual: '', tpInsc: '', nrInsc: '', cnpjPrat: '' },
      justificativaProrrogacao: '',
      estatutario: { tpPlanRP: '', indTetoRGPS: '', indAbonoPerm: '' },
      remuneracao: { valorSalarioFixo: '', unidadeSalarioFixo: '5', descricaoSalarioVariavel: '' },
      duracao: { tpContr: '1', dataTermino: '', objetoDeterminante: '' },
      localTrabalho: { tpInsc: '1', nrInsc: '', descricaoComplementar: '', endereco: ENDERECO_VAZIO },
      horContratual: {
        qtdHrsSem: '',
        tpJornada: '',
        tmpParc: '0',
        horarioNoturno: 'N',
        descricaoJornada: '',
      },
      alvaraJudicial: '',
      observacoesContrato: '',
    },
    // Grupos opcionais (não vão no payload).
    incluiFuncao: false,
    incluiHorario: false,
  };
}

export function preencher(fontes) {
  const { funcionario, admissao, contratual } = fontes;
  const anterior = contratual ?? admissao?.dadosAdmissao;
  const contrato = contratual?.contrato ?? admissao?.dadosAdmissao ?? {
    cargo: { nome: funcionario?.cargo, cbo: funcionario?.cbo },
    remuneracao: { valorSalarioFixo: funcionario?.salario },
  };
  return {
    ...preencherVinculo(fontes),
    ...valoresDe(
      { tpRegPrev: '', dataAdmissao: '' },
      anterior ?? { dataAdmissao: funcionario?.data_admissao },
    ),
    contrato: valoresDe(formInicial().contrato, contrato),
    incluiFuncao: Boolean(contrato.funcao),
    incluiHorario: Boolean(contrato.horContratual),
  };
}

export function camposVisiveis({ codCateg, tpRegPrev, contrato, incluiHorario }) {
  const estatutario = regimeDaCategoria(codCateg) === '2';
  // Celetista sujeito a horário é obrigado a informar; os demais, se quiserem.
  const horarioObrigatorio = !estatutario && contrato.tpRegJor === '1';
  return {
    celetista: !estatutario,
    estatutario,
    regimeProprio: estatutario && tpRegPrev === '2',
    aprendiz: codCateg === '103',
    temporario: codCateg === '106',
    horarioObrigatorio,
    horario: horarioObrigatorio || incluiHorario,
  };
}

// Só o que está na tela vai no payload: o gerador recusa grupo de outro regime ou categoria.
export function montarPayload(form) {
  const v = camposVisiveis(form);
  const { codCateg, contrato: c } = form;

  const contrato = {
    cargo: limparVazios(c.cargo),
    funcao: form.incluiFuncao ? limparVazios(c.funcao) : undefined,
    acumulavel: c.acumulavel,
    localTrabalho: montarLocal(c.localTrabalho, { codCateg }),
    horContratual: v.horario ? montarHorario(c.horContratual) : undefined,
    alvaraJudicial: soDigitos(c.alvaraJudicial),
    observacoesContrato: montarObservacoes(c.observacoesContrato),
  };
  if (v.celetista) {
    Object.assign(contrato, {
      tpRegJor: c.tpRegJor,
      natAtividade: c.natAtividade,
      dtBase: c.dtBase,
      cnpjSindCategProf: c.cnpjSindCategProf,
      remuneracao: limparVazios(c.remuneracao),
      duracao: montarDuracao(c.duracao),
    });
  }
  if (v.regimeProprio) contrato.estatutario = limparVazios(c.estatutario);
  if (v.aprendiz) contrato.aprendiz = montarAprendiz(c.aprendiz);
  if (v.temporario) contrato.justificativaProrrogacao = c.justificativaProrrogacao.trim();

  return {
    ...montarVinculo(form),
    ...limparVazios({
      codCateg,
      tpRegTrab: regimeDaCategoria(codCateg),
      tpRegPrev: form.tpRegPrev,
      dataAdmissao: form.dataAdmissao,
      dataAlteracao: form.dataAlteracao,
      dataEfeitos: form.dataEfeitos,
      descricaoAlteracao: form.descricaoAlteracao.trim(),
    }),
    contrato: limparVazios(contrato),
  };
}

export function validarFormulario(form) {
  const erros = {};
  const erro = (caminho, mensagem) => {
    erros[rotulo(caminho)] ??= mensagem;
  };
  const { exigir } = criarRegras(erro);
  const v = camposVisiveis(form);
  const { codCateg, contrato: c } = form;

  validarVinculo(form, erro, { comCategoria: true });
  if (codCateg && !CATEGORIAS_S2200.some((categoria) => categoria.value === codCateg)) {
    erro('codCateg', 'Categoria não aceita neste evento.');
  }
  validarRegimePrevidenciario(form, erro);
  const alteracao = validarDatas(form, erro);
  if (form.descricaoAlteracao.trim().length > 150) erro('descricaoAlteracao', 'Máximo de 150 caracteres.');

  // Servidor em cargo em comissão pode informar só a função.
  const soFuncao = v.estatutario && form.incluiFuncao && !limparVazios(c.cargo);
  if (!soFuncao) validarCargo(c.cargo, erro);
  if (form.incluiFuncao) validarFuncao(c.funcao, erro);

  if (v.celetista) {
    validarCeletista(c, erro, { codCateg });
    validarRemuneracao(c.remuneracao, erro);
    validarDuracao(c.duracao, erro);
    if (v.aprendiz) {
      validarAprendiz(c.aprendiz, erro);
      if (c.duracao.tpContr !== '2') erro('duracao.tpContr', 'O contrato de aprendiz é por prazo determinado (2).');
    }
    if (c.justificativaProrrogacao.trim().length > 999) {
      erro('justificativaProrrogacao', 'Máximo de 999 caracteres.');
    }
  }
  if (v.regimeProprio) {
    for (const campo of Object.keys(c.estatutario)) exigir(`estatutario.${campo}`, c.estatutario[campo]);
  }
  validarLocal(c.localTrabalho, erro, { codCateg });
  if (v.horario) validarHorario(c.horContratual, erro, { codCateg, data: alteracao });
  if (c.alvaraJudicial && soDigitos(c.alvaraJudicial).length !== 20) {
    erro('alvaraJudicial', 'O número do processo tem 20 dígitos.');
  }
  return erros;
}

function validarRegimePrevidenciario({ codCateg, tpRegPrev }, erro) {
  if (!tpRegPrev) erro('tpRegPrev', 'Escolha o regime.');
  else if (codCateg === '104' && tpRegPrev !== '1') {
    erro('tpRegPrev', 'Empregado doméstico é sempre do Regime Geral (1).');
  } else if (regimeDaCategoria(codCateg) === '1' && codCateg && ['2', '4'].includes(tpRegPrev)) {
    erro('tpRegPrev', `A categoria ${codCateg} não aceita este regime.`);
  }
}

/** Devolve a data da alteração em ISO. */
function validarDatas(form, erro) {
  const admissao = validarData(form.dataAdmissao, 'dataAdmissao', erro);
  const alteracao = validarData(form.dataAlteracao, 'dataAlteracao', erro);
  const efeitos = validarData(form.dataEfeitos, 'dataEfeitos', erro, { obrigatoria: false });
  const { tpContr, dataTermino } = form.contrato.duracao;
  const termino = regimeDaCategoria(form.codCateg) === '1' && tpContr !== '1'
    ? validarData(dataTermino, 'duracao.dataTermino', erro, { obrigatoria: tpContr === '2' })
    : '';

  if (alteracao > hojeIso(180)) erro('dataAlteracao', 'No máximo 180 dias no futuro.');
  for (const [campo, data] of [
    ['dataAlteracao', alteracao],
    ['dataEfeitos', efeitos],
    ['duracao.dataTermino', termino],
  ]) {
    if (data && data < admissao) erro(campo, 'Não pode ser antes da admissão.');
  }
  return alteracao;
}
