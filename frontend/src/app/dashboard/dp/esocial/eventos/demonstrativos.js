// Demonstrativos de valores: iguais no desligamento (S-2299) e na remuneração (S-1200). Um
// demonstrativo tem estabelecimentos, e cada um tem rubricas. No S-1200 há mais um nível, a
// remuneração por matrícula. Sem React.
import { parseValorMonetario, soDigitos, validarCnpj } from '../../../../../lib/esocial-tabelas.js';
import { limparVazios } from './limpar-vazios.js';

export const RUBRICA_VAZIA = { codigo: '', tabela: '', quantidade: '', fator: '', valor: '', indApurIR: '0' };
export const ESTABELECIMENTO_VAZIO = { tpInsc: '1', nrInsc: '', codLotacao: '' };

/** As rubricas de um evento costumam ser todas da mesma tabela. */
export const novaRubrica = (rubricas) => ({ ...RUBRICA_VAZIA, tabela: rubricas.at(-1)?.tabela ?? '' });

/** "FOLHA", "FOLHA-2"...: o identificador não se repete no evento. */
export function novoIdentificador(demonstrativos, base) {
  const usados = new Set(demonstrativos.map((dm) => dm.ideDmDev.trim()));
  let numero = demonstrativos.length + 1;
  while (usados.has(`${base}-${numero}`)) numero += 1;
  return `${base}-${numero}`;
}

const GRUPOS = {
  demonstrativos: 'Demonstrativo',
  estabelecimentos: 'Estabelecimento',
  remuneracoes: 'Remuneração',
  rubricas: 'Rubrica',
};

const CAMPOS = {
  ideDmDev: 'identificador',
  codCateg: 'categoria do trabalhador',
  tpInsc: 'tipo de inscrição',
  nrInsc: 'número de inscrição',
  codLotacao: 'código da lotação',
  qtdDiasAvulso: 'dias trabalhados pelo avulso',
  matricula: 'matrícula',
  indSimples: 'contribuição no Simples Nacional',
  grauExp: 'grau de exposição a agentes nocivos',
  codigo: 'código',
  tabela: 'tabela',
  quantidade: 'quantidade',
  fator: 'fator',
  valor: 'valor',
  indApurIR: 'apuração do IR',
  'infoComplCont.codCBO': 'CBO',
  'infoComplCont.natAtividade': 'natureza da atividade',
  'infoComplCont.qtdDiasTrab': 'dias trabalhados',
};

/** "demonstrativos.0.estabelecimentos.1.rubricas.2.valor" → "Demonstrativo 1 — ... — valor". */
export function rotuloDoDemonstrativo(caminho) {
  const [, niveis, campo] = /^((?:[a-z]+\.\d+\.)*)(.+)$/.exec(caminho) ?? [];
  if (!niveis) return undefined;
  const partes = niveis.slice(0, -1).split('.');
  const nomes = [];
  for (let i = 0; i < partes.length; i += 2) nomes.push(`${GRUPOS[partes[i]]} ${Number(partes[i + 1]) + 1}`);
  return [...nomes, CAMPOS[campo] ?? campo].join(' — ');
}

/** Caminho do 422 do gerador ("demonstrativos[0].rubricas[1]") no formato da tela. */
export const comIndices = (caminho) => caminho.replace(/\[(\d+)\]/g, '.$1');

/** O gerador exige e só aceita `indApurIR` desde 07/2021 (mensal) ou 2021 (anual). */
export const temApuracaoIR = (periodo) =>
  !periodo || periodo >= (periodo.length === 4 ? '2021' : '2021-07');

function validarTexto(caminho, valor, maximo, erro) {
  const texto = valor.trim();
  if (!texto) erro(caminho, 'Obrigatório.');
  else if (texto.length > maximo) erro(caminho, `Máximo de ${maximo} caracteres.`);
  else if (/[^\x20-\x7e\xa1-\xff]/.test(texto)) erro(caminho, 'Tem um caractere que o eSocial não aceita.');
}

/** Número positivo com até duas casas. */
export function validarPositivo(caminho, valor, erro, { maximo = 999999999999.99, obrigatorio = true } = {}) {
  if (!valor.trim()) {
    if (obrigatorio) erro(caminho, 'Obrigatório.');
    return;
  }
  const numero = parseValorMonetario(valor);
  if (!Number.isFinite(numero) || /,\d{3,}$/.test(valor.trim())) {
    erro(caminho, 'Use um número com até duas casas (ex.: 1.250,50).');
  } else if (numero <= 0) erro(caminho, 'Deve ser maior que zero.');
  else if (numero > maximo) erro(caminho, `No máximo ${String(maximo).replace('.', ',')}.`);
}

/** Dias de 0 a 31, em campo opcional ou obrigatório. */
export function validarDias(caminho, valor, erro, { obrigatorio = false } = {}) {
  if (!valor && !obrigatorio) return;
  if (!/^\d{1,2}$/.test(valor) || Number(valor) > 31) erro(caminho, 'Informe de 0 a 31.');
}

export function validarIdentificadores(demonstrativos, erro) {
  const ids = demonstrativos.map((dm) => dm.ideDmDev.trim());
  ids.forEach((id, i) => {
    validarTexto(`demonstrativos.${i}.ideDmDev`, id, 30, erro);
    if (ids.indexOf(id) !== i) erro(`demonstrativos.${i}.ideDmDev`, 'Já está em outro demonstrativo.');
  });
}

export function validarEstabelecimento({ tpInsc, nrInsc, codLotacao }, base, erro) {
  if (!tpInsc) erro(`${base}.tpInsc`, 'Escolha o tipo.');
  if (!nrInsc) erro(`${base}.nrInsc`, 'Obrigatório.');
  else if (tpInsc === '1' && !validarCnpj(nrInsc)) erro(`${base}.nrInsc`, 'CNPJ inválido.');
  else if (tpInsc !== '1' && soDigitos(nrInsc).length !== 12) erro(`${base}.nrInsc`, 'Informe 12 dígitos.');
  validarTexto(`${base}.codLotacao`, codLotacao, 30, erro);
}

export function validarRubricas(rubricas, base, erro, { comApuracaoIR }) {
  rubricas.forEach((r, i) => {
    const caminho = `${base}.rubricas.${i}`;
    validarTexto(`${caminho}.codigo`, r.codigo, 30, erro);
    validarTexto(`${caminho}.tabela`, r.tabela, 8, erro);
    validarPositivo(`${caminho}.quantidade`, r.quantidade, erro, { maximo: 9999999999.99, obrigatorio: false });
    validarPositivo(`${caminho}.fator`, r.fator, erro, { maximo: 999.99, obrigatorio: false });
    validarPositivo(`${caminho}.valor`, r.valor, erro);
    if (comApuracaoIR && !r.indApurIR) erro(`${caminho}.indApurIR`, 'Escolha uma opção.');
  });
}

export const montarEstabelecimento = ({ tpInsc, nrInsc, codLotacao }) => ({
  tpInsc,
  nrInsc: soDigitos(nrInsc),
  codLotacao: codLotacao.trim(),
});

export function montarRubricas(rubricas, { comApuracaoIR }) {
  return rubricas.map((r) =>
    limparVazios({
      codigo: r.codigo.trim(),
      tabela: r.tabela.trim(),
      quantidade: r.quantidade.trim(),
      fator: r.fator.trim(),
      valor: r.valor.trim(),
      indApurIR: comApuracaoIR ? r.indApurIR : '',
    }),
  );
}
