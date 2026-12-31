// S-2230 (afastamento temporário): valores iniciais, validação e payload. Espelha
// gerarXmlS2230 (backend/src/utils/esocial-xml.util.js). Sem React.
import {
  MOTIVOS_AFASTAMENTO,
  dataParaCampo,
  hojeIso,
  soDigitos,
  validarCnpj,
} from '../../../../../lib/esocial-tabelas.js';
import { limparVazios } from './limpar-vazios.js';
import {
  ROTULOS_VINCULO,
  VINCULO_INICIAL,
  montarVinculo,
  regimeDaCategoria,
  validarData,
  validarVinculo,
} from './vinculo.js';

export { FONTES_DO_VINCULO as FONTES, preencherVinculo as preencher } from './vinculo.js';

export const TIPO_INFORMACAO = [
  { value: 'inicio', label: 'Início do afastamento' },
  { value: 'termino', label: 'Término de um afastamento já informado' },
  { value: 'ambos', label: 'Início e término' },
];

export const ROTULOS = {
  ...ROTULOS_VINCULO,
  tipoInformacao: 'O que informar',
  dataInicio: 'Primeiro dia de afastamento',
  dataFim: 'Último dia de afastamento',
  motivo: 'Motivo do afastamento',
  mesmoMotivo: 'Mesmo motivo de afastamento nos últimos 60 dias',
  tipoAcidenteTransito: 'Acidente de trânsito',
  aquisitivoInicio: 'Início do período aquisitivo',
  aquisitivoFim: 'Fim do período aquisitivo',
  cnpjSindicato: 'CNPJ do sindicato',
  onusSindicato: 'Quem paga a remuneração',
  cnpjMandato: 'CNPJ do órgão do mandato',
  remuneradoPeloCargo: 'Continua recebendo a remuneração do cargo efetivo',
  observacao: 'Observação',
};

// Nome do campo no 422 do gerador → campo do formulário.
const CAMINHOS = {
  'dadosAfastamento.empregador.tpInsc': 'tpInsc',
  'dadosAfastamento.empregador.nrInsc': 'nrInsc',
  'dadosAfastamento.cpf': 'cpf',
  'dadosAfastamento.matricula': 'matricula',
  'dadosAfastamento.afastamento.dataInicio': 'dataInicio',
  'dadosAfastamento.afastamento.motivo': 'motivo',
  'dadosAfastamento.afastamento.observacao': 'observacao',
  'dadosAfastamento.afastamento.periodoAquisitivo': 'aquisitivoInicio',
  'dadosAfastamento.afastamento.periodoAquisitivo.dataInicio': 'aquisitivoInicio',
  'dadosAfastamento.afastamento.mandatoSindical': 'cnpjSindicato',
  'dadosAfastamento.afastamento.mandatoEletivo.remuneradoPeloCargo': 'remuneradoPeloCargo',
};

export const rotuloDoCaminho = (caminho) => ROTULOS[CAMINHOS[caminho]];

// Só férias e a prorrogação da licença-maternidade podem ser informadas antes de começar.
const DIAS_NO_FUTURO = { 15: 60, 18: 120 };
const FERIAS_EXIGEM_PERIODO_DESDE = '2021-07-19';

export function formInicial() {
  return {
    ...VINCULO_INICIAL,
    tipoInformacao: 'inicio',
    dataInicio: '',
    dataFim: '',
    motivo: '',
    mesmoMotivo: '',
    tipoAcidenteTransito: '',
    aquisitivoInicio: '',
    aquisitivoFim: '',
    cnpjSindicato: '',
    onusSindicato: '',
    cnpjMandato: '',
    remuneradoPeloCargo: '',
    observacao: '',
  };
}

function motivoServe(motivo, codCateg) {
  if (!motivo.categorias || !codCateg) return true;
  return motivo.categorias.split(' ').some((c) => c === codCateg || c === `${codCateg[0]}XX`);
}

/** Motivos que a categoria aceita, mais o já escolhido (para o erro dele continuar visível). */
export function motivosDaCategoria(codCateg, escolhido) {
  return MOTIVOS_AFASTAMENTO.filter((m) => m.value === escolhido || motivoServe(m, codCateg));
}

export function camposVisiveis({ tipoInformacao, motivo, codCateg }) {
  const inicio = tipoInformacao !== 'termino';
  return {
    inicio,
    termino: tipoInformacao !== 'inicio',
    doenca: inicio && (motivo === '01' || motivo === '03'),
    ferias: inicio && motivo === '15',
    mandatoSindical: inicio && motivo === '24',
    mandatoEletivo: inicio && motivo === '22',
    remuneradoPeloCargo: inicio && motivo === '22' && codCateg === '301',
  };
}

// Só o que está na tela vai no payload: o gerador recusa campo de outro motivo.
export function montarPayload(form) {
  const v = camposVisiveis(form);
  const afastamento = {};
  if (v.inicio) {
    Object.assign(afastamento, {
      dataInicio: form.dataInicio,
      motivo: form.motivo,
      observacao: form.observacao.trim(),
    });
  }
  if (v.doenca) {
    afastamento.mesmoMotivo = form.mesmoMotivo;
    afastamento.tipoAcidenteTransito = form.tipoAcidenteTransito;
  }
  if (v.ferias) {
    afastamento.periodoAquisitivo = limparVazios({
      dataInicio: form.aquisitivoInicio,
      dataFim: form.aquisitivoFim,
    });
  }
  if (v.mandatoSindical) {
    afastamento.mandatoSindical = { cnpj: soDigitos(form.cnpjSindicato), onus: form.onusSindicato };
  }
  if (v.mandatoEletivo && form.cnpjMandato) {
    afastamento.mandatoEletivo = limparVazios({
      cnpj: soDigitos(form.cnpjMandato),
      remuneradoPeloCargo: v.remuneradoPeloCargo ? form.remuneradoPeloCargo : '',
    });
  }
  if (v.termino) afastamento.dataFim = form.dataFim;

  return {
    ...montarVinculo(form),
    codCateg: form.codCateg,
    tpRegTrab: regimeDaCategoria(form.codCateg),
    afastamento: limparVazios(afastamento),
  };
}

export function validarFormulario(form) {
  const erros = {};
  const erro = (campo, mensagem) => {
    erros[ROTULOS[campo]] ??= mensagem;
  };
  const v = camposVisiveis(form);
  validarVinculo(form, erro, { comCategoria: true });

  let inicio = '';
  if (v.inicio) {
    inicio = validarData(form.dataInicio, 'dataInicio', erro);
    validarMotivo(form, inicio, erro);
    if (form.motivo === '21' && !form.observacao.trim()) {
      erro('observacao', 'Obrigatória para o motivo 21: explique a licença ou suspensão.');
    } else if (form.observacao.trim().length > 255) erro('observacao', 'Máximo de 255 caracteres.');
  }

  if (v.ferias) {
    const exigePeriodo =
      regimeDaCategoria(form.codCateg) === '1' && inicio >= FERIAS_EXIGEM_PERIODO_DESDE;
    const de = validarData(form.aquisitivoInicio, 'aquisitivoInicio', erro, {
      obrigatoria: exigePeriodo || Boolean(form.aquisitivoFim),
    });
    const ate = validarData(form.aquisitivoFim, 'aquisitivoFim', erro, { obrigatoria: false });
    if (de && ate && ate <= de) erro('aquisitivoFim', 'Deve ser depois do início do período.');
  }

  if (v.mandatoSindical) {
    validarCnpjDeTerceiro(form.cnpjSindicato, form, erro);
    if (!form.onusSindicato) erro('onusSindicato', 'Escolha uma opção.');
  }

  if (v.mandatoEletivo) {
    if (form.cnpjMandato && !validarCnpj(form.cnpjMandato)) erro('cnpjMandato', 'CNPJ inválido.');
    if (v.remuneradoPeloCargo) {
      if (form.cnpjMandato && !form.remuneradoPeloCargo) erro('remuneradoPeloCargo', 'Escolha uma opção.');
      if (!form.cnpjMandato && form.remuneradoPeloCargo) erro('cnpjMandato', 'Informe o CNPJ do órgão.');
    }
  }

  if (v.termino) {
    const fim = validarData(form.dataFim, 'dataFim', erro);
    if (fim && inicio && fim < inicio) erro('dataFim', 'Não pode ser antes do primeiro dia.');
    if (fim >= '9999-12-31') erro('dataFim', 'Data inválida.');
  }
  return erros;
}

function validarMotivo(form, inicio, erro) {
  const motivo = MOTIVOS_AFASTAMENTO.find((m) => m.value === form.motivo);
  if (!motivo) {
    erro('motivo', 'Escolha o motivo.');
    return;
  }
  if (!motivoServe(motivo, form.codCateg)) {
    erro('motivo', `O motivo ${motivo.value} não vale para a categoria ${form.codCateg}.`);
  }
  if (inicio && inicio < (motivo.inicio ?? '2014-01-01')) {
    erro('dataInicio', `O motivo ${motivo.value} só vale a partir de ${dataParaCampo(motivo.inicio ?? '2014-01-01')}.`);
  }
  const dias = DIAS_NO_FUTURO[motivo.value] ?? 0;
  if (inicio > hojeIso(dias)) {
    erro(
      'dataInicio',
      dias
        ? `Para este motivo, no máximo ${dias} dias no futuro.`
        : 'Não pode ser no futuro: só férias e prorrogação da licença-maternidade podem.',
    );
  }
}

function validarCnpjDeTerceiro(cnpj, form, erro) {
  if (!validarCnpj(cnpj)) {
    erro('cnpjSindicato', cnpj ? 'CNPJ inválido.' : 'Obrigatório.');
    return;
  }
  const raizEmpregador = soDigitos(form.nrInsc).slice(0, 8);
  if (form.tpInsc === '1' && raizEmpregador.length === 8 && soDigitos(cnpj).startsWith(raizEmpregador)) {
    erro('cnpjSindicato', 'Não pode ser o CNPJ do próprio empregador.');
  }
}
