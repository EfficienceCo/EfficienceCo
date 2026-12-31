// Tabelas de domínio do leiaute S-1.3 (NT 08/2026) do eSocial usadas pelos formulários
// dos eventos (#ES-10, #818). Cada lista vira <option> no wizard. Não é a fonte da verdade
// do schema — o XSD oficial é — mas cobre os códigos correntes de cada campo do
// gerador `gerarXmlS2200` (backend/src/utils/esocial-xml.util.js).
//
// Também expõe validadores client-side que ESPELHAM as regras do gerador, para
// o usuário ver o erro antes do submit (o backend revalida e devolve 422).

// --- Trabalhador ----------------------------------------------------------

export const SEXO = [
  { value: 'M', label: 'Masculino' },
  { value: 'F', label: 'Feminino' },
];

// Tabela 12 — Raça e cor.
export const RACA_COR = [
  { value: '1', label: '1 — Branca' },
  { value: '2', label: '2 — Preta' },
  { value: '3', label: '3 — Parda' },
  { value: '4', label: '4 — Amarela' },
  { value: '5', label: '5 — Indígena' },
  { value: '6', label: '6 — Não informado' },
];

// Tabela 13 — Grau de instrução.
export const GRAU_INSTRUCAO = [
  { value: '01', label: '01 — Analfabeto' },
  { value: '02', label: '02 — Até o 5º ano incompleto do fundamental' },
  { value: '03', label: '03 — 5º ano completo do fundamental' },
  { value: '04', label: '04 — 6º ao 9º ano do fundamental incompleto' },
  { value: '05', label: '05 — Ensino fundamental completo' },
  { value: '06', label: '06 — Ensino médio incompleto' },
  { value: '07', label: '07 — Ensino médio completo' },
  { value: '08', label: '08 — Educação superior incompleta' },
  { value: '09', label: '09 — Educação superior completa' },
  { value: '10', label: '10 — Pós-graduação / especialização (lato sensu)' },
  { value: '11', label: '11 — Mestrado' },
  { value: '12', label: '12 — Doutorado' },
];

export const ESTADO_CIVIL = [
  { value: '1', label: '1 — Solteiro(a)' },
  { value: '2', label: '2 — Casado(a)' },
  { value: '3', label: '3 — Divorciado(a)' },
  { value: '4', label: '4 — Separado(a) judicialmente' },
  { value: '5', label: '5 — Viúvo(a)' },
];

// Trabalhador estrangeiro (S-2205): condIng e tmpResid. `residencia`: só com este prazo.
export const TEMPO_RESIDENCIA = [
  { value: '1', label: '1 — Prazo indeterminado' },
  { value: '2', label: '2 — Prazo determinado' },
];

export const CONDICAO_INGRESSO = [
  { value: '1', label: '1 — Refugiado', residencia: '1' },
  { value: '2', label: '2 — Solicitante de refúgio', residencia: '2' },
  { value: '3', label: '3 — Permanência no Brasil por reunião familiar' },
  { value: '4', label: '4 — Beneficiado pelo acordo entre países do Mercosul' },
  { value: '5', label: '5 — Dependente de agente diplomático ou consular', residencia: '2' },
  { value: '6', label: '6 — Beneficiado pelo tratado entre Brasil e Portugal' },
  { value: '7', label: '7 — Outra condição' },
];

// --- Vínculo ------------------------------------------------------------

export const TP_INSC = [
  { value: '1', label: '1 — CNPJ' },
  { value: '2', label: '2 — CPF' },
  { value: '3', label: '3 — CAEPF' },
  { value: '4', label: '4 — CNO' },
];

export const TP_REG_TRAB = [
  { value: '1', label: '1 — Trabalhador CLT (celetista)' },
  { value: '2', label: '2 — Estatutário' },
];

export const TP_REG_PREV = [
  { value: '1', label: '1 — RGPS — Regime Geral de Previdência Social' },
  { value: '2', label: '2 — RPPS — Regime Próprio, parlamentares e militares dos Estados/DF' },
  { value: '3', label: '3 — Regime de Previdência Social no exterior' },
  { value: '4', label: '4 — SPSMFA — Proteção Social dos Militares das Forças Armadas' },
];

// Tabela 1 — Categorias de trabalhador aceitas pelo S-2200 (leiaute S-1.3).
// `estatutaria: true` obriga tpRegTrab = 2 (o gerador rejeita divergência).
export const CATEGORIAS_S2200 = [
  { value: '101', label: '101 — Empregado — geral, inclusive empregado público contratado pela CLT', estatutaria: false },
  { value: '102', label: '102 — Empregado — trabalhador rural por pequeno prazo (Lei 11.718/2008)', estatutaria: false },
  { value: '103', label: '103 — Empregado — aprendiz', estatutaria: false },
  { value: '104', label: '104 — Empregado — doméstico', estatutaria: false },
  { value: '105', label: '105 — Empregado — contrato a termo da Lei 9.601/1998', estatutaria: false },
  { value: '106', label: '106 — Trabalhador temporário (Lei 6.019/1974)', estatutaria: false },
  { value: '107', label: '107 — Empregado — Verde e Amarelo, sem acordo de antecipação da multa do FGTS (até 2022)', estatutaria: false },
  { value: '108', label: '108 — Empregado — Verde e Amarelo, com acordo de antecipação da multa do FGTS (até 2022)', estatutaria: false },
  { value: '111', label: '111 — Empregado — contrato de trabalho intermitente', estatutaria: false },
  { value: '301', label: '301 — Servidor público titular de cargo efetivo, magistrado ou membro do Ministério Público', estatutaria: true },
  { value: '302', label: '302 — Servidor público ocupante de cargo exclusivo em comissão', estatutaria: true },
  { value: '303', label: '303 — Exercente de mandato eletivo', estatutaria: true },
  { value: '306', label: '306 — Servidor público contratado por tempo determinado (regime administrativo especial)', estatutaria: true },
  { value: '307', label: '307 — Militar dos Estados e do Distrito Federal', estatutaria: true },
  { value: '309', label: '309 — Agente público — outros', estatutaria: true },
  { value: '310', label: '310 — Servidor público eventual', estatutaria: true },
  { value: '312', label: '312 — Auxiliar local', estatutaria: true },
  { value: '314', label: '314 — Militar das Forças Armadas', estatutaria: true },
];

export const CATEGORIAS_ESTATUTARIAS = new Set(
  CATEGORIAS_S2200.filter((c) => c.estatutaria).map((c) => c.value),
);

// --- Regime celetista (infoCeletista) ---------------------------------

// Tabela 2 — Tipos de admissão.
export const TP_ADMISSAO = [
  { value: '1', label: '1 — Admissão' },
  { value: '2', label: '2 — Transferência de empresa do mesmo grupo econômico' },
  { value: '3', label: '3 — Transferência de empresa consorciada ou de consórcio' },
  { value: '4', label: '4 — Transferência por motivo de sucessão, incorporação, cisão ou fusão' },
  { value: '5', label: '5 — Transferência do empregado doméstico para outro representante da mesma unidade familiar' },
  { value: '6', label: '6 — Mudança de CPF' },
];

export const IND_ADMISSAO = [
  { value: '1', label: '1 — Normal' },
  { value: '2', label: '2 — Decorrente de ação fiscal' },
  { value: '3', label: '3 — Decorrente de decisão judicial' },
];

// Tabela 24 — Tipos de regime de jornada.
export const TP_REG_JOR = [
  { value: '1', label: '1 — Submetido a horário de trabalho (art. 58 da CLT)' },
  { value: '2', label: '2 — Atividade externa incompatível com horário (art. 62, I, da CLT)' },
  { value: '3', label: '3 — Funções especificadas no art. 62, II, da CLT' },
  { value: '4', label: '4 — Teletrabalho (art. 62, III, da CLT)' },
];

export const NAT_ATIVIDADE = [
  { value: '1', label: '1 — Trabalho urbano' },
  { value: '2', label: '2 — Trabalho rural' },
];

export const IND_APRENDIZ = [
  { value: '1', label: '1 — Contratação direta pelo estabelecimento cumpridor da cota' },
  { value: '2', label: '2 — Contratação indireta por entidade sem fins lucrativos ou de prática desportiva' },
];

// Mês da data-base da categoria profissional (dtBase): de 1 a 12.
export const MES_DATA_BASE = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
].map((nome, i) => ({ value: String(i + 1), label: nome }));

// --- Regime estatutário (infoEstatutario) ----------------------------

export const TP_PROVIMENTO = [
  { value: '1', label: '1 — Nomeação em cargo ou emprego efetivo / vitalício' },
  { value: '2', label: '2 — Nomeação exclusiva em cargo em comissão' },
  { value: '3', label: '3 — Nomeação em emprego permanente de forma não efetiva' },
  { value: '4', label: '4 — Nomeação decorrente de aprovação em concurso público' },
  { value: '5', label: '5 — Contratação por tempo determinado' },
  { value: '6', label: '6 — Designação / dispensa de função ou cargo em comissão' },
  { value: '7', label: '7 — Exercício de mandato eletivo' },
  { value: '8', label: '8 — Exercício de mandato classista' },
];

export const TP_PLANO_RP = [
  { value: '0', label: '0 — Sem segregação da massa' },
  { value: '1', label: '1 — Fundo em capitalização' },
  { value: '2', label: '2 — Fundo em repartição' },
  { value: '3', label: '3 — Mantido pelo Tesouro' },
];

// --- infoContrato -----------------------------------------------------

// Tabela 5 — Unidade de pagamento da parte fixa da remuneração.
export const UNIDADE_SALARIO = [
  { value: '1', label: '1 — Por hora' },
  { value: '2', label: '2 — Por dia' },
  { value: '3', label: '3 — Por semana' },
  { value: '4', label: '4 — Por quinzena' },
  { value: '5', label: '5 — Por mês' },
  { value: '6', label: '6 — Por tarefa' },
  { value: '7', label: '7 — Não aplicável (salário exclusivamente variável)' },
];

export const TP_CONTRATO = [
  { value: '1', label: '1 — Prazo indeterminado' },
  { value: '2', label: '2 — Prazo determinado, com data definida para término' },
  { value: '3', label: '3 — Prazo determinado, vinculado à ocorrência de um fato' },
];

// Os mesmos códigos e datas de TP_JORNADA em backend/src/utils/esocial-xml.util.js, travados
// em backend/tests/esocial-tabelas-sync.test.js. `desde` e `ate` valem para a data de
// admissão (S-2200) ou de alteração (S-2206).
export const TP_JORNADA = [
  { value: '2', label: '2 — Jornada 12 x 36 (12 horas de trabalho por 36 de descanso)' },
  { value: '3', label: '3 — Horário diário fixo e folga variável', ate: '2026-12-15' },
  { value: '4', label: '4 — Horário diário fixo e folga fixa no domingo', ate: '2026-12-15' },
  { value: '5', label: '5 — Horário diário fixo e folga fixa, exceto no domingo', ate: '2026-12-15' },
  { value: '6', label: '6 — Horário diário fixo e folga fixa em outro dia, com folga periódica no domingo', ate: '2026-12-15' },
  { value: '7', label: '7 — Turno ininterrupto de revezamento' },
  { value: '9', label: '9 — Demais tipos de jornada' },
  { value: '13', label: '13 — Duas folgas semanais: uma no domingo e outra em dia fixo', desde: '2026-12-01' },
  { value: '14', label: '14 — Duas folgas semanais: uma no domingo e outra em dia variável', desde: '2026-12-01' },
  { value: '15', label: '15 — Duas folgas semanais em dias variáveis, às vezes no domingo', desde: '2026-12-01' },
  { value: '16', label: '16 — Duas folgas semanais em dias fixos fora do domingo, com folga extra periódica no domingo', desde: '2026-12-01' },
  { value: '17', label: '17 — Duas folgas semanais em dias variáveis, nunca no domingo', desde: '2026-12-01' },
  { value: '18', label: '18 — Duas folgas semanais em dias fixos, nunca no domingo', desde: '2026-12-01' },
  { value: '19', label: '19 — Regime compensatório diferente do 5x2, previsto em norma coletiva ou portaria', desde: '2026-12-01' },
];

const jornadaVale = (jornada, data) =>
  !data || ((!jornada.desde || data >= jornada.desde) && (!jornada.ate || data <= jornada.ate));

/** Jornadas aceitas na data (ISO), mais a já escolhida, para o erro dela continuar visível. */
export function jornadasNaData(data, escolhida) {
  return TP_JORNADA.filter((j) => j.value === escolhida || jornadaVale(j, data));
}

const LIMITE_HORAS_PARCIAL = { 1: 25, 2: 30, 3: 26 };
const REGRAS_DE_HORAS_DESDE = '2026-11-23';

/**
 * Regras da jornada que dependem da data de admissão ou de alteração (ISO). Espelha
 * validarJornadaNaData do gerador. Devolve { tpJornada?, tmpParc?, qtdHrsSem? } com os erros.
 */
export function errosDaJornada({ tpJornada, tmpParc, qtdHrsSem }, data) {
  const erros = {};
  const jornada = TP_JORNADA.find((j) => j.value === tpJornada);
  if (jornada && !jornadaVale(jornada, data)) {
    erros.tpJornada = jornada.ate
      ? `O código ${jornada.value} não é aceito desde 16/12/2026. Escolha outro.`
      : `O código ${jornada.value} só é aceito a partir de 01/12/2026.`;
  }
  if (data >= REGRAS_DE_HORAS_DESDE) {
    if (tpJornada === '2' && tmpParc && tmpParc !== '0') {
      erros.tmpParc = 'Jornada 12 x 36 não pode ser em tempo parcial.';
    }
    const limite = LIMITE_HORAS_PARCIAL[tmpParc];
    if (limite && Number(String(qtdHrsSem).replace(',', '.')) > limite) {
      erros.qtdHrsSem = `Para este tempo parcial, no máximo ${limite} horas.`;
    }
  }
  return erros;
}

export const TMP_PARCIAL = [
  { value: '0', label: '0 — Não é contrato em tempo parcial' },
  { value: '1', label: '1 — Tempo parcial — limitado a 25 horas semanais' },
  { value: '2', label: '2 — Tempo parcial — limitado a 30 horas semanais' },
  { value: '3', label: '3 — Tempo parcial — limitado a 26 horas semanais' },
];

// --- Dependentes (Tabela 07: tipos vigentes; 04 e 07 acabaram em 2023) ---

export const TP_DEPENDENTE = [
  { value: '01', label: '01 — Cônjuge' },
  { value: '02', label: '02 — Companheiro(a) com filho, mais de 5 anos de convivência ou união estável declarada' },
  { value: '03', label: '03 — Filho(a) ou enteado(a)' },
  { value: '06', label: '06 — Irmão(ã), neto(a) ou bisneto(a) sem arrimo dos pais, com guarda judicial' },
  { value: '09', label: '09 — Pais, avós e bisavós' },
  { value: '10', label: '10 — Menor pobre com guarda judicial' },
  { value: '11', label: '11 — Pessoa absolutamente incapaz, sob tutela ou curatela' },
  { value: '12', label: '12 — Ex-cônjuge' },
  { value: '99', label: '99 — Agregado/outros' },
];

// --- Afastamento (Tabela 18) e desligamento (Tabela 19: motivos vigentes) ---

// Tabela 18 (NT 08/2026): motivos vigentes que cabem nas categorias do S-2200.
// `categorias`: só estas aceitam o motivo ("1XX" = começa com 1). Sem a chave, todas.
// `inicio`: o motivo só vale para afastamentos a partir desta data.
export const MOTIVOS_AFASTAMENTO = [
  { value: '01', label: '01 — Acidente/doença do trabalho' },
  { value: '03', label: '03 — Acidente/doença não relacionada ao trabalho' },
  { value: '05', label: '05 — Servidor/militar — licença estatutária sem remuneração', categorias: '3XX 410' },
  { value: '06', label: '06 — Aposentadoria por invalidez', categorias: '1XX 3XX' },
  { value: '07', label: '07 — Acompanhamento de familiar enfermo' },
  { value: '10', label: '10 — Servidor/militar — licença estatutária com remuneração', categorias: '3XX 410' },
  { value: '11', label: '11 — Cárcere' },
  { value: '12', label: '12 — Candidatura a cargo eletivo — celetista', categorias: '1XX' },
  { value: '13', label: '13 — Candidatura a cargo eletivo — servidor público', categorias: '1XX 3XX' },
  { value: '15', label: '15 — Férias ou recesso' },
  { value: '16', label: '16 — Licença remunerada' },
  { value: '17', label: '17 — Licença-maternidade' },
  { value: '18', label: '18 — Licença-maternidade — prorrogação (Empresa Cidadã)', inicio: '2018-01-01' },
  { value: '19', label: '19 — Licença-maternidade — aborto não criminoso' },
  { value: '20', label: '20 — Licença-maternidade — adoção, guarda judicial ou cônjuge sobrevivente' },
  { value: '21', label: '21 — Licença não remunerada ou suspensão contratual por obrigação legal' },
  { value: '22', label: '22 — Mandato eleitoral', categorias: '1XX 3XX' },
  { value: '24', label: '24 — Mandato sindical', categorias: '1XX 2XX 3XX 721' },
  { value: '25', label: '25 — Mulher vítima de violência (Lei Maria da Penha)' },
  { value: '27', label: '27 — Qualificação — suspensão do contrato (CLT art. 476-A)', categorias: '1XX' },
  { value: '29', label: '29 — Serviço militar obrigatório' },
  { value: '31', label: '31 — Servidor público em disponibilidade', categorias: '301 307 314' },
  { value: '35', label: '35 — Licença-maternidade — antecipação/prorrogação por atestado', inicio: '2018-07-01' },
  { value: '36', label: '36 — Mandato eletivo para cargo em comissão', categorias: '303 304', inicio: '2021-05-10' },
  { value: '39', label: '39 — Servidor público — suspensão por falta de recadastramento', categorias: '101 3XX 410' },
  { value: '41', label: '41 — Qualificação — Lei 14.457/2022, art. 15', categorias: '1XX', inicio: '2022-05-05' },
  { value: '42', label: '42 — Qualificação — Lei 14.457/2022, art. 17', categorias: '1XX', inicio: '2022-05-05' },
  { value: '43', label: '43 — Licença-maternidade — prorrogação, síndrome do vírus Zika', inicio: '2025-07-02' },
  { value: '44', label: '44 — Suspensão por ação de rescisão indireta', categorias: '1XX 3XX' },
  { value: '45', label: '45 — Suspensão para inquérito de falta grave', categorias: '1XX 3XX' },
  { value: '46', label: '46 — Licença-paternidade (a partir de 2027)', inicio: '2027-01-01' },
  { value: '47', label: '47 — Licença-paternidade — Empresa Cidadã (a partir de 2027)', inicio: '2027-01-01' },
  { value: '48', label: '48 — Licença-paternidade — adoção, guarda ou responsável sobrevivente (a partir de 2027)', inicio: '2027-01-01' },
  { value: '49', label: '49 — Licença-paternidade — antecipação/prorrogação por atestado (a partir de 2027)', inicio: '2027-01-01' },
  { value: '50', label: '50 — Licença-paternidade — criança com deficiência (a partir de 2027)', inicio: '2027-01-01' },
  { value: '51', label: '51 — Licença-paternidade — equiparada, sem mãe no registro (a partir de 2027)', inicio: '2027-01-01' },
  { value: '52', label: '52 — Licença-paternidade — equiparada, adoção só pelo pai (a partir de 2027)', inicio: '2027-01-01' },
  { value: '53', label: '53 — Gestante/lactante afastada de atividade insalubre', categorias: '1XX 3XX 4XX' },
];

// Campos do S-2230 que dependem do motivo.
export const TP_ACID_TRANSITO = [
  { value: '1', label: '1 — Atropelamento' },
  { value: '2', label: '2 — Colisão' },
  { value: '3', label: '3 — Outros' },
];

export const ONUS_REMUNERACAO = [
  { value: '1', label: '1 — Só do empregador' },
  { value: '2', label: '2 — Só do sindicato' },
  { value: '3', label: '3 — Parte do empregador, com a diferença paga pelo sindicato' },
];

// Tipo de reintegração (S-2298).
export const TP_REINTEGRACAO = [
  { value: '1', label: '1 — Reintegração por decisão judicial' },
  { value: '2', label: '2 — Reintegração por anistia legal' },
  { value: '3', label: '3 — Reversão de servidor público (só administração pública)' },
  { value: '4', label: '4 — Recondução de servidor público (só administração pública)' },
  { value: '5', label: '5 — Reinclusão de militar (só administração pública)' },
  { value: '6', label: '6 — Revisão de reforma de militar (só administração pública)' },
  { value: '9', label: '9 — Outros' },
];

export const MOTIVOS_DESLIGAMENTO = [
  { value: '01', label: '01 — Rescisão com justa causa, por iniciativa do empregador' },
  { value: '02', label: '02 — Rescisão sem justa causa, por iniciativa do empregador' },
  { value: '03', label: '03 — Rescisão antecipada do contrato a termo, por iniciativa do empregador' },
  { value: '04', label: '04 — Rescisão antecipada do contrato a termo, por iniciativa do empregado' },
  { value: '05', label: '05 — Rescisão por culpa recíproca' },
  { value: '06', label: '06 — Rescisão por término do contrato a termo' },
  { value: '07', label: '07 — Pedido de demissão (rescisão por iniciativa do empregado)' },
  { value: '08', label: '08 — Rescisão por interesse do(a) empregado(a) (arts. 394 e 483, § 1º, da CLT)' },
  { value: '09', label: '09 — Rescisão por opção do empregado, por falecimento do empregador individual ou doméstico' },
  { value: '10', label: '10 — Falecimento do empregado' },
  { value: '11', label: '11 — Transferência para empresa do mesmo grupo, sem rescisão', exceto: '104' },
  { value: '12', label: '12 — Transferência entre empresa consorciada e consórcio, sem rescisão', exceto: '104' },
  { value: '13', label: '13 — Transferência por sucessão (fusão, cisão ou incorporação), sem rescisão', exceto: '104' },
  { value: '16', label: '16 — Nulidade do contrato, mantido o direito ao salário', exceto: '104' },
  { value: '17', label: '17 — Rescisão indireta' },
  { value: '21', label: '21 — Reforma militar', categorias: '307 314' },
  { value: '22', label: '22 — Reserva militar', categorias: '307 314' },
  { value: '23', label: '23 — Exoneração', categorias: '301 302 303 306 307 309 310 312 314' },
  { value: '24', label: '24 — Demissão (servidor público)', categorias: '301 302 303 306 307 309 310 312 314' },
  { value: '25', label: '25 — Vacância de cargo efetivo', categorias: '301 307 314' },
  { value: '26', label: '26 — Rescisão por paralisação da empresa determinada por autoridade pública', exceto: '104' },
  { value: '27', label: '27 — Rescisão por motivo de força maior' },
  { value: '29', label: '29 — Redistribuição ou reforma administrativa', categorias: '301 303 306 307 309 314' },
  { value: '30', label: '30 — Mudança de regime trabalhista', exceto: '104' },
  { value: '32', label: '32 — Extravio de militar', categorias: '307 314' },
  { value: '33', label: '33 — Acordo entre as partes (art. 484-A da CLT)' },
  { value: '34', label: '34 — Transferência do empregado doméstico para outro representante da família', categorias: '104' },
  { value: '36', label: '36 — Mudança de CPF' },
  { value: '37', label: '37 — Remoção por alteração do órgão declarante', categorias: '301 306 307 309 314' },
  { value: '38', label: '38 — Aposentadoria, exceto por invalidez', categorias: '101 301 302 303 306 307 309 310 312 314' },
  { value: '39', label: '39 — Aposentadoria de servidor estatutário, por invalidez', categorias: '301 306 309' },
  { value: '40', label: '40 — Término de exercício de mandato', categorias: '301 302 303 306 307 309 310 312 314' },
  { value: '41', label: '41 — Aprendiz — desempenho insuficiente ou inadaptação', categorias: '103' },
  { value: '42', label: '42 — Aprendiz — ausência injustificada à escola, com perda do ano letivo', categorias: '103' },
  { value: '43', label: '43 — Transferência de empregado de empresa inapta por inexistência de fato', exceto: '104' },
  { value: '44', label: '44 — Agrupamento contratual' },
  { value: '45', label: '45 — Exclusão de militar das Forças Armadas, com efeitos financeiros', categorias: '314' },
  { value: '46', label: '46 — Exclusão de militar das Forças Armadas, sem efeitos financeiros', categorias: '314' },
  { value: '47', label: '47 — Rescisão por encerramento da empresa, de estabelecimento ou de parte das atividades', exceto: '104' },
  { value: '48', label: '48 — Falecimento do empregador individual sem continuação da atividade', exceto: '104' },
  { value: '49', label: '49 — Falecimento do empregador doméstico sem continuação da atividade', categorias: '104' },
];

/** `categorias` lista as aceitas pelo motivo ("3XX" vale pelo primeiro dígito); `exceto`, a recusada. */
export function motivoServe({ categorias, exceto }, codCateg) {
  if (!codCateg) return true;
  if (exceto) return exceto !== codCateg;
  return !categorias || categorias.split(' ').some((c) => c === codCateg || c === `${codCateg[0]}XX`);
}

export const PENSAO_ALIMENTICIA = [
  { value: '0', label: '0 — Não há pensão alimentícia' },
  { value: '1', label: '1 — Percentual' },
  { value: '2', label: '2 — Valor' },
  { value: '3', label: '3 — Percentual e valor' },
];

export const IND_REMUN_APOS_DESLIGAMENTO = [
  { value: '1', label: '1 — Quarentena' },
  { value: '2', label: '2 — Desligamento reconhecido na Justiça, com data anterior a remunerações já enviadas' },
  { value: '3', label: '3 — Aposentadoria de servidor, com data anterior a remunerações já enviadas' },
];

// --- Remuneração (S-1200 e verbas do S-2299) ----------------------------

export const IND_APURACAO = [
  { value: '1', label: '1 — Mensal' },
  { value: '2', label: '2 — Anual (13º salário)' },
];

// Tabela 2 — Grau de exposição a agentes nocivos.
export const GRAU_EXPOSICAO = [
  { value: '1', label: '1 — Não dá direito a aposentadoria especial' },
  { value: '2', label: '2 — Aposentadoria especial em 15 anos (12%)' },
  { value: '3', label: '3 — Aposentadoria especial em 20 anos (9%)' },
  { value: '4', label: '4 — Aposentadoria especial em 25 anos (6%)' },
];

export const IND_SIMPLES = [
  { value: '1', label: '1 — Contribuição substituída integralmente' },
  { value: '2', label: '2 — Contribuição não substituída' },
  { value: '3', label: '3 — Não substituída, junto com substituída' },
];

export const IND_APUR_IR = [
  { value: '0', label: '0 — Normal' },
  { value: '1', label: '1 — Situação especial' },
];

// Tabela 1 — Categorias vigentes: as da admissão e as que só têm remuneração.
export const CATEGORIAS_REMUNERACAO = [
  ...CATEGORIAS_S2200,
  { value: '201', label: '201 — Trabalhador avulso portuário' },
  { value: '202', label: '202 — Trabalhador avulso não portuário' },
  { value: '304', label: '304 — Servidor público em mandato eletivo, inclusive com cargo em comissão' },
  { value: '305', label: '305 — Servidor público indicado para conselho ou órgão deliberativo' },
  { value: '311', label: '311 — Ministro, juiz, procurador, promotor ou oficial de justiça à disposição da Justiça Eleitoral' },
  { value: '313', label: '313 — Servidor público em instrutoria, curso, concurso ou parecer técnico' },
  { value: '401', label: '401 — Dirigente sindical — informado pelo sindicato' },
  { value: '410', label: '410 — Trabalhador cedido — informado por quem recebe' },
  { value: '501', label: '501 — Dirigente sindical — segurado especial' },
  { value: '701', label: '701 — Autônomo em geral' },
  { value: '711', label: '711 — Transportador autônomo de passageiros' },
  { value: '712', label: '712 — Transportador autônomo de carga' },
  { value: '721', label: '721 — Diretor não empregado, com FGTS' },
  { value: '722', label: '722 — Diretor não empregado, sem FGTS' },
  { value: '723', label: '723 — Empresário, sócio e membro de conselho de administração ou fiscal' },
  { value: '731', label: '731 — Cooperado que presta serviços por cooperativa de trabalho' },
  { value: '734', label: '734 — Transportador cooperado que presta serviços por cooperativa de trabalho' },
  { value: '738', label: '738 — Cooperado filiado a cooperativa de produção' },
  { value: '741', label: '741 — Microempreendedor individual' },
  { value: '751', label: '751 — Magistrado classista temporário aposentado' },
  { value: '761', label: '761 — Dirigente eleito de cooperativa, associação ou entidade de classe, síndico ou administrador' },
  { value: '771', label: '771 — Membro de conselho tutelar' },
  { value: '781', label: '781 — Ministro de confissão religiosa ou membro de vida consagrada' },
  { value: '901', label: '901 — Estagiário' },
  { value: '902', label: '902 — Médico residente ou residente em área profissional de saúde' },
  { value: '903', label: '903 — Bolsista' },
  { value: '904', label: '904 — Participante de curso de formação, como etapa de concurso público' },
  { value: '906', label: '906 — Beneficiário do Serviço Civil Voluntário' },
];

// Trabalho temporário (S-2200, categoria 106).
export const HIPOTESE_TEMPORARIO = [
  { value: '1', label: '1 — Substituição transitória de pessoal permanente' },
  { value: '2', label: '2 — Demanda complementar de serviços' },
];

// Tipo de logradouro — campo livre curto (ex.: "R", "AV", "TV"). Sem tabela
// fechada no wizard.
export const UFS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG',
  'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE',
  'TO', 'EX',
];

export const SIM_NAO = [
  { value: 'S', label: 'Sim' },
  { value: 'N', label: 'Não' },
];

// --- Validadores client-side (espelham o gerador) ---------------------

export function soDigitos(valor) {
  return String(valor ?? '').replace(/\D+/g, '');
}

/**
 * CPF válido: 11 dígitos + dígitos verificadores. Espelha a checagem que o
 * eSocial faz no cpfTrab. Rejeita as sequências repetidas (000..., 111...).
 */
export function validarCpf(valor) {
  const cpf = soDigitos(valor);
  if (cpf.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(cpf)) return false;

  const calcularDigito = (base, pesoInicial) => {
    let soma = 0;
    for (let i = 0; i < base.length; i += 1) {
      soma += Number(base[i]) * (pesoInicial - i);
    }
    const resto = (soma * 10) % 11;
    return resto === 10 ? 0 : resto;
  };

  const digito1 = calcularDigito(cpf.slice(0, 9), 10);
  const digito2 = calcularDigito(cpf.slice(0, 10), 11);
  return digito1 === Number(cpf[9]) && digito2 === Number(cpf[10]);
}

/** CNPJ numérico válido: 14 dígitos + dígitos verificadores. Mesma regra de cnpjValido no backend. */
export function validarCnpj(valor) {
  const cnpj = soDigitos(valor);
  if (cnpj.length !== 14 || /^(\d)\1{13}$/.test(cnpj)) return false;

  const calcularDigito = (quantidade) => {
    let peso = quantidade - 7;
    let soma = 0;
    for (let i = 0; i < quantidade; i += 1) {
      soma += Number(cnpj[i]) * peso;
      peso = peso === 2 ? 9 : peso - 1;
    }
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };

  return calcularDigito(12) === Number(cnpj[12]) && calcularDigito(13) === Number(cnpj[13]);
}

/**
 * Data civil aceita pelo gerador: "dd/mm/aaaa" ou "aaaa-mm-dd", existente no
 * calendário. Mesma lógica de `formatarData` em esocial-xml.util.js.
 */
export function validarDataCivil(valor) {
  const texto = String(valor ?? '').trim();
  let ano;
  let mes;
  let dia;

  let match = texto.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) [, ano, mes, dia] = match;
  else if ((match = texto.match(/^(\d{2})\/(\d{2})\/(\d{4})$/))) [, dia, mes, ano] = match;
  else return false;

  const a = Number(ano);
  const m = Number(mes);
  const d = Number(dia);
  const ultimoDia = new Date(a, m, 0).getDate();
  return m >= 1 && m <= 12 && d >= 1 && d <= ultimoDia;
}

/**
 * Interpreta um valor monetário como o gerador (`formatarValor` em
 * esocial-xml.util.js): aceita "2500.00" (ponto decimal) e o formato pt-BR
 * "2.500,00". String sem vírgula com ponto seguido de != 2 dígitos é ambígua
 * ("2.500" = 2500 ou 2,5?) e devolve NaN, igual ao backend. Devolve NaN também
 * para entrada não numérica.
 */
export function parseValorMonetario(valor) {
  let s = String(valor ?? '')
    .trim()
    .replace(/^r\$\s*/i, '')
    .replace(/\s/g, '');
  if (!s) return NaN;
  if (s.includes(',')) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (s.includes('.') && !/^\d+\.\d{1,2}$/.test(s)) {
    return NaN;
  }
  const numero = Number(s);
  return Number.isFinite(numero) ? numero : NaN;
}

/** "dd/mm/aaaa" ou "aaaa-mm-dd" em "aaaa-mm-dd", para comparar datas. Vazio se inválida. */
export function dataParaIso(valor) {
  const texto = String(valor ?? '').trim();
  if (!validarDataCivil(texto)) return '';
  return texto.includes('/') ? texto.split('/').reverse().join('-') : texto;
}

/** Data ISO (com ou sem hora) em "dd/mm/aaaa", o formato dos campos. Vazio se inválida. */
export function dataParaCampo(valor) {
  const iso = String(valor ?? '').slice(0, 10);
  return /^\d{4}-/.test(iso) && validarDataCivil(iso) ? iso.split('-').reverse().join('/') : '';
}

/** Dia de hoje, mais `dias`, em "aaaa-mm-dd" no fuso do navegador. */
export function hojeIso(dias = 0) {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
