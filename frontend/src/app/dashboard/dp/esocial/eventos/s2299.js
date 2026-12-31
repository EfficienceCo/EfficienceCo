// S-2299 (desligamento): valores iniciais, validação e payload. Espelha gerarXmlS2299
// (backend/src/utils/esocial-xml.util.js). Sem React.
import {
  MOTIVOS_DESLIGAMENTO,
  dataParaCampo,
  dataParaIso,
  hojeIso,
  motivoServe,
  soDigitos,
  validarCnpj,
  validarCpf,
} from '../../../../../lib/esocial-tabelas.js';
import { montarObservacoes } from './blocos.js';
import {
  ESTABELECIMENTO_VAZIO,
  RUBRICA_VAZIA,
  comIndices,
  montarEstabelecimento,
  montarRubricas,
  rotuloDoDemonstrativo,
  temApuracaoIR,
  validarEstabelecimento,
  validarIdentificadores,
  validarPositivo,
  validarRubricas,
} from './demonstrativos.js';
import {
  INTERMITENTE_INICIAL,
  montarIntermitente,
  rotuloDoIntermitente,
  validarIntermitente,
} from './intermitente.js';
import { limparVazios } from './limpar-vazios.js';
import { valoresDe } from './preenchimento.js';
import {
  FONTES_DO_VINCULO,
  ROTULOS_VINCULO,
  VINCULO_INICIAL,
  ehDoEmpregador,
  montarVinculo,
  preencherVinculo,
  regimeDaCategoria,
  validarData,
  validarRegimePrevidenciario,
  validarVinculo,
} from './vinculo.js';

// A reintegração diz desde quando vale um novo desligamento.
export const FONTES = [...FONTES_DO_VINCULO, 'S-2298'];

const ROTULOS = {
  ...ROTULOS_VINCULO,
  motivo: 'Motivo do desligamento',
  data: 'Data do desligamento',
  dataAvisoPrevio: 'Data do aviso prévio',
  indPagtoAPI: 'Aviso prévio indenizado pago pelo empregador',
  dataProjFimAPI: 'Fim projetado do aviso prévio indenizado',
  pensaoTipo: 'Pensão alimentícia sobre o FGTS',
  pensaoPercentual: 'Percentual da pensão',
  pensaoValor: 'Valor da pensão',
  nrProcTrab: 'Número do processo trabalhista',
  indPDV: 'Adesão a programa de demissão voluntária (PDV)',
  sucessoraTpInsc: 'Sucessora — tipo de inscrição',
  sucessoraNrInsc: 'Sucessora — número de inscrição',
  substitutoCpf: 'CPF do novo empregador doméstico',
  substitutoNascimento: 'Data de nascimento do novo empregador doméstico',
  novoCpf: 'Novo CPF do trabalhador',
  indRemun: 'Situação da remuneração após o desligamento',
  dataFimRemun: 'Último dia da remuneração após o desligamento',
  observacoes: 'Observações do desligamento',
};

export const rotulo = (caminho) =>
  ROTULOS[caminho] ?? rotuloDoIntermitente(caminho) ?? rotuloDoDemonstrativo(caminho);

// Nome do campo no 422 do gerador → campo do formulário, quando são diferentes.
const CAMINHOS = {
  pensaoAlimenticia: 'pensaoTipo',
  'pensaoAlimenticia.tipo': 'pensaoTipo',
  'pensaoAlimenticia.percentual': 'pensaoPercentual',
  'pensaoAlimenticia.valor': 'pensaoValor',
  sucessaoVinc: 'sucessoraNrInsc',
  'sucessaoVinc.tpInsc': 'sucessoraTpInsc',
  'sucessaoVinc.nrInsc': 'sucessoraNrInsc',
  transfTit: 'substitutoCpf',
  'transfTit.cpfSubstituto': 'substitutoCpf',
  'transfTit.dataNascimento': 'substitutoNascimento',
  mudancaCPF: 'novoCpf',
  'mudancaCPF.novoCPF': 'novoCpf',
  'remunAposDeslig.indRemun': 'indRemun',
  'remunAposDeslig.dataFim': 'dataFimRemun',
};

export function rotuloDoCaminho(caminho) {
  const campo = comIndices(caminho).replace(
    /^dadosDesligamento\.((empregador|desligamento|verbasRescisorias)\.)?/,
    '',
  );
  return rotulo(CAMINHOS[campo] ?? campo);
}

export const novoEstabelecimento = () => ({ ...ESTABELECIMENTO_VAZIO, grauExp: '', rubricas: [RUBRICA_VAZIA] });
export const novoDemonstrativo = (ideDmDev = 'RESCISAO') => ({
  ideDmDev,
  estabelecimentos: [novoEstabelecimento()],
});

export function formInicial() {
  return {
    ...VINCULO_INICIAL,
    tpRegPrev: '1',
    motivo: '',
    data: '',
    dataAvisoPrevio: '',
    indPagtoAPI: '',
    dataProjFimAPI: '',
    pensaoTipo: '',
    pensaoPercentual: '',
    pensaoValor: '',
    nrProcTrab: '',
    indPDV: '',
    sucessoraTpInsc: '1',
    sucessoraNrInsc: '',
    substitutoCpf: '',
    substitutoNascimento: '',
    novoCpf: '',
    incluiRemunApos: false,
    indRemun: '',
    dataFimRemun: '',
    observacoes: '',
    intermitente: INTERMITENTE_INICIAL,
    incluiVerbas: true,
    demonstrativos: [novoDemonstrativo()],
    // Só para conferir as datas: vêm da admissão e da última reintegração.
    admissaoEm: '',
    retornoEm: '',
  };
}

export function preencher(fontes) {
  const { funcionario, admissao, contratual, reintegracao } = fontes;
  const contrato = contratual ?? admissao?.dadosAdmissao;
  const local = contratual?.contrato?.localTrabalho ?? admissao?.dadosAdmissao?.localTrabalho;
  const retorno = dataParaIso(reintegracao?.dataRetorno);
  const desligadoEm = String(funcionario?.data_desligamento ?? '').slice(0, 10);

  return {
    ...preencherVinculo(fontes),
    ...valoresDe({ tpRegPrev: '' }, contrato),
    // O cadastro mantém o desligamento antigo depois da reintegração.
    data: desligadoEm > retorno ? dataParaCampo(desligadoEm) : '',
    admissaoEm: dataParaIso(contrato?.dataAdmissao ?? funcionario?.data_admissao),
    retornoEm: retorno,
    demonstrativos: local?.nrInsc
      ? [{
          ...novoDemonstrativo(),
          estabelecimentos: [{ ...novoEstabelecimento(), tpInsc: String(local.tpInsc), nrInsc: String(local.nrInsc) }],
        }]
      : undefined,
  };
}

const MOTIVOS_COM_SUCESSORA = new Set(['11', '12', '13', '29', '37', '43']);
const MOTIVOS_SEM_VERBAS = new Set(['11', '12', '13', '25', '29', '30', '34', '36', '43', '44']);
const MOTIVOS_SEM_PDV = new Set(['10', '11', '12', '13', '29', '30', '34', '36', '37', '40', '43', '44']);

/** Motivos que a categoria aceita, mais o já escolhido (para o erro dele continuar visível). */
export function motivosDaCategoria(codCateg, escolhido) {
  return MOTIVOS_DESLIGAMENTO.filter((m) => m.value === escolhido || motivoServe(m, codCateg));
}

export function camposVisiveis({ codCateg, tpRegPrev, motivo, indPagtoAPI, pensaoTipo, incluiVerbas, data }) {
  const celetista = regimeDaCategoria(codCateg) === '1';
  const podeTerVerbas = celetista && !MOTIVOS_SEM_VERBAS.has(motivo);
  return {
    projecaoAviso: indPagtoAPI === 'S',
    pensao: celetista,
    pensaoPercentual: celetista && ['1', '3'].includes(pensaoTipo),
    pensaoValor: celetista && ['2', '3'].includes(pensaoTipo),
    pdv: !MOTIVOS_SEM_PDV.has(motivo),
    sucessora: MOTIVOS_COM_SUCESSORA.has(motivo),
    substituto: motivo === '34',
    novoCpf: motivo === '36',
    intermitente: codCateg === '111',
    podeTerVerbas,
    verbas: podeTerVerbas && incluiVerbas,
    grauExposicao: tpRegPrev === '1',
    apuracaoIR: temApuracaoIR(dataParaIso(data).slice(0, 7)),
  };
}

// Só o que está na tela vai no payload: o gerador recusa grupo de outro motivo ou regime.
export function montarPayload(form) {
  const v = camposVisiveis(form);
  const desligamento = {
    motivo: form.motivo,
    data: form.data,
    dataAvisoPrevio: form.dataAvisoPrevio,
    indPagtoAPI: form.indPagtoAPI,
    dataProjFimAPI: v.projecaoAviso ? form.dataProjFimAPI : '',
    nrProcTrab: soDigitos(form.nrProcTrab),
    indPDV: v.pdv && form.indPDV === 'S' ? 'S' : '',
    observacoes: montarObservacoes(form.observacoes),
  };
  if (v.pensao) {
    desligamento.pensaoAlimenticia = limparVazios({
      tipo: form.pensaoTipo,
      percentual: v.pensaoPercentual ? form.pensaoPercentual.trim() : '',
      valor: v.pensaoValor ? form.pensaoValor.trim() : '',
    });
  }
  if (v.sucessora) {
    desligamento.sucessaoVinc = { tpInsc: form.sucessoraTpInsc, nrInsc: soDigitos(form.sucessoraNrInsc) };
  }
  if (v.substituto) {
    desligamento.transfTit = {
      cpfSubstituto: soDigitos(form.substitutoCpf),
      dataNascimento: form.substitutoNascimento,
    };
  }
  if (v.novoCpf) desligamento.mudancaCPF = { novoCPF: soDigitos(form.novoCpf) };
  if (form.incluiRemunApos) {
    desligamento.remunAposDeslig = limparVazios({ indRemun: form.indRemun, dataFim: form.dataFimRemun });
  }

  return {
    ...montarVinculo(form),
    codCateg: form.codCateg,
    tpRegTrab: regimeDaCategoria(form.codCateg),
    tpRegPrev: form.tpRegPrev,
    desligamento: limparVazios(desligamento),
    ...(v.intermitente ? { infoInterm: montarIntermitente(form) } : {}),
    ...(v.verbas ? { verbasRescisorias: { demonstrativos: montarVerbas(form, v) } } : {}),
  };
}

const montarVerbas = ({ demonstrativos }, v) =>
  demonstrativos.map((dm) => ({
    ideDmDev: dm.ideDmDev.trim(),
    estabelecimentos: dm.estabelecimentos.map((e) => ({
      ...montarEstabelecimento(e),
      ...(v.grauExposicao ? { grauExp: e.grauExp } : {}),
      rubricas: montarRubricas(e.rubricas, { comApuracaoIR: v.apuracaoIR }),
    })),
  }));

export function validarFormulario(form) {
  const erros = {};
  const erro = (caminho, mensagem) => {
    erros[rotulo(caminho)] ??= mensagem;
  };
  const v = camposVisiveis(form);

  validarVinculo(form, erro, { comCategoria: true });
  validarRegimePrevidenciario(form, erro);
  validarMotivo(form, erro);
  const data = validarDatas(form, v, erro);

  if (v.pensao && !form.pensaoTipo) erro('pensaoTipo', 'Escolha uma opção.');
  if (v.pensaoPercentual) validarPositivo('pensaoPercentual', form.pensaoPercentual, erro, { maximo: 100 });
  if (v.pensaoValor) validarPositivo('pensaoValor', form.pensaoValor, erro);
  if (form.nrProcTrab && soDigitos(form.nrProcTrab).length !== 20) {
    erro('nrProcTrab', 'O número do processo tem 20 dígitos.');
  }
  validarOutraParte(form, v, erro);

  const observacoes = montarObservacoes(form.observacoes) ?? [];
  if (observacoes.length > 99) erro('observacoes', 'No máximo 99 linhas.');
  if (observacoes.some((texto) => texto.length > 255)) erro('observacoes', 'Máximo de 255 caracteres por linha.');

  if (v.intermitente) validarIntermitente(form, erro, { mes: data.slice(0, 7) });
  if (v.verbas) {
    validarIdentificadores(form.demonstrativos, erro);
    form.demonstrativos.forEach((dm, i) =>
      dm.estabelecimentos.forEach((e, j) => {
        const base = `demonstrativos.${i}.estabelecimentos.${j}`;
        validarEstabelecimento(e, base, erro);
        if (v.grauExposicao && !e.grauExp) erro(`${base}.grauExp`, 'Escolha o grau.');
        validarRubricas(e.rubricas, base, erro, { comApuracaoIR: v.apuracaoIR });
      }),
    );
  }
  return erros;
}

function validarMotivo({ motivo, codCateg }, erro) {
  const escolhido = MOTIVOS_DESLIGAMENTO.find((m) => m.value === motivo);
  if (!escolhido) erro('motivo', 'Escolha o motivo.');
  else if (!motivoServe(escolhido, codCateg)) {
    erro('motivo', `O motivo ${motivo} não vale para a categoria ${codCateg}.`);
  }
}

/** Devolve a data do desligamento em ISO. */
function validarDatas(form, v, erro) {
  const { admissaoEm, retornoEm } = form;
  const data = validarData(form.data, 'data', erro);
  if (data > hojeIso(10)) erro('data', 'No máximo 10 dias no futuro.');
  if (data && data < admissaoEm) erro('data', `Não pode ser antes da admissão (${dataParaCampo(admissaoEm)}).`);
  if (data && data < retornoEm) erro('data', `Não pode ser antes da reintegração (${dataParaCampo(retornoEm)}).`);

  const aviso = validarData(form.dataAvisoPrevio, 'dataAvisoPrevio', erro, { obrigatoria: false });
  if (aviso && data && aviso > data) erro('dataAvisoPrevio', 'Não pode ser depois do desligamento.');
  if (aviso && aviso < admissaoEm) {
    erro('dataAvisoPrevio', `Não pode ser antes da admissão (${dataParaCampo(admissaoEm)}).`);
  }
  if (!form.indPagtoAPI) erro('indPagtoAPI', 'Escolha uma opção.');
  if (v.projecaoAviso) {
    const projecao = validarData(form.dataProjFimAPI, 'dataProjFimAPI', erro);
    if (projecao && projecao < data) erro('dataProjFimAPI', 'Não pode ser antes do desligamento.');
  }
  if (form.incluiRemunApos) {
    if (!form.indRemun) erro('indRemun', 'Escolha a situação.');
    const fim = validarData(form.dataFimRemun, 'dataFimRemun', erro);
    if (fim && fim <= data) erro('dataFimRemun', 'Deve ser depois do desligamento.');
  }
  return data;
}

/** Sucessora, novo empregador doméstico e novo CPF nunca são quem já está no vínculo. */
function validarOutraParte(form, v, erro) {
  const cpfDeOutro = (campo) => {
    if (!validarCpf(form[campo])) erro(campo, form[campo] ? 'CPF inválido.' : 'Obrigatório.');
    else if (soDigitos(form[campo]) === soDigitos(form.cpf)) erro(campo, 'É o CPF atual do trabalhador.');
    else if (ehDoEmpregador(form[campo], '2', form)) erro(campo, 'É o CPF do próprio empregador.');
  };
  if (v.sucessora) {
    if (form.sucessoraTpInsc === '2') cpfDeOutro('sucessoraNrInsc');
    else if (!form.sucessoraTpInsc) erro('sucessoraTpInsc', 'Escolha CNPJ ou CPF.');
    else if (!validarCnpj(form.sucessoraNrInsc)) {
      erro('sucessoraNrInsc', form.sucessoraNrInsc ? 'CNPJ inválido.' : 'Obrigatório.');
    } else if (ehDoEmpregador(form.sucessoraNrInsc, '1', form)) {
      erro('sucessoraNrInsc', 'Não pode ser o CNPJ do próprio empregador.');
    }
  }
  if (v.substituto) {
    cpfDeOutro('substitutoCpf');
    const nascimento = validarData(form.substitutoNascimento, 'substitutoNascimento', erro);
    if (nascimento > hojeIso()) erro('substitutoNascimento', 'Não pode ser no futuro.');
  }
  if (v.novoCpf) cpfDeOutro('novoCpf');
}
