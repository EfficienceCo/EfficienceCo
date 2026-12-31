// S-2298 (reintegração): valores iniciais, validação e payload. Espelha gerarXmlS2298
// (backend/src/utils/esocial-xml.util.js). Sem React.
import { dataParaCampo, hojeIso, soDigitos } from '../../../../../lib/esocial-tabelas.js';
import { limparVazios } from './limpar-vazios.js';
import {
  ROTULOS_VINCULO,
  VINCULO_INICIAL,
  montarVinculo,
  preencherVinculo,
  validarData,
  validarVinculo,
} from './vinculo.js';

export { FONTES_DO_VINCULO as FONTES } from './vinculo.js';

export const ROTULOS = {
  ...ROTULOS_VINCULO,
  tpReint: 'Tipo de reintegração',
  numeroProcesso: 'Número do processo judicial',
  leiAnistia: 'Lei de anistia (número e ano)',
  dataDesligamento: 'Data do desligamento',
  dataRetorno: 'Data do retorno ao trabalho',
  dataEfeito: 'Início dos efeitos financeiros',
};

// Nome do campo no 422 do gerador → campo do formulário.
const CAMINHOS = {
  'dadosReintegracao.empregador.tpInsc': 'tpInsc',
  'dadosReintegracao.empregador.nrInsc': 'nrInsc',
  'dadosReintegracao.cpf': 'cpf',
  'dadosReintegracao.matricula': 'matricula',
  'dadosReintegracao.tpReint': 'tpReint',
  'dadosReintegracao.numeroProcesso': 'numeroProcesso',
  'dadosReintegracao.leiAnistia': 'leiAnistia',
  'dadosReintegracao.dataDesligamento': 'dataDesligamento',
  'dadosReintegracao.dataRetorno': 'dataRetorno',
  'dadosReintegracao.dataEfeito': 'dataEfeito',
};

export const rotuloDoCaminho = (caminho) => ROTULOS[CAMINHOS[caminho]];

export function formInicial() {
  return {
    ...VINCULO_INICIAL,
    tpReint: '',
    numeroProcesso: '',
    leiAnistia: '',
    dataDesligamento: '',
    dataRetorno: '',
    dataEfeito: '',
  };
}

export function preencher(fontes) {
  return {
    ...preencherVinculo(fontes),
    dataDesligamento: dataParaCampo(fontes.funcionario?.data_desligamento),
  };
}

export function montarPayload(form) {
  return {
    ...montarVinculo(form),
    ...limparVazios({
      tpReint: form.tpReint,
      numeroProcesso: form.tpReint === '1' ? soDigitos(form.numeroProcesso) : '',
      leiAnistia: form.tpReint === '2' ? form.leiAnistia.trim() : '',
      dataDesligamento: form.dataDesligamento,
      dataRetorno: form.dataRetorno,
      dataEfeito: form.dataEfeito,
    }),
  };
}

export function validarFormulario(form) {
  const erros = {};
  const erro = (campo, mensagem) => {
    erros[ROTULOS[campo]] ??= mensagem;
  };
  validarVinculo(form, erro);

  if (!form.tpReint) erro('tpReint', 'Escolha o tipo.');
  if (form.tpReint === '1' && soDigitos(form.numeroProcesso).length !== 20) {
    erro('numeroProcesso', 'O número do processo tem 20 dígitos.');
  }
  if (form.tpReint === '2' && !/^[A-Za-z0-9]{5,13}$/.test(form.leiAnistia.trim())) {
    erro('leiAnistia', 'De 5 a 13 letras ou números, sem pontuação (ex.: 88781994).');
  }

  const desligamento = validarData(form.dataDesligamento, 'dataDesligamento', erro);
  const retorno = validarData(form.dataRetorno, 'dataRetorno', erro);
  const efeito = validarData(form.dataEfeito, 'dataEfeito', erro);
  if (retorno && desligamento && retorno <= desligamento) {
    erro('dataRetorno', 'Deve ser depois do desligamento.');
  }
  if (retorno > hojeIso(30)) erro('dataRetorno', 'No máximo 30 dias no futuro.');
  if (efeito && desligamento && efeito <= desligamento) {
    erro('dataEfeito', 'Deve ser depois do desligamento.');
  }
  if (efeito && retorno && efeito > retorno) {
    erro('dataEfeito', 'Não pode ser depois da data do retorno.');
  }
  return erros;
}
