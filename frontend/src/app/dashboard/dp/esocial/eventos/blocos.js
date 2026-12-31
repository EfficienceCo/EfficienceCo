// Dados pessoais e de contrato, iguais na admissão (S-2200) e nas alterações (S-2205 e
// S-2206): rótulos, validação e payload. Sem React.
import {
  MES_DATA_BASE,
  errosDaJornada,
  parseValorMonetario,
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
  const [, indice, campo] = /^dependentes\.(\d+)\.(\w+)$/.exec(caminho) || [];
  if (campo) return `Dependente ${Number(indice) + 1} — ${ROTULOS_DEPENDENTE[campo]}`;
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

export function validarPessoais(f, erro) {
  const { exigir } = criarRegras(erro);
  exigir('nome', f.nome);
  exigir('sexo', f.sexo);
  exigir('racaCor', f.racaCor);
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
  if (contato.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contato.email)) {
    erro('contato.email', 'E-mail inválido.');
  }
}

export function validarDependentes(dependentes, erro) {
  dependentes.forEach((dep, indice) => {
    const base = `dependentes.${indice}`;
    const { exigir, data } = criarRegras(erro);
    exigir(`${base}.tipo`, dep.tipo);
    exigir(`${base}.nome`, dep.nome);
    data(`${base}.dataNascimento`, dep.dataNascimento);
    if (dep.cpf && !validarCpf(dep.cpf)) erro(`${base}.cpf`, 'CPF inválido.');
    exigir(`${base}.depIRRF`, dep.depIRRF);
    exigir(`${base}.depSF`, dep.depSF);
    exigir(`${base}.incTrab`, dep.incTrab);
  });
}

export function montarDependentes(dependentes) {
  const preenchidos = dependentes.map((dep) => limparVazios(dep)).filter(Boolean);
  return preenchidos.length ? preenchidos : undefined;
}

// --- Contrato -----------------------------------------------------------

export function validarCargo(cargo, erro) {
  const { exigir } = criarRegras(erro);
  exigir('cargo.nome', cargo.nome);
  exigir('cargo.cbo', cargo.cbo);
}

export function validarFuncao(funcao, erro) {
  const { exigir } = criarRegras(erro);
  exigir('funcao.nome', funcao.nome);
  exigir('funcao.cbo', funcao.cbo);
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

export function validarLocal(local, erro) {
  const { exigir } = criarRegras(erro);
  exigir('localTrabalho.tpInsc', local.tpInsc);
  exigir('localTrabalho.nrInsc', local.nrInsc);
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

export function validarCeletista(a, erro) {
  const { exigir } = criarRegras(erro);
  if (!/^\d{14}$/.test(String(a.cnpjSindCategProf || '').replace(/\D/g, ''))) {
    erro('cnpjSindCategProf', 'Informe o CNPJ do sindicato com 14 dígitos.');
  }
  exigir('tpRegJor', a.tpRegJor);
  exigir('natAtividade', a.natAtividade);
  if (a.dtBase && !MES_DATA_BASE.some((mes) => mes.value === String(a.dtBase))) {
    erro('dtBase', 'Escolha o mês.');
  }
}

/** Uma observação por linha. */
export function montarObservacoes(texto) {
  const linhas = (texto || '').split('\n').map((linha) => linha.trim()).filter(Boolean);
  return linhas.length ? linhas : undefined;
}
