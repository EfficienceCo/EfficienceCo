// Dados pessoais e de contrato, iguais na admissão (S-2200) e nas alterações (S-2205 e
// S-2206): rótulos, validação e payload. Sem React.
import {
  CONDICAO_INGRESSO,
  MES_DATA_BASE,
  dataParaIso,
  errosDaJornada,
  hojeIso,
  parseValorMonetario,
  soDigitos,
  validarCnpj,
  validarCpf,
  validarDataCivil,
} from '../../../../../lib/esocial-tabelas.js';
import { limparVazios } from './limpar-vazios.js';

const DATA_INVALIDA = 'Use dd/mm/aaaa e uma data existente.';

const ROTULOS = {
  cpf: 'CPF',
  nome: 'Nome',
  nomeSocial: 'Nome social',
  sexo: 'Sexo',
  racaCor: 'Raça/cor',
  grauInstr: 'Grau de instrução',
  dataNascimento: 'Data de nascimento',
  estadoCivil: 'Estado civil',
  paisNascimento: 'País de nascimento',
  paisNacionalidade: 'País de nacionalidade',
  endereco: 'Endereço',
  'endereco.tipoLogradouro': 'Endereço — tipo de logradouro',
  'endereco.logradouro': 'Endereço — logradouro',
  'endereco.numero': 'Endereço — número',
  'endereco.complemento': 'Endereço — complemento',
  'endereco.bairro': 'Endereço — bairro',
  'endereco.cep': 'Endereço — CEP',
  'endereco.codMunicipio': 'Endereço — código do município',
  'endereco.uf': 'Endereço — UF',
  imigrante: 'Estrangeiro — condição de ingresso',
  'imigrante.condicaoIngresso': 'Estrangeiro — condição de ingresso',
  'imigrante.tempoResidencia': 'Estrangeiro — tempo de residência',
  'deficiencia.fisica': 'Deficiência — física',
  'deficiencia.visual': 'Deficiência — visual',
  'deficiencia.auditiva': 'Deficiência — auditiva',
  'deficiencia.mental': 'Deficiência — mental',
  'deficiencia.intelectual': 'Deficiência — intelectual',
  'deficiencia.reabilitado': 'Deficiência — reabilitado ou readaptado',
  'deficiencia.cota': 'Deficiência — conta para a cota',
  'deficiencia.observacao': 'Deficiência — observação',
  'contato.telefone': 'Contato — telefone',
  'contato.email': 'Contato — e-mail',

  'empregador.tpInsc': 'Empregador — tipo de inscrição',
  'empregador.nrInsc': 'Empregador — número de inscrição',
  matricula: 'Matrícula',
  codCateg: 'Categoria do trabalhador',
  dataAdmissao: 'Data de admissão',
  tpRegTrab: 'Regime trabalhista',
  tpRegPrev: 'Regime previdenciário',
  cadIni: 'Cadastramento inicial (cadIni)',
  tpAdmissao: 'Celetista — tipo de admissão',
  indAdmissao: 'Celetista — indicativo de admissão',
  nrProcTrab: 'Celetista — processo trabalhista',
  tpRegJor: 'Celetista — regime de jornada',
  natAtividade: 'Celetista — natureza da atividade',
  dtBase: 'Celetista — mês da data-base',
  cnpjSindCategProf: 'Celetista — CNPJ do sindicato da categoria',
  'fgts.dataOpcao': 'FGTS — data de opção',
  aprendiz: 'Aprendiz',
  'aprendiz.indAprend': 'Aprendiz — indicador',
  'aprendiz.cnpjEntQual': 'Aprendiz — CNPJ da entidade qualificadora',
  'aprendiz.tpInsc': 'Aprendiz — tipo de inscrição (prática)',
  'aprendiz.nrInsc': 'Aprendiz — número de inscrição (prática)',
  'aprendiz.cnpjPrat': 'Aprendiz — CNPJ do estabelecimento de prática',
  trabalhadorTemporario: 'Temporário — hipótese legal',
  'trabalhadorTemporario.hipoteseLegal': 'Temporário — hipótese legal',
  'trabalhadorTemporario.justificativa': 'Temporário — justificativa da contratação',
  'trabalhadorTemporario.estabelecimentoVinculo.tpInsc': 'Temporário — tipo de inscrição do tomador',
  'trabalhadorTemporario.estabelecimentoVinculo.nrInsc': 'Temporário — número de inscrição do tomador',
  'trabalhadorTemporario.trabalhadoresSubstituidos': 'Temporário — CPF de quem será substituído',
  'estatutario.tpProv': 'Estatutário — tipo de provimento',
  'estatutario.dataExercicio': 'Estatutário — data de exercício',
  'estatutario.indTetoRGPS': 'Estatutário — indicador de teto do RGPS',
  'estatutario.tpPlanRP': 'Estatutário — tipo de plano de RP',
  'estatutario.indAbonoPerm': 'Estatutário — indicador de abono permanência',
  'estatutario.dataInicioAbono': 'Estatutário — data de início do abono',
  cargo: 'Cargo',
  'cargo.nome': 'Cargo — nome',
  'cargo.cbo': 'Cargo — CBO',
  'cargo.dataIngresso': 'Cargo — data de ingresso',
  'funcao.nome': 'Função — nome',
  'funcao.cbo': 'Função — CBO',
  remuneracao: 'Remuneração',
  'remuneracao.valorSalarioFixo': 'Remuneração — salário fixo',
  'remuneracao.unidadeSalarioFixo': 'Remuneração — unidade',
  'remuneracao.descricaoSalarioVariavel': 'Remuneração — descrição do salário variável',
  duracao: 'Duração do contrato',
  'duracao.tpContr': 'Duração — tipo de contrato',
  'duracao.dataTermino': 'Duração — data de término',
  'duracao.clausulaAssecuratoria': 'Duração — cláusula assecuratória',
  'duracao.objetoDeterminante': 'Duração — objeto determinante',
  localTrabalho: 'Local de trabalho',
  'localTrabalho.tpInsc': 'Local de trabalho — tipo de inscrição',
  'localTrabalho.nrInsc': 'Local de trabalho — número de inscrição',
  'localTrabalho.descricaoComplementar': 'Local de trabalho — descrição complementar',
  horContratual: 'Horário contratual',
  'horContratual.qtdHrsSem': 'Horário — quantidade de horas semanais',
  'horContratual.tpJornada': 'Horário — tipo de jornada',
  'horContratual.tmpParc': 'Horário — tempo parcial',
  'horContratual.horarioNoturno': 'Horário — trabalho noturno',
  'horContratual.descricaoJornada': 'Horário — descrição da jornada',
  observacoesContrato: 'Observações do contrato',
  acumulavel: 'Cargo acumulável',
  justificativaProrrogacao: 'Temporário — justificativa da prorrogação',
  alvaraJudicial: 'Alvará judicial — número do processo',
  'afastamento.dataInicio': 'Afastamento — data de início',
  'afastamento.codMotivo': 'Afastamento — motivo',
  'desligamento.data': 'Desligamento — data',
  'desligamento.motivo': 'Desligamento — motivo',
};

const ROTULOS_DEPENDENTE = {
  tipo: 'tipo',
  nome: 'nome',
  dataNascimento: 'data de nascimento',
  cpf: 'CPF',
  sexo: 'sexo',
  depIRRF: 'dependente de IRRF',
  depSF: 'dependente de salário-família',
  incTrab: 'incapacidade para o trabalho',
  descricao: 'descrição',
};

/** Rótulo de um caminho do formulário, usado na lista de pendências e nos erros do 422. */
export function rotuloDoBloco(caminho) {
  // O 422 do gerador não diz qual dependente: vem como "dependentes[]".
  const [, indice, campo] = /^dependentes(?:\.(\d+)|\[\])\.(\w+)$/.exec(caminho) || [];
  if (campo) {
    const numero = indice === undefined ? '' : ` ${Number(indice) + 1}`;
    return `Dependente${numero} — ${ROTULOS_DEPENDENTE[campo] ?? campo}`;
  }
  const local = /^localTrabalho\.(endereco\..+)$/.exec(caminho)?.[1];
  if (local) return ROTULOS[local].replace('Endereço', 'Endereço do local de trabalho');
  return ROTULOS[caminho];
}

export const DEPENDENTE_VAZIO = {
  tipo: '', nome: '', dataNascimento: '', cpf: '', sexo: '', depIRRF: '', depSF: '', incTrab: '', descricao: '',
};

export const ENDERECO_VAZIO = {
  tipoLogradouro: '', logradouro: '', numero: '', complemento: '', bairro: '', cep: '', codMunicipio: '', uf: '',
};

const vazio = (valor) => valor === '' || valor === null || valor === undefined;

/** Atalhos de validação sobre um registrador `erro(caminho, mensagem)`. */
export function criarRegras(erro) {
  return {
    exigir(caminho, valor) {
      if (vazio(valor)) erro(caminho, 'Campo obrigatório.');
    },
    data(caminho, valor, { obrigatoria = true } = {}) {
      if ((obrigatoria || valor) && !validarDataCivil(valor)) erro(caminho, DATA_INVALIDA);
    },
  };
}

// --- Dados pessoais -----------------------------------------------------

/** `data`: a de admissão ou de alteração, em ISO. */
export function validarPessoais(f, erro, { data }) {
  const { exigir } = criarRegras(erro);
  exigir('nome', f.nome.trim());
  if (f.nome.trim().length > 70) erro('nome', 'Máximo de 70 caracteres.');
  exigir('sexo', f.sexo);
  exigir('racaCor', f.racaCor);
  if (f.racaCor === '6' && data >= '2024-04-22') {
    erro('racaCor', 'O eSocial não aceita "não informado" desde 22/04/2024.');
  }
  exigir('grauInstr', f.grauInstr);
}

export function validarEndereco(e, erro, base = 'endereco') {
  const { exigir } = criarRegras(erro);
  exigir(`${base}.logradouro`, e.logradouro);
  exigir(`${base}.numero`, e.numero);
  if (!/^\d{8}$/.test(String(e.cep || ''))) erro(`${base}.cep`, 'Informe 8 dígitos.');
  if (!/^\d{7}$/.test(String(e.codMunicipio || ''))) {
    erro(`${base}.codMunicipio`, 'Informe o código IBGE de 7 dígitos.');
  }
  exigir(`${base}.uf`, e.uf);
}

export function validarContato(contato, erro) {
  const telefone = soDigitos(contato.telefone);
  if (contato.telefone && (telefone.length < 10 || telefone.length > 13)) {
    erro('contato.telefone', 'Informe o DDD e o número (de 10 a 13 dígitos).');
  }
  if (contato.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contato.email)) {
    erro('contato.email', 'E-mail inválido.');
  }
}

/** O sexo do dependente só existe no regime próprio (`tpRegPrev` 2). */
export function validarDependentes(dependentes, erro, { tpRegPrev, sexoObrigatorio = true }) {
  const cpfs = dependentes.map((dep) => soDigitos(dep.cpf));
  dependentes.forEach((dep, indice) => {
    const base = `dependentes.${indice}`;
    const { exigir, data } = criarRegras(erro);
    exigir(`${base}.tipo`, dep.tipo);
    exigir(`${base}.nome`, dep.nome);
    data(`${base}.dataNascimento`, dep.dataNascimento);
    if (dataParaIso(dep.dataNascimento) > hojeIso()) {
      erro(`${base}.dataNascimento`, 'Não pode ser no futuro.');
    }
    if (dep.cpf && !validarCpf(dep.cpf)) erro(`${base}.cpf`, 'CPF inválido.');
    if (!dep.cpf && dep.depIRRF === 'S') erro(`${base}.cpf`, 'Obrigatório para dependente de IRRF.');
    if (dep.cpf && cpfs.indexOf(cpfs[indice]) !== indice) {
      erro(`${base}.cpf`, 'Este CPF já está em outro dependente.');
    }
    if (tpRegPrev === '2' && sexoObrigatorio) exigir(`${base}.sexo`, dep.sexo);
    exigir(`${base}.depIRRF`, dep.depIRRF);
    exigir(`${base}.depSF`, dep.depSF);
    exigir(`${base}.incTrab`, dep.incTrab);
    if (dep.tipo === '99') exigir(`${base}.descricao`, dep.descricao);
  });
}

export function montarDependentes(dependentes, { tpRegPrev }) {
  const preenchidos = dependentes
    .map((dep) =>
      limparVazios({
        ...dep,
        sexo: tpRegPrev === '2' ? dep.sexo : '',
        descricao: dep.tipo === '99' ? dep.descricao : '',
      }),
    )
    .filter(Boolean);
  return preenchidos.length ? preenchidos : undefined;
}

export function validarImigrante({ condicaoIngresso, tempoResidencia }, erro) {
  const { exigir } = criarRegras(erro);
  exigir('imigrante.condicaoIngresso', condicaoIngresso);
  const condicao = CONDICAO_INGRESSO.find((c) => c.value === condicaoIngresso);
  if (tempoResidencia && condicao?.residencia && condicao.residencia !== tempoResidencia) {
    erro('imigrante.tempoResidencia', 'Não combina com a condição de ingresso.');
  }
}

// --- Contrato -----------------------------------------------------------

function validarCbo(caminho, cbo, erro) {
  if (soDigitos(cbo).length !== 6) erro(caminho, 'O CBO tem 6 dígitos.');
}

export function validarCargo(cargo, erro) {
  const { exigir } = criarRegras(erro);
  exigir('cargo.nome', cargo.nome);
  validarCbo('cargo.cbo', cargo.cbo, erro);
}

export function validarFuncao(funcao, erro) {
  const { exigir } = criarRegras(erro);
  exigir('funcao.nome', funcao.nome);
  validarCbo('funcao.cbo', funcao.cbo, erro);
}

export function validarRemuneracao(r, erro) {
  const { exigir } = criarRegras(erro);
  const salario = parseValorMonetario(r.valorSalarioFixo);
  if (r.unidadeSalarioFixo === '7') {
    if (!r.valorSalarioFixo || salario !== 0) {
      erro('remuneracao.valorSalarioFixo', 'Informe 0: o salário é exclusivamente variável.');
    }
  } else if (!r.valorSalarioFixo || !Number.isFinite(salario) || salario <= 0) {
    erro('remuneracao.valorSalarioFixo', 'Informe um valor válido maior que zero (ex.: 2500,00).');
  }
  exigir('remuneracao.unidadeSalarioFixo', r.unidadeSalarioFixo);
  if (['6', '7'].includes(r.unidadeSalarioFixo)) {
    exigir('remuneracao.descricaoSalarioVariavel', r.descricaoSalarioVariavel);
  }
}

/** A cláusula assecuratória só existe na admissão. */
export function validarDuracao(d, erro, { comClausula = false } = {}) {
  const { exigir } = criarRegras(erro);
  exigir('duracao.tpContr', d.tpContr);
  if (d.tpContr === '2' && !validarDataCivil(d.dataTermino)) {
    erro('duracao.dataTermino', 'Obrigatória para contrato por prazo determinado com data (dd/mm/aaaa).');
  }
  if (d.tpContr === '3') exigir('duracao.objetoDeterminante', d.objetoDeterminante);
  if (comClausula && ['2', '3'].includes(d.tpContr)) {
    exigir('duracao.clausulaAssecuratoria', d.clausulaAssecuratoria);
  }
}

/** O que não vale para o tipo de contrato escolhido não vai no payload. */
export function montarDuracao({ clausulaAssecuratoria, ...d }, { comClausula = false } = {}) {
  if (d.tpContr === '1') return { tpContr: '1' };
  return limparVazios({
    ...d,
    objetoDeterminante: d.tpContr === '3' ? d.objetoDeterminante : '',
    clausulaAssecuratoria: comClausula ? clausulaAssecuratoria : '',
  });
}

/** Doméstico (104) informa só o endereço; temporário (106), o estabelecimento e o endereço. */
export function partesDoLocal(codCateg) {
  return {
    estabelecimento: codCateg !== '104',
    endereco: codCateg === '104' || codCateg === '106',
  };
}

const DIGITOS_LOCAL = { 1: 14, 3: 12, 4: 12 };

export function validarLocal(local, erro, { codCateg }) {
  const partes = partesDoLocal(codCateg);
  if (partes.estabelecimento) {
    const { exigir } = criarRegras(erro);
    exigir('localTrabalho.tpInsc', local.tpInsc);
    exigir('localTrabalho.nrInsc', local.nrInsc);
    const digitos = DIGITOS_LOCAL[local.tpInsc];
    if (!digitos) erro('localTrabalho.tpInsc', 'Escolha CNPJ, CAEPF ou CNO.');
    else if (soDigitos(local.nrInsc).length !== digitos) {
      erro('localTrabalho.nrInsc', `Informe ${digitos} dígitos.`);
    }
  }
  if (partes.endereco) validarEndereco(local.endereco, erro, 'localTrabalho.endereco');
}

export function montarLocal({ endereco, ...estabelecimento }, { codCateg }) {
  const partes = partesDoLocal(codCateg);
  return limparVazios({
    ...(partes.estabelecimento ? estabelecimento : {}),
    endereco: partes.endereco ? limparVazios(endereco) : undefined,
  });
}

/** `data`: a de admissão ou de alteração, em ISO, que define as jornadas aceitas. */
export function validarHorario(h, erro, { codCateg, data }) {
  const { exigir } = criarRegras(erro);
  exigir('horContratual.tpJornada', h.tpJornada);
  exigir('horContratual.tmpParc', h.tmpParc);
  exigir('horContratual.descricaoJornada', h.descricaoJornada);
  // Só o contrato intermitente (111) dispensa horas e trabalho noturno.
  if (codCateg !== '111') {
    exigir('horContratual.qtdHrsSem', h.qtdHrsSem);
    exigir('horContratual.horarioNoturno', h.horarioNoturno);
  }
  if (h.qtdHrsSem && !(/^\d{1,2}([.,]\d{1,2})?$/.test(h.qtdHrsSem) && horasEmNumero(h) > 0)) {
    erro('horContratual.qtdHrsSem', 'Informe as horas em número (ex.: 44 ou 37,5).');
  }
  if (h.tmpParc === '1' && codCateg !== '104') {
    erro(
      'horContratual.tmpParc',
      'Tempo parcial de 25h semanais (opção 1) só é válido para a categoria 104 — Empregado doméstico.',
    );
  } else if (['2', '3'].includes(h.tmpParc) && codCateg === '104') {
    erro(
      'horContratual.tmpParc',
      'A categoria 104 — Empregado doméstico só admite tempo parcial de 25h semanais (opção 1), não 30h/26h.',
    );
  }
  for (const [campo, mensagem] of Object.entries(errosDaJornada(h, data))) {
    erro(`horContratual.${campo}`, mensagem);
  }
}

const horasEmNumero = (h) => Number(h.qtdHrsSem.replace(',', '.'));

export function montarHorario(h) {
  return limparVazios({ ...h, qtdHrsSem: h.qtdHrsSem.replace(',', '.') });
}

// Categorias que só aceitam uma natureza da atividade: doméstico (104), urbana; trabalhador rural (102), rural.
const NATUREZA_DA_CATEGORIA = { 104: '1', 102: '2' };

export function validarCeletista(a, erro, { codCateg }) {
  const { exigir } = criarRegras(erro);
  if (soDigitos(a.cnpjSindCategProf).length !== 14) {
    erro('cnpjSindCategProf', 'Informe o CNPJ do sindicato com 14 dígitos.');
  }
  exigir('tpRegJor', a.tpRegJor);
  exigir('natAtividade', a.natAtividade);
  const natureza = NATUREZA_DA_CATEGORIA[codCateg];
  if (natureza && a.natAtividade && a.natAtividade !== natureza) {
    erro('natAtividade', `A categoria ${codCateg} só aceita trabalho ${natureza === '1' ? 'urbano' : 'rural'}.`);
  }
  if (a.dtBase && !MES_DATA_BASE.some((mes) => mes.value === String(a.dtBase))) {
    erro('dtBase', 'Escolha o mês.');
  }
}

export function validarAprendiz(ap, erro) {
  const { exigir } = criarRegras(erro);
  exigir('aprendiz.indAprend', ap.indAprend);
  if (ap.indAprend === '1' && !validarCnpj(ap.cnpjEntQual)) {
    erro('aprendiz.cnpjEntQual', 'Informe um CNPJ válido.');
  }
  if (ap.indAprend === '2') {
    exigir('aprendiz.tpInsc', ap.tpInsc);
    const valido = ap.tpInsc === '2' ? validarCpf : validarCnpj;
    if (!valido(ap.nrInsc)) erro('aprendiz.nrInsc', 'Número inválido para o tipo de inscrição.');
  }
  if (ap.cnpjPrat && !validarCnpj(ap.cnpjPrat)) erro('aprendiz.cnpjPrat', 'CNPJ inválido.');
}

/** Contratação direta (1) leva a entidade qualificadora; indireta (2), o estabelecimento. */
export function montarAprendiz({ indAprend, cnpjEntQual, tpInsc, nrInsc, cnpjPrat }) {
  return limparVazios({
    indAprend,
    cnpjPrat,
    ...(indAprend === '1' ? { cnpjEntQual } : { tpInsc, nrInsc }),
  });
}

/** Uma observação por linha. */
export function montarObservacoes(texto) {
  const linhas = (texto || '').split('\n').map((linha) => linha.trim()).filter(Boolean);
  return linhas.length ? linhas : undefined;
}
