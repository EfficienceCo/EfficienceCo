// Preenchimento com a situação atual do funcionário: os eventos aprovados no sistema e, no
// que eles não dizem, o cadastro. Sem React.
import { dataParaCampo } from '../../../../../lib/esocial-tabelas.js';

// Status em que o evento já passou pela aprovação e não foi recusado pelo governo.
const STATUS_VALIDOS = new Set(['aprovado', 'transmitindo', 'transmitido', 'aceito']);

const NOME_DA_FONTE = {
  'S-2200': 'admissao',
  'S-2205': 'cadastral',
  'S-2206': 'contratual',
  'S-2298': 'reintegracao',
  'S-1200': 'remuneracao',
};

/**
 * O evento válido mais recente de cada tipo pedido. As alterações levam o cadastro ou o
 * contrato inteiro, então a última basta. As anteriores à admissão usada não contam.
 */
export function escolherFontes(eventos, tipos) {
  const validos = eventos
    .filter((e) => STATUS_VALIDOS.has(e.status))
    .sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)));
  const admissao = validos.find((e) => e.tipo_evento === 'S-2200');
  return tipos
    .map((tipo) => validos.find((e) => e.tipo_evento === tipo))
    .filter((e) => e && !(admissao && String(e.criado_em) < String(admissao.criado_em)));
}

/** { admissao?, cadastral?, contratual?, reintegracao?, remuneracao? } com os dados de cada evento. */
export function dadosDasFontes(eventos) {
  return Object.fromEntries(eventos.map((e) => [NOME_DA_FONTE[e.tipo_evento], e.dados_formulario]));
}

function textoDoCampo(valor) {
  if (typeof valor === 'boolean') return valor ? 'S' : 'N';
  if (Array.isArray(valor)) return valor.join('\n');
  if (valor === null || typeof valor === 'object') return '';
  return /^\d{4}-\d{2}-\d{2}$/.test(valor) ? dataParaCampo(valor) : String(valor ?? '');
}

/** Os campos de `modelo` presentes em `dados`, no formato dos campos da tela. */
export function valoresDe(modelo, dados) {
  const saida = {};
  for (const [campo, inicial] of Object.entries(modelo)) {
    const valor = dados?.[campo];
    if (valor === undefined) continue;
    saida[campo] = inicial && typeof inicial === 'object' ? valoresDe(inicial, valor) : textoDoCampo(valor);
  }
  return saida;
}

const iguais = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Põe `valores` nos campos que ainda estão como nasceram: a resposta pode chegar depois de a
 * pessoa começar a digitar.
 */
export function mesclar(inicial, atual, valores) {
  const saida = { ...atual };
  for (const campo of Object.keys(inicial)) {
    const valor = valores[campo];
    if (valor === undefined || valor === '') continue;
    if (inicial[campo] && typeof inicial[campo] === 'object' && !Array.isArray(inicial[campo])) {
      saida[campo] = mesclar(inicial[campo], atual[campo], valor);
    } else if (iguais(atual[campo], inicial[campo])) saida[campo] = valor;
  }
  // Tipo e número de inscrição só fazem sentido juntos.
  if (atual.nrInsc !== inicial.nrInsc || atual.tpInsc !== inicial.tpInsc) {
    saida.tpInsc = atual.tpInsc;
    saida.nrInsc = atual.nrInsc;
  }
  return saida;
}
