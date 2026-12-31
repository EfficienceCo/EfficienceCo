// Empregador e vínculo: iguais em todos os eventos de quem já foi admitido. Sem React.
import {
  CATEGORIAS_ESTATUTARIAS,
  dataParaIso,
  soDigitos,
  validarCpf,
} from '../../../../../lib/esocial-tabelas.js';
import { valoresDe } from './preenchimento.js';

export const ROTULOS_VINCULO = {
  tpInsc: 'Empregador — tipo de inscrição',
  nrInsc: 'Empregador — número de inscrição',
  cpf: 'CPF do funcionário',
  matricula: 'Matrícula',
  codCateg: 'Categoria do trabalhador',
  tpRegPrev: 'Regime previdenciário',
};

export const VINCULO_INICIAL = { tpInsc: '1', nrInsc: '', cpf: '', matricula: '', codCateg: '' };

// De onde vem o vínculo: o S-2206 pode ter mudado a categoria informada na admissão.
export const FONTES_DO_VINCULO = ['S-2200', 'S-2206'];

/** O cadastro não guarda matrícula nem empregador: eles só existem nos eventos. */
export function preencherVinculo({ funcionario, admissao, cadastral, contratual }) {
  const vinculo = contratual ?? admissao?.dadosAdmissao ?? cadastral;
  return {
    cpf: funcionario?.cpf ?? '',
    ...valoresDe({ tpInsc: '', nrInsc: '' }, vinculo?.empregador),
    ...valoresDe({ matricula: '', codCateg: '' }, vinculo),
  };
}

/** `erro(campo, mensagem)` registra o erro no rótulo do campo. */
export function validarVinculo(form, erro, { comCategoria = false } = {}) {
  const digitos = soDigitos(form.nrInsc).length;
  if (!digitos) erro('nrInsc', 'Obrigatório.');
  else if (form.tpInsc === '1' && digitos !== 14 && digitos !== 8) {
    erro('nrInsc', 'O CNPJ tem 14 dígitos (ou 8, só a raiz).');
  } else if (form.tpInsc === '2' && !validarCpf(form.nrInsc)) erro('nrInsc', 'CPF inválido.');
  if (!['1', '2'].includes(form.tpInsc)) erro('tpInsc', 'Escolha CNPJ ou CPF.');

  if (!form.cpf) erro('cpf', 'Obrigatório.');
  else if (!validarCpf(form.cpf)) erro('cpf', 'CPF inválido.');

  // O S-2205 é da pessoa, não do contrato: não tem matrícula.
  if (form.matricula !== undefined) {
    const matricula = form.matricula.trim();
    if (!matricula) erro('matricula', 'Obrigatória: a mesma informada na admissão.');
    else if (matricula.length > 30) erro('matricula', 'Máximo de 30 caracteres.');
  }

  if (comCategoria && !form.codCateg) erro('codCateg', 'Escolha a categoria.');
}

export function montarVinculo(form) {
  return {
    empregador: { tpInsc: form.tpInsc, nrInsc: soDigitos(form.nrInsc) },
    cpf: soDigitos(form.cpf),
    ...(form.matricula === undefined ? {} : { matricula: form.matricula.trim() }),
  };
}

export const regimeDaCategoria = (codCateg) => (CATEGORIAS_ESTATUTARIAS.has(codCateg) ? '2' : '1');

/** Erro de data obrigatória ou inválida; devolve a data em ISO quando está certa. */
export function validarData(valor, campo, erro, { obrigatoria = true } = {}) {
  if (!valor) {
    if (obrigatoria) erro(campo, 'Obrigatória (dd/mm/aaaa).');
    return '';
  }
  const iso = dataParaIso(valor);
  if (!iso) erro(campo, 'Data inválida. Use dd/mm/aaaa.');
  return iso;
}

export function validarRegimePrevidenciario({ codCateg, tpRegPrev }, erro) {
  if (!tpRegPrev) erro('tpRegPrev', 'Escolha o regime.');
  else if (codCateg === '104' && tpRegPrev !== '1') {
    erro('tpRegPrev', 'Empregado doméstico é sempre do Regime Geral (1).');
  } else if (regimeDaCategoria(codCateg) === '1' && codCateg && ['2', '4'].includes(tpRegPrev)) {
    erro('tpRegPrev', `A categoria ${codCateg} não aceita este regime.`);
  }
}

/** Mesma raiz de CNPJ (`tpInsc` 1) ou mesmo CPF (2) do empregador do formulário. */
export function ehDoEmpregador(numero, tpInsc, form) {
  if (tpInsc !== form.tpInsc) return false;
  const [outro, empregador] = [numero, form.nrInsc].map(soDigitos);
  return tpInsc === '1'
    ? empregador.length >= 8 && outro.slice(0, 8) === empregador.slice(0, 8)
    : outro === empregador;
}
