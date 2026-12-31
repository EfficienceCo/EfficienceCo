// Empregador e vínculo: iguais em todos os eventos de quem já foi admitido. Sem React.
import {
  CATEGORIAS_ESTATUTARIAS,
  dataParaIso,
  soDigitos,
  validarCpf,
} from '../../../../../lib/esocial-tabelas.js';

export const ROTULOS_VINCULO = {
  tpInsc: 'Empregador — tipo de inscrição',
  nrInsc: 'Empregador — número de inscrição',
  cpf: 'CPF do funcionário',
  matricula: 'Matrícula',
  codCateg: 'Categoria do trabalhador',
};

export const VINCULO_INICIAL = { tpInsc: '1', nrInsc: '', cpf: '', matricula: '', codCateg: '' };

// Status em que o S-2200 já passou pela aprovação e não foi recusado pelo governo.
const STATUS_VALIDOS = new Set(['aprovado', 'transmitindo', 'transmitido', 'aceito']);

/** Resumo do S-2200 aprovado mais recente. O cadastro não guarda matrícula nem empregador. */
export function escolherAdmissao(eventos) {
  return (
    eventos
      .filter((e) => e.tipo_evento === 'S-2200' && STATUS_VALIDOS.has(e.status))
      .sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)))[0] || null
  );
}

/** Campos do vínculo conhecidos pelo cadastro e pelo S-2200 aprovado (ambos podem faltar). */
export function lerVinculo(funcionario, admissao) {
  const dados = admissao?.dados_formulario;
  const a = dados?.dadosAdmissao;
  return {
    cpf: funcionario?.cpf || dados?.funcionario?.cpf || '',
    tpInsc: a?.empregador?.tpInsc ? String(a.empregador.tpInsc) : '',
    nrInsc: a?.empregador?.nrInsc || '',
    matricula: a?.matricula || '',
    codCateg: a?.codCateg ? String(a.codCateg) : '',
  };
}

/** Completa só o que está vazio: a resposta pode chegar depois de a pessoa começar a digitar. */
export function completarVazios(form, valores) {
  const saida = { ...form };
  // Tipo e número vão juntos: o tipo já nasce preenchido com CNPJ.
  if (!form.nrInsc && valores.nrInsc && valores.tpInsc) saida.tpInsc = valores.tpInsc;
  for (const [campo, valor] of Object.entries(valores)) {
    if (campo !== 'tpInsc' && valor && !form[campo]) saida[campo] = valor;
  }
  return saida;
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

  if (!form.matricula.trim()) erro('matricula', 'Obrigatória: a mesma informada na admissão.');
  else if (form.matricula.trim().length > 30) erro('matricula', 'Máximo de 30 caracteres.');

  if (comCategoria && !form.codCateg) erro('codCateg', 'Escolha a categoria.');
}

export function montarVinculo(form) {
  return {
    empregador: { tpInsc: form.tpInsc, nrInsc: soDigitos(form.nrInsc) },
    cpf: soDigitos(form.cpf),
    matricula: form.matricula.trim(),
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
