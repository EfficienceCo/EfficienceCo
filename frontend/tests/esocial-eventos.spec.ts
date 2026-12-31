import { test, expect, Page } from '@playwright/test';
import { criarBackendMock, tokenFrontendDeTeste } from './helpers/esocial-mock';

// #818: eventos de quem já foi admitido e transmissão, com o backend mockado. O XML de cada
// payload é conferido em backend/tests/esocial-formularios-contrato.test.js.

const MARIA = { id: 'func-maria', nome: 'MARIA DE TESTE', cpf: '52998224725', data_desligamento: null };
const JOAO = { id: 'func-joao', nome: 'JOÃO DE TESTE', cpf: '11144477735', data_desligamento: '2026-01-10' };

const xml = (tpAmb = 2) =>
  `<eSocial><evtTeste Id="ID1"><ideEvento><tpAmb>${tpAmb}</tpAmb></ideEvento></evtTeste></eSocial>`;

function admissaoAprovada(funcionarioId = MARIA.id) {
  return {
    id: `adm-${funcionarioId}`,
    cliente_id: 'cliente-teste',
    funcionario_id: funcionarioId,
    tipo_evento: 'S-2200',
    status: 'aprovado',
    criado_em: '2026-02-01T12:00:00Z',
    aprovado_em: '2026-02-02T12:00:00Z',
    aprovado_por: 'contador@teste.local',
    xml_gerado: xml(),
    dados_formulario: {
      funcionario: { cpf: '52998224725' },
      dadosAdmissao: {
        empregador: { tpInsc: '1', nrInsc: '12345678000195' },
        matricula: 'MAT-777',
        codCateg: '101',
      },
    },
  };
}

// Admissão com o cadastro e o contrato inteiros, como a tela envia.
function admissaoCompleta() {
  const admissao = admissaoAprovada();
  return {
    ...admissao,
    dados_formulario: {
      funcionario: {
        cpf: MARIA.cpf, nome: MARIA.nome, sexo: 'F', racaCor: '3', grauInstr: '07', dataNascimento: '15/03/1992',
        paisNascimento: '105', paisNacionalidade: '105',
        endereco: { logradouro: 'Rua A', numero: '10', cep: '29000000', codMunicipio: '3205309', uf: 'ES' },
        dependentes: [
          { tipo: '03', nome: 'JOSE DE TESTE', dataNascimento: '10/10/2015', cpf: '11144477735', depIRRF: 'S', depSF: 'N', incTrab: 'N' },
        ],
      },
      dadosAdmissao: {
        ...admissao.dados_formulario.dadosAdmissao,
        dataAdmissao: '02/02/2026', tpRegTrab: '1', tpRegPrev: '1', tpRegJor: '1', natAtividade: '1',
        cnpjSindCategProf: '12345678000195',
        cargo: { nome: 'Analista', cbo: '252105' },
        remuneracao: { valorSalarioFixo: '3500,00', unidadeSalarioFixo: '5' },
        duracao: { tpContr: '1' },
        localTrabalho: { tpInsc: '1', nrInsc: '12345678000195' },
        horContratual: { qtdHrsSem: '44', tpJornada: '4', tmpParc: '0', horarioNoturno: 'N', descricaoJornada: 'Segunda a sexta' },
      },
    },
  };
}

const alteracaoContratual = (contrato = {}) => {
  const { dadosAdmissao } = admissaoCompleta().dados_formulario;
  return {
    ...admissaoAprovada(),
    id: 'alt-1',
    tipo_evento: 'S-2206',
    criado_em: '2026-05-01T12:00:00Z',
    aprovado_em: '2026-05-05T12:00:00Z',
    dados_formulario: {
      empregador: dadosAdmissao.empregador, cpf: MARIA.cpf, matricula: 'MAT-777', codCateg: '103',
      tpRegTrab: '1', tpRegPrev: '1', dataAdmissao: '02/02/2026', dataAlteracao: '01/05/2026',
      contrato: { ...dadosAdmissao, cargo: { nome: 'Aprendiz de analista', cbo: '252105' }, ...contrato },
    },
  };
};

const eventoAprovado = (dados = {}) => ({
  ...admissaoAprovada(),
  id: 'evt-pronto',
  tipo_evento: 'S-2230',
  ...dados,
});

async function abrirPagina(page: Page, opcoes = {}, usuario = {}) {
  await page.addInitScript(
    (valor) => window.localStorage.setItem('token', valor),
    tokenFrontendDeTeste(usuario),
  );
  const backend = criarBackendMock(opcoes);
  await backend.instalar(page);
  await page.goto('/dashboard/dp/esocial');
  return backend;
}

async function abrirFormulario(page: Page, evento: string, funcionarioId: string) {
  await page.getByRole('button', { name: new RegExp(`^${evento}`) }).click();
  await page.getByLabel(/^Funcionário/).selectOption(funcionarioId);
  await page.getByRole('button', { name: 'Avançar para o formulário' }).click();
}

async function revisarAprovarEBaixar(page: Page, evento: string) {
  await page.getByRole('button', { name: 'Revisar' }).click();
  await expect(page.getByText('Revisão do evento')).toBeVisible();
  await page.getByRole('button', { name: 'Aprovar' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Baixar XML' }).click();
  expect((await download).suggestedFilename()).toMatch(new RegExp(`^${evento}-.*\\.xml$`));
}

test.describe('eSocial — afastamento e reintegração (#818)', () => {
  test('S-2230: preenche pela admissão, cria, aprova e baixa', async ({ page }) => {
    const backend = await abrirPagina(page, { funcionarios: [MARIA, JOAO], eventos: [admissaoAprovada()] });
    await abrirFormulario(page, 'S-2230', MARIA.id);

    await expect(page.getByText(/Preenchido com a admissão \(S-2200\) aprovada em 02\/02\/2026/)).toBeVisible();
    await expect(page.getByLabel(/^Matrícula/)).toHaveValue('MAT-777');
    await expect(page.getByLabel(/número de inscrição/)).toHaveValue('12345678000195');
    await expect(page.getByText(/não registra o afastamento no cadastro/)).toBeVisible();

    await page.getByLabel(/^Primeiro dia/).fill('05/01/2026');
    await page.getByLabel(/^Motivo do afastamento/).selectOption('03');
    await page.getByLabel(/^Mesmo motivo/).selectOption('N');
    await revisarAprovarEBaixar(page, 'S-2230');
    await expect(page.getByText(/não registra o afastamento no cadastro/)).toBeVisible();

    const criado = backend.eventos.at(-1);
    expect(criado.funcionario_id).toBe(MARIA.id);
    expect(criado.dados_formulario).toEqual({
      empregador: { tpInsc: '1', nrInsc: '12345678000195' },
      cpf: '52998224725',
      matricula: 'MAT-777',
      codCateg: '101',
      tpRegTrab: '1',
      afastamento: { dataInicio: '05/01/2026', motivo: '03', mesmoMotivo: 'N' },
    });
  });

  test('S-2230: mostra só os campos do motivo e aponta os erros ao lado do campo', async ({ page }) => {
    const backend = await abrirPagina(page, { funcionarios: [MARIA], eventos: [admissaoAprovada()] });
    await abrirFormulario(page, 'S-2230', MARIA.id);
    await expect(page.getByLabel(/^Matrícula/)).toHaveValue('MAT-777');

    // Motivo de servidor não aparece para celetista.
    const motivo = page.getByLabel(/^Motivo do afastamento/);
    await expect(motivo.locator('option[value="05"]')).toHaveCount(0);

    await motivo.selectOption('15');
    await expect(page.getByLabel(/^Início do período aquisitivo/)).toBeVisible();
    await motivo.selectOption('24');
    await expect(page.getByLabel(/^Início do período aquisitivo/)).toHaveCount(0);
    await expect(page.getByLabel(/^CNPJ do sindicato/)).toBeVisible();

    const inicio = page.getByLabel(/^Primeiro dia/);
    await inicio.fill('31/02/2026');
    await inicio.blur();
    await expect(inicio).toHaveAccessibleDescription('Data inválida. Use dd/mm/aaaa.');

    await page.getByRole('button', { name: 'Revisar' }).click();
    await expect(page.getByLabel(/^CNPJ do sindicato/)).toHaveAccessibleDescription('Obrigatório.');
    await expect(page.getByText('Revisão do evento')).toHaveCount(0);

    await page.getByLabel(/^O que informar/).selectOption('termino');
    await page.getByLabel(/^Último dia/).fill('20/01/2026');
    await page.getByRole('button', { name: 'Revisar' }).click();
    await expect(page.getByText('Revisão do evento')).toBeVisible();
    expect(backend.eventos.at(-1).dados_formulario.afastamento).toEqual({ dataFim: '20/01/2026' });
  });

  test('S-2298: traz o desligamento do cadastro, cria, aprova e baixa', async ({ page }) => {
    const backend = await abrirPagina(page, { funcionarios: [MARIA, JOAO], eventos: [admissaoAprovada(JOAO.id)] });
    await page.getByRole('button', { name: /^S-2298/ }).click();
    await expect(page.getByRole('option', { name: 'JOÃO DE TESTE (desligado em 10/01/2026)' })).toHaveCount(1);
    await abrirFormulario(page, 'S-2298', JOAO.id);

    await expect(page.getByLabel(/^Data do desligamento/)).toHaveValue('10/01/2026');
    await expect(page.getByLabel(/^Matrícula/)).toHaveValue('MAT-777');
    await page.getByLabel(/^Tipo de reintegração/).selectOption('1');
    await page.getByLabel(/^Número do processo/).fill('0001234-56.2025.5.02.0001');
    await page.getByLabel(/^Data do retorno/).fill('02/03/2026');
    await page.getByLabel(/^Início dos efeitos/).fill('11/01/2026');
    await revisarAprovarEBaixar(page, 'S-2298');
    await expect(page.getByText(/continua como desligado no cadastro/)).toBeVisible();

    expect(backend.eventos.at(-1).dados_formulario).toEqual({
      empregador: { tpInsc: '1', nrInsc: '12345678000195' },
      cpf: '11144477735',
      matricula: 'MAT-777',
      tpReint: '1',
      numeroProcesso: '00012345620255020001',
      dataDesligamento: '10/01/2026',
      dataRetorno: '02/03/2026',
      dataEfeito: '11/01/2026',
    });
  });

  test('sem admissão no sistema o formulário avisa e continua editável', async ({ page }) => {
    await abrirPagina(page, { funcionarios: [MARIA] });
    await abrirFormulario(page, 'S-2230', MARIA.id);
    await expect(page.getByText(/não tem admissão \(S-2200\) aprovada no sistema/)).toBeVisible();
    await expect(page.getByLabel(/^CPF do funcionário/)).toHaveValue('52998224725');
    await page.getByLabel(/^Matrícula/).fill('MAT-1');
    await expect(page.getByLabel(/^Matrícula/)).toHaveValue('MAT-1');
  });

  test('trocar de funcionário não leva dados de um para o outro, e voltar não perde o digitado', async ({ page }) => {
    await abrirPagina(page, { funcionarios: [MARIA, JOAO], eventos: [admissaoAprovada()] });
    await abrirFormulario(page, 'S-2230', MARIA.id);
    await expect(page.getByLabel(/^Matrícula/)).toHaveValue('MAT-777');
    await page.getByLabel(/^Primeiro dia/).fill('05/01/2026');

    await page.getByRole('button', { name: 'Voltar' }).click();
    await abrirFormulario(page, 'S-2230', JOAO.id);
    await expect(page.getByLabel(/^Primeiro dia/)).toHaveValue('');
    await expect(page.getByLabel(/^CPF do funcionário/)).toHaveValue('11144477735');

    await page.getByRole('button', { name: 'Voltar' }).click();
    await abrirFormulario(page, 'S-2230', MARIA.id);
    await expect(page.getByLabel(/^Primeiro dia/)).toHaveValue('05/01/2026');
  });

  test('422 do gerador: lista os campos pelo nome da tela', async ({ page }) => {
    await abrirPagina(page, {
      funcionarios: [MARIA],
      eventos: [admissaoAprovada()],
      erroAoCriar: {
        status: 422,
        body: {
          erro: 'Campos obrigatórios ausentes em dadosAfastamento.afastamento: observacao',
          camposFaltando: ['observacao'],
        },
      },
    });
    await abrirFormulario(page, 'S-2230', MARIA.id);
    await expect(page.getByLabel(/^Matrícula/)).toHaveValue('MAT-777');
    await page.getByLabel(/^Primeiro dia/).fill('05/01/2026');
    await page.getByLabel(/^Motivo do afastamento/).selectOption('16');
    await page.getByRole('button', { name: 'Revisar' }).click();

    await expect(page.getByRole('listitem').filter({ hasText: /^Observação$/ })).toBeVisible();
    await expect(page.getByLabel(/^Observação/)).toHaveAccessibleDescription('O gerador do XML exige este campo.');
  });

  test('cliente sem funcionários: explica como o cadastro é criado', async ({ page }) => {
    await abrirPagina(page);
    await page.getByRole('button', { name: /^S-2230/ }).click();
    await expect(page.getByText(/Nenhum funcionário cadastrado para este cliente/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Avançar para o formulário' })).toBeDisabled();
  });
});

test.describe('eSocial — alterações cadastral e contratual (#818)', () => {
  const grupo = (page: Page, nome: string) => page.getByRole('group', { name: nome });

  test('S-2205: abre com o cadastro inteiro, envia tudo com o que mudou, aprova e baixa', async ({ page }) => {
    const backend = await abrirPagina(page, { funcionarios: [MARIA], eventos: [admissaoCompleta()] });
    await abrirFormulario(page, 'S-2205', MARIA.id);

    await expect(page.getByText(/substitui todo o cadastro do trabalhador/)).toBeVisible();
    await expect(page.getByText(/não atualiza o cadastro do funcionário/)).toBeVisible();
    await expect(page.getByLabel('Nome completo')).toHaveValue('MARIA DE TESTE');
    await expect(page.getByLabel(/^Matrícula/)).toHaveCount(0);

    await page.getByLabel(/^Data da alteração/).fill('10/03/2026');
    await page.getByLabel('Nome completo').fill('MARIA CASADA DE TESTE');
    await page.getByLabel('Estado civil').selectOption('2');
    await page.getByRole('checkbox', { name: 'Incluir contato' }).check();
    await page.getByLabel('Telefone').fill('(27) 3333-4444');
    await revisarAprovarEBaixar(page, 'S-2205');
    await expect(page.getByText(/não atualiza o cadastro do funcionário/)).toBeVisible();

    expect(backend.eventos.at(-1).dados_formulario).toEqual({
      empregador: { tpInsc: '1', nrInsc: '12345678000195' },
      cpf: '52998224725',
      tpRegTrab: '1',
      tpRegPrev: '1',
      dataAlteracao: '10/03/2026',
      funcionario: {
        nome: 'MARIA CASADA DE TESTE', sexo: 'F', racaCor: '3', grauInstr: '07', estadoCivil: '2', paisNacionalidade: '105',
        endereco: { logradouro: 'Rua A', numero: '10', cep: '29000000', codMunicipio: '3205309', uf: 'ES' },
        dependentes: [
          { tipo: '03', nome: 'JOSE DE TESTE', dataNascimento: '10/10/2015', cpf: '11144477735', depIRRF: 'S', depSF: 'N', incTrab: 'N' },
        ],
        contato: { telefone: '(27) 3333-4444' },
      },
    });
  });

  test('S-2205: estrangeiro, deficiência e dependente pedem os campos certos', async ({ page }) => {
    await abrirPagina(page, { funcionarios: [MARIA], eventos: [admissaoCompleta()] });
    await abrirFormulario(page, 'S-2205', MARIA.id);
    await expect(page.getByLabel('Nome completo')).toHaveValue('MARIA DE TESTE');
    await page.getByLabel(/^Data da alteração/).fill('10/03/2026');

    await page.getByLabel('País de nacionalidade').selectOption('607');
    const condicao = page.getByLabel(/^Condição de ingresso/);
    await expect(condicao).toBeVisible();

    // A cota só existe para alterações anteriores a 26/10/2026.
    await page.getByRole('checkbox', { name: 'Incluir deficiência' }).check();
    const cota = page.getByLabel(/^Conta para a cota/);
    await expect(cota).toBeVisible();
    await page.getByLabel(/^Data da alteração/).fill('26/10/2026');
    await expect(cota).toHaveCount(0);

    await page.getByLabel(/^Regime previdenciário/).selectOption('2');
    const dependente = page.getByText('Dependente 1').locator('../..');
    await dependente.getByLabel('CPF').fill('');
    await page.getByRole('button', { name: 'Revisar' }).click();
    await expect(condicao).toHaveAccessibleDescription('Campo obrigatório.');
    await expect(dependente.getByLabel(/^Sexo/)).toHaveAccessibleDescription('Campo obrigatório.');
    await expect(dependente.getByLabel('CPF')).toHaveAccessibleDescription('Obrigatório para dependente de IRRF.');
    await expect(page.getByText('Revisão do evento')).toHaveCount(0);
  });

  test('S-2206: abre com o contrato inteiro, pede a jornada nova pela data, aprova e baixa', async ({ page }) => {
    const backend = await abrirPagina(page, { funcionarios: [MARIA], eventos: [admissaoCompleta()] });
    await abrirFormulario(page, 'S-2206', MARIA.id);

    await expect(page.getByText(/substitui todo o contrato/)).toBeVisible();
    await expect(page.getByLabel('Nome do cargo')).toHaveValue('Analista');
    await expect(page.getByLabel(/^Data de admissão/)).toHaveValue('02/02/2026');

    await page.getByLabel(/^Data da alteração/).fill('20/12/2026');
    await page.getByLabel('Nome do cargo').fill('Analista sênior');
    await page.getByLabel(/^Salário fixo/).fill('5000,00');
    await page.getByRole('button', { name: 'Revisar' }).click();

    // O código da admissão (4) deixou de valer em 16/12/2026.
    const jornada = grupo(page, 'Horário contratual').getByLabel('Tipo de jornada');
    await expect(jornada).toHaveAccessibleDescription(/código 4 não é aceito desde 16\/12\/2026/);
    await expect(jornada.locator('option[value="3"]')).toHaveCount(0);
    await jornada.selectOption('13');
    await revisarAprovarEBaixar(page, 'S-2206');
    await expect(page.getByText(/não atualiza o cadastro do funcionário/)).toBeVisible();

    expect(backend.eventos.at(-1).dados_formulario).toEqual({
      empregador: { tpInsc: '1', nrInsc: '12345678000195' },
      cpf: '52998224725',
      matricula: 'MAT-777',
      codCateg: '101',
      tpRegTrab: '1',
      tpRegPrev: '1',
      dataAdmissao: '02/02/2026',
      dataAlteracao: '20/12/2026',
      contrato: {
        cargo: { nome: 'Analista sênior', cbo: '252105' },
        tpRegJor: '1',
        natAtividade: '1',
        cnpjSindCategProf: '12345678000195',
        remuneracao: { valorSalarioFixo: '5000,00', unidadeSalarioFixo: '5' },
        duracao: { tpContr: '1' },
        localTrabalho: { tpInsc: '1', nrInsc: '12345678000195' },
        horContratual: { qtdHrsSem: '44', tpJornada: '13', tmpParc: '0', horarioNoturno: 'N', descricaoJornada: 'Segunda a sexta' },
      },
    });
  });

  test('S-2206: a categoria muda os grupos da tela', async ({ page }) => {
    await abrirPagina(page, { funcionarios: [MARIA], eventos: [admissaoCompleta()] });
    await abrirFormulario(page, 'S-2206', MARIA.id);
    const categoria = page.getByLabel(/^Categoria do trabalhador/);
    await expect(categoria).toHaveValue('101');
    await expect(grupo(page, 'Aprendiz')).toHaveCount(0);

    await categoria.selectOption('103');
    await expect(grupo(page, 'Aprendiz')).toBeVisible();
    await categoria.selectOption('104');
    await expect(grupo(page, 'Endereço do local de trabalho')).toBeVisible();
    await expect(grupo(page, 'Local de trabalho').getByLabel(/^Número de inscrição/)).toHaveCount(0);
    await categoria.selectOption('106');
    await expect(grupo(page, 'Trabalho temporário')).toBeVisible();

    await categoria.selectOption('301');
    await expect(grupo(page, 'Remuneração')).toHaveCount(0);
    await expect(grupo(page, 'Duração do contrato')).toHaveCount(0);
    await page.getByLabel(/^Regime previdenciário/).selectOption('2');
    await expect(grupo(page, 'Regime estatutário')).toBeVisible();
  });

  test('a última alteração aprovada preenche os eventos seguintes', async ({ page }) => {
    await abrirPagina(page, { funcionarios: [MARIA], eventos: [admissaoCompleta(), alteracaoContratual()] });
    await abrirFormulario(page, 'S-2206', MARIA.id);
    await expect(
      page.getByText(/admissão \(S-2200\) aprovada em 02\/02\/2026 e a alteração de contrato \(S-2206\) aprovada em 05\/05\/2026/),
    ).toBeVisible();
    await expect(page.getByLabel('Nome do cargo')).toHaveValue('Aprendiz de analista');

    // A categoria do afastamento também vem da alteração.
    await page.getByRole('button', { name: 'Voltar' }).click();
    await abrirFormulario(page, 'S-2230', MARIA.id);
    await expect(page.getByLabel(/^Categoria do trabalhador/)).toHaveValue('103');
  });

  test('S-2206: 422 do gerador marca o campo do contrato', async ({ page }) => {
    await abrirPagina(page, {
      funcionarios: [MARIA],
      eventos: [admissaoCompleta()],
      erroAoCriar: {
        status: 422,
        body: {
          erro: 'Campos obrigatórios ausentes em dadosContrato.contrato: dtBase',
          camposFaltando: ['dtBase'],
        },
      },
    });
    await abrirFormulario(page, 'S-2206', MARIA.id);
    await expect(page.getByLabel('Nome do cargo')).toHaveValue('Analista');
    await page.getByLabel(/^Data da alteração/).fill('10/03/2026');
    await page.getByRole('button', { name: 'Revisar' }).click();
    await expect(page.getByLabel('Mês da data-base')).toHaveAccessibleDescription('O gerador do XML exige este campo.');
  });
});

test.describe('eSocial — desligamento e remuneração (#818)', () => {
  const grupo = (page: Page, nome: string) => page.getByRole('group', { name: nome, exact: true });

  async function preencherRubrica(page: Page, numero: number, campos: Record<string, string>) {
    for (const [nome, valor] of Object.entries(campos)) {
      await grupo(page, `Rubrica ${numero}`).getByLabel(nome).fill(valor);
    }
  }

  const remuneracaoAprovada = () => ({
    ...admissaoAprovada(),
    id: 'rem-1',
    tipo_evento: 'S-1200',
    criado_em: '2026-04-05T12:00:00Z',
    aprovado_em: '2026-04-06T12:00:00Z',
    dados_formulario: {
      empregador: { tpInsc: '1', nrInsc: '12345678000195' }, cpf: MARIA.cpf, indApuracao: '1', perApur: '2026-03',
      demonstrativos: [{
        ideDmDev: 'FOLHA', codCateg: '101',
        estabelecimentos: [{
          tpInsc: '1', nrInsc: '12345678000195', codLotacao: 'LOT1',
          remuneracoes: [{
            matricula: 'MAT-777', grauExp: '1',
            rubricas: [{ codigo: '1000', tabela: 'TAB1', valor: '3500,00', indApurIR: '0' }],
          }],
        }],
      }],
    },
  });

  test('S-2299: demissão com aviso, pensão e verbas; cria, aprova e baixa', async ({ page }) => {
    const backend = await abrirPagina(page, { funcionarios: [MARIA], eventos: [admissaoCompleta()] });
    await abrirFormulario(page, 'S-2299', MARIA.id);
    await expect(page.getByLabel(/^Matrícula/)).toHaveValue('MAT-777');
    await expect(page.getByText(/registra o desligamento no cadastro/)).toBeVisible();
    // O estabelecimento vem do local de trabalho da admissão.
    const estabelecimento = grupo(page, 'Estabelecimento 1');
    await expect(estabelecimento.getByLabel(/^Número de inscrição/)).toHaveValue('12345678000195');

    await page.getByLabel(/^Data do desligamento/).fill('10/03/2026');
    await page.getByLabel(/^Motivo do desligamento/).selectOption('02');
    await page.getByLabel(/^Data do aviso prévio/).fill('10/03/2026');
    await page.getByLabel(/^Aviso prévio indenizado/).selectOption('S');
    await page.getByLabel(/^Fim projetado/).fill('09/04/2026');
    await page.getByLabel(/^Pensão alimentícia sobre/).selectOption('1');
    await page.getByLabel(/^Percentual da pensão/).fill('30');
    await estabelecimento.getByLabel(/^Código da lotação/).fill('LOT1');
    await estabelecimento.getByLabel(/^Grau de exposição/).selectOption('1');
    await preencherRubrica(page, 1, { Código: '1000', Tabela: 'TAB1', Quantidade: '10', Valor: '1.166,67' });
    await page.getByRole('button', { name: 'Adicionar rubrica' }).click();
    // A tabela repete a da rubrica anterior.
    await expect(grupo(page, 'Rubrica 2').getByLabel('Tabela')).toHaveValue('TAB1');
    await preencherRubrica(page, 2, { Código: '9201', Valor: '120,00' });
    await revisarAprovarEBaixar(page, 'S-2299');

    const criado = backend.eventos.at(-1);
    expect(criado.funcionario_id).toBe(MARIA.id);
    expect(criado.dados_formulario).toEqual({
      empregador: { tpInsc: '1', nrInsc: '12345678000195' },
      cpf: '52998224725',
      matricula: 'MAT-777',
      codCateg: '101',
      tpRegTrab: '1',
      tpRegPrev: '1',
      desligamento: {
        motivo: '02', data: '10/03/2026', dataAvisoPrevio: '10/03/2026', indPagtoAPI: 'S', dataProjFimAPI: '09/04/2026',
        pensaoAlimenticia: { tipo: '1', percentual: '30' },
      },
      verbasRescisorias: {
        demonstrativos: [{
          ideDmDev: 'RESCISAO',
          estabelecimentos: [{
            tpInsc: '1', nrInsc: '12345678000195', codLotacao: 'LOT1', grauExp: '1',
            rubricas: [
              { codigo: '1000', tabela: 'TAB1', quantidade: '10', valor: '1.166,67', indApurIR: '0' },
              { codigo: '9201', tabela: 'TAB1', valor: '120,00', indApurIR: '0' },
            ],
          }],
        }],
      },
    });
  });

  test('S-2299: motivo e categoria mudam os grupos da tela, com o erro ao lado do campo', async ({ page }) => {
    const backend = await abrirPagina(page, { funcionarios: [MARIA], eventos: [admissaoCompleta()] });
    await abrirFormulario(page, 'S-2299', MARIA.id);
    await expect(page.getByLabel(/^Matrícula/)).toHaveValue('MAT-777');
    const motivo = page.getByLabel(/^Motivo do desligamento/);
    await expect(motivo.locator('option[value="34"]')).toHaveCount(0); // só doméstico

    await page.getByRole('button', { name: 'Revisar' }).click();
    await expect(grupo(page, 'Rubrica 1').getByLabel('Valor')).toHaveAccessibleDescription('Obrigatório.');
    await expect(page.getByText('Demonstrativo 1 — Estabelecimento 1 — Rubrica 1 — valor:')).toBeVisible();

    // Transferência não tem verbas nem PDV, e pede a sucessora.
    await motivo.selectOption('11');
    await expect(page.getByRole('checkbox', { name: 'Incluir verbas rescisórias' })).toHaveCount(0);
    await expect(page.getByLabel(/^Adesão a programa/)).toHaveCount(0);
    await page.getByLabel(/^Data do desligamento/).fill('01/02/2026');
    await expect(page.getByLabel(/^Data do desligamento/)).toHaveAccessibleDescription(
      'Não pode ser antes da admissão (02/02/2026).',
    );
    await page.getByLabel(/^Data do desligamento/).fill('10/03/2026');
    await page.getByLabel(/^Aviso prévio indenizado/).selectOption('N');
    await page.getByLabel(/^Pensão alimentícia sobre/).selectOption('0');
    const sucessora = page.getByLabel(/^Sucessora — número/);
    await sucessora.fill('12345678000195');
    await expect(sucessora).toHaveAccessibleDescription('Não pode ser o CNPJ do próprio empregador.');
    await sucessora.fill('11222333000181');

    // Intermitente: dias trabalhados.
    await page.getByLabel(/^Categoria do trabalhador/).selectOption('111');
    await expect(page.getByRole('alert').filter({ hasText: 'Marque os dias' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Dia 31' })).toBeVisible();
    await page.getByRole('button', { name: 'Dia 2', exact: true }).click();
    await page.getByRole('button', { name: 'Dia 5', exact: true }).click();
    await page.getByRole('button', { name: 'Dia 5', exact: true }).click();
    await page.getByRole('button', { name: 'Revisar' }).click();
    await expect(page.getByText('Revisão do evento')).toBeVisible();
    const { desligamento, infoInterm, verbasRescisorias } = backend.eventos.at(-1).dados_formulario;
    expect(desligamento.sucessaoVinc).toEqual({ tpInsc: '1', nrInsc: '11222333000181' });
    expect(infoInterm).toEqual([{ dia: 2 }]);
    expect(verbasRescisorias).toBeUndefined();
  });

  test('S-2299: 422 do gerador marca a rubrica certa', async ({ page }) => {
    await abrirPagina(page, {
      funcionarios: [MARIA],
      eventos: [admissaoCompleta()],
      erroAoCriar: {
        status: 422,
        body: {
          erro: 'Campos obrigatórios ausentes em dadosDesligamento.verbasRescisorias.demonstrativos[0].estabelecimentos[0].rubricas[1]: quantidade',
          camposFaltando: ['quantidade'],
        },
      },
    });
    await abrirFormulario(page, 'S-2299', MARIA.id);
    await expect(page.getByLabel(/^Matrícula/)).toHaveValue('MAT-777');
    await page.getByLabel(/^Data do desligamento/).fill('10/03/2026');
    await page.getByLabel(/^Motivo do desligamento/).selectOption('07');
    await page.getByLabel(/^Aviso prévio indenizado/).selectOption('N');
    await page.getByLabel(/^Pensão alimentícia sobre/).selectOption('0');
    await page.getByLabel(/^Código da lotação/).fill('LOT1');
    await page.getByLabel(/^Grau de exposição/).selectOption('1');
    await preencherRubrica(page, 1, { Código: '1000', Tabela: 'TAB1', Valor: '10' });
    await page.getByRole('button', { name: 'Adicionar rubrica' }).click();
    await preencherRubrica(page, 2, { Código: '1001', Valor: '10' });
    await page.getByRole('button', { name: 'Revisar' }).click();
    await expect(
      page.getByRole('listitem').filter({ hasText: 'Demonstrativo 1 — Estabelecimento 1 — Rubrica 2 — quantidade' }),
    ).toBeVisible();
    await expect(grupo(page, 'Rubrica 2').getByLabel('Quantidade')).toHaveAccessibleDescription('O gerador do XML exige este campo.');
    await expect(grupo(page, 'Rubrica 1').getByLabel('Quantidade')).not.toHaveAttribute('aria-invalid', 'true');
  });

  test('S-1200: traz as rubricas da última remuneração sem os valores, cria, aprova e baixa', async ({ page }) => {
    const backend = await abrirPagina(page, {
      funcionarios: [MARIA], eventos: [admissaoCompleta(), remuneracaoAprovada()],
    });
    await abrirFormulario(page, 'S-1200', MARIA.id);
    await expect(page.getByText(/as rubricas da última remuneração \(S-1200\)/)).toBeVisible();
    await expect(page.getByLabel(/^Matrícula/)).toHaveValue('MAT-777');
    const rubrica = grupo(page, 'Rubrica 1');
    await expect(rubrica.getByLabel('Código')).toHaveValue('1000');
    await expect(rubrica.getByLabel('Valor')).toHaveValue('');

    await page.getByRole('button', { name: 'Revisar' }).click();
    await expect(page.getByLabel(/^Competência/)).toHaveAccessibleDescription('Informe o mês e o ano (mm/aaaa).');
    await expect(rubrica.getByLabel('Valor')).toHaveAccessibleDescription('Obrigatório.');

    await page.getByLabel(/^Competência/).fill('04/2026');
    await rubrica.getByLabel('Valor').fill('3.600,00');
    await revisarAprovarEBaixar(page, 'S-1200');

    const criado = backend.eventos.at(-1);
    expect(criado.funcionario_id).toBe(MARIA.id);
    expect(criado.dados_formulario).toEqual({
      empregador: { tpInsc: '1', nrInsc: '12345678000195' },
      cpf: '52998224725',
      indApuracao: '1',
      perApur: '2026-04',
      demonstrativos: [{
        ideDmDev: 'FOLHA', codCateg: '101',
        estabelecimentos: [{
          tpInsc: '1', nrInsc: '12345678000195', codLotacao: 'LOT1',
          remuneracoes: [{
            matricula: 'MAT-777', grauExp: '1',
            rubricas: [{ codigo: '1000', tabela: 'TAB1', valor: '3.600,00', indApurIR: '0' }],
          }],
        }],
      }],
    });
  });

  test('S-1200: autônomo sem cadastro de funcionário', async ({ page }) => {
    const backend = await abrirPagina(page);
    await page.getByRole('button', { name: /^S-1200/ }).click();
    await expect(page.getByLabel(/^Funcionário/)).toHaveValue('');
    await expect(page.getByText(/Nenhum funcionário cadastrado/)).toHaveCount(0);
    await page.getByRole('button', { name: 'Avançar para o formulário' }).click();

    await page.getByLabel(/^Empregador — número/).fill('12345678000195');
    await page.getByLabel(/^CPF do trabalhador/).fill('11144477735');
    await page.getByLabel(/^Competência/).fill('04/2026');
    await page.getByRole('checkbox', { name: /não tem admissão/ }).check();
    await page.getByLabel(/^Nome do trabalhador/).fill('JOÃO DE TESTE');
    await page.getByLabel(/^Data de nascimento/).fill('01/01/1980');
    await page.getByLabel(/^Categoria do trabalhador/).selectOption('701');
    await expect(page.getByLabel(/^Matrícula/)).toHaveCount(0);
    await expect(page.getByLabel(/^Grau de exposição/)).toHaveCount(0);
    await page.getByLabel(/^CBO/).fill('252105');
    const estabelecimento = grupo(page, 'Estabelecimento 1');
    await estabelecimento.getByLabel(/^Número de inscrição/).fill('12345678000195');
    await estabelecimento.getByLabel(/^Código da lotação/).fill('LOT1');
    await preencherRubrica(page, 1, { Código: '3501', Tabela: 'TAB1', Valor: '800' });
    await revisarAprovarEBaixar(page, 'S-1200');

    const criado = backend.eventos.at(-1);
    expect(criado.funcionario_id).toBeNull();
    expect(criado.dados_formulario).toEqual({
      empregador: { tpInsc: '1', nrInsc: '12345678000195' },
      cpf: '11144477735',
      indApuracao: '1',
      perApur: '2026-04',
      infoComplementar: { nome: 'JOÃO DE TESTE', dataNascimento: '01/01/1980' },
      demonstrativos: [{
        ideDmDev: 'FOLHA', codCateg: '701',
        estabelecimentos: [{
          tpInsc: '1', nrInsc: '12345678000195', codLotacao: 'LOT1',
          remuneracoes: [{ rubricas: [{ codigo: '3501', tabela: 'TAB1', valor: '800', indApurIR: '0' }] }],
        }],
        infoComplCont: { codCBO: '252105' },
      }],
    });
  });

  test('S-1200: demonstrativos e rubricas podem ser adicionados e removidos', async ({ page }) => {
    await abrirPagina(page, { funcionarios: [MARIA], eventos: [admissaoCompleta()] });
    await abrirFormulario(page, 'S-1200', MARIA.id);
    await expect(page.getByLabel(/^Matrícula/)).toHaveValue('MAT-777');
    await expect(page.getByRole('button', { name: /^Remover/ })).toHaveCount(0);

    await preencherRubrica(page, 1, { Código: 'A' });
    await page.getByRole('button', { name: 'Adicionar rubrica' }).click();
    await preencherRubrica(page, 2, { Código: 'B' });
    await page.getByRole('button', { name: 'Remover rubrica 1' }).click();
    await expect(grupo(page, 'Rubrica 1').getByLabel('Código')).toHaveValue('B');
    await expect(grupo(page, 'Rubrica 2')).toHaveCount(0);

    await page.getByRole('button', { name: 'Adicionar demonstrativo' }).click();
    const segundo = grupo(page, 'Demonstrativo 2');
    await expect(segundo.getByLabel(/^Identificador/)).toHaveValue('FOLHA-2');
    await segundo.getByLabel(/^Identificador/).fill('FOLHA');
    await segundo.getByLabel(/^Identificador/).blur();
    await expect(segundo.getByLabel(/^Identificador/)).toHaveAccessibleDescription('Já está em outro demonstrativo.');

    // O 13º pede o ano e limpa a competência mensal.
    await page.getByLabel(/^Competência/).fill('04/2026');
    await page.getByLabel(/^Tipo de apuração/).selectOption('2');
    await expect(page.getByLabel(/^Competência/)).toHaveValue('');
    await expect(page.getByPlaceholder('aaaa', { exact: true })).toBeVisible();
  });

  test('S-2200: temporário e aprendiz pedem os dados da categoria', async ({ page }) => {
    await abrirPagina(page);
    await page.getByRole('button', { name: 'Avançar para o formulário' }).click();
    const categoria = page.getByLabel(/^Categoria do trabalhador/);
    await categoria.selectOption('103');
    await expect(grupo(page, 'Aprendiz')).toBeVisible();
    await categoria.selectOption('106');
    await expect(grupo(page, 'Aprendiz')).toHaveCount(0);
    const temporario = grupo(page, 'Trabalho temporário');
    await expect(temporario.getByLabel(/^CPF de quem/)).toHaveCount(0);
    await temporario.getByLabel(/^Hipótese legal/).selectOption('1');
    await page.getByRole('button', { name: 'Revisar' }).click();
    await expect(temporario.getByLabel(/^CPF de quem/)).toHaveAccessibleDescription('Informe pelo menos um CPF.');
    await expect(temporario.getByLabel(/^Justificativa/)).toHaveAccessibleDescription('Campo obrigatório.');
  });
});

test.describe('eSocial — transmissão (#818)', () => {
  const SENHA = 'senha-de-teste';

  async function abrirEvento(page: Page) {
    await page.getByRole('table').getByRole('button', { name: 'Abrir' }).first().click();
    await expect(page.getByText('Revisão do evento')).toBeVisible();
  }

  async function transmitir(page: Page, nome = 'certificado.pfx') {
    await page
      .getByLabel(/^Certificado A1/)
      .setInputFiles({ name: nome, mimeType: 'application/x-pkcs12', buffer: Buffer.from('pfx-de-teste') });
    await page.getByLabel('Senha do certificado').fill(SENHA);
    await page.getByRole('button', { name: 'Transmitir' }).click();
  }

  async function esperarCamposLimpos(page: Page) {
    await expect(page.getByLabel('Senha do certificado')).toHaveValue('');
    await expect(page.getByLabel(/^Certificado A1/)).toHaveValue('');
  }

  test('envia o certificado e mostra o recibo', async ({ page }) => {
    const backend = await abrirPagina(page, {
      eventos: [eventoAprovado()],
      transmitir: (evento: any) => {
        Object.assign(evento, { status: 'transmitido', numero_recibo: '1.2.0000000000000000001' });
        return { status: 200, body: evento };
      },
    });
    await abrirEvento(page);
    await expect(page.getByText('Produção restrita (testes)')).toBeVisible();
    await transmitir(page);

    await expect(page.getByText('1.2.0000000000000000001')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Transmitir' })).toHaveCount(0);
    expect(backend.transmissoes).toHaveLength(1);
    expect(backend.transmissoes[0].corpo).toContain('pfx-de-teste');
    expect(backend.transmissoes[0].corpo).toContain(SENHA);

    // A senha não fica em lugar nenhum do navegador.
    const guardado = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
    expect(guardado).not.toContain(SENHA);
  });

  test('mostra o motivo da rejeição', async ({ page }) => {
    await abrirPagina(page, {
      eventos: [eventoAprovado()],
      transmitir: (evento: any) => {
        Object.assign(evento, { status: 'rejeitado', erro_rejeicao: '301: CPF não confere com o cadastro.' });
        return { status: 200, body: evento };
      },
    });
    await abrirEvento(page);
    await transmitir(page);
    await expect(page.getByText('301: CPF não confere com o cadastro.')).toBeVisible();
    await expect(page.getByText(/crie um novo evento/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Transmitir' })).toHaveCount(0);
  });

  test('senha errada: mostra o erro, limpa os campos e deixa tentar de novo', async ({ page }) => {
    await abrirPagina(page, {
      eventos: [eventoAprovado()],
      transmitir: () => ({ status: 400, body: { erro: 'Senha do certificado incorreta', codigo: 'CERTIFICADO_INVALIDO' } }),
    });
    await abrirEvento(page);
    await transmitir(page);
    await expect(page.getByText('Senha do certificado incorreta')).toBeVisible();
    await expect(page.getByText(/pode ter recebido o evento/)).toHaveCount(0);
    await esperarCamposLimpos(page);
    await expect(page.getByRole('button', { name: 'Transmitir' })).toBeEnabled();
  });

  test('processamento pendente: destaca o protocolo e não deixa reenviar', async ({ page }) => {
    await abrirPagina(page, {
      eventos: [eventoAprovado()],
      transmitir: (evento: any) => {
        evento.status = 'transmitindo';
        return {
          status: 202,
          body: { ...evento, protocoloEnvio: '1.2.202601.0000001', codigo: 'PROCESSAMENTO_PENDENTE' },
        };
      },
    });
    await abrirEvento(page);
    await transmitir(page);
    await expect(page.getByText('1.2.202601.0000001')).toBeVisible();
    await expect(page.getByText(/Não envie o evento de novo/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Transmitir' })).toHaveCount(0);
  });

  test('falha no envio: manda conferir no portal antes de repetir', async ({ page }) => {
    await abrirPagina(page, {
      eventos: [eventoAprovado()],
      transmitir: () => ({ status: 502, body: { erro: 'Falha na comunicação com o eSocial', codigo: 'TRANSMISSAO_FALHOU' } }),
    });
    await abrirEvento(page);
    await transmitir(page);
    await expect(page.getByText('Falha na comunicação com o eSocial')).toBeVisible();
    await expect(page.getByText(/Confira no portal do eSocial antes de/)).toBeVisible();
    await esperarCamposLimpos(page);
  });

  test('conexão cai no meio: recarrega o evento e mostra que está em transmissão', async ({ page }) => {
    await abrirPagina(page, {
      eventos: [eventoAprovado()],
      transmitir: (evento: any) => {
        evento.status = 'transmitindo';
        return 'sem-resposta';
      },
    });
    await abrirEvento(page);
    await transmitir(page);
    await expect(page.getByText(/Confira no portal do eSocial antes de/)).toBeVisible();
    await expect(page.getByText('O eSocial ainda não informou o resultado')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Transmitir' })).toHaveCount(0);
  });

  test('arquivo que não é certificado nem chega a ser enviado', async ({ page }) => {
    const backend = await abrirPagina(page, { eventos: [eventoAprovado()] });
    await abrirEvento(page);
    await transmitir(page, 'certificado.txt');
    await expect(page.getByText(/precisa ser um arquivo .pfx ou .p12/)).toBeVisible();
    expect(backend.transmissoes).toHaveLength(0);
  });

  test('rascunho não pode ser transmitido e produção é destacada', async ({ page }) => {
    await abrirPagina(page, { eventos: [eventoAprovado({ status: 'rascunho', xml_gerado: xml(1) })] });
    await abrirEvento(page);
    await expect(page.getByRole('button', { name: 'Transmitir' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Aprovar' }).click();
    await expect(page.getByRole('button', { name: 'Transmitir' })).toBeVisible();
    await expect(page.getByText('O envio tem efeito legal.', { exact: false })).toBeVisible();
  });

  test('perfil funcionário só consulta o histórico e baixa o XML', async ({ page }) => {
    await abrirPagina(
      page,
      { eventos: [eventoAprovado({ id: 'rasc', status: 'rascunho' }), eventoAprovado()] },
      { perfil: 'funcionario' },
    );
    await expect(page.getByText(/modo leitura/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Avançar para o formulário' })).toHaveCount(0);

    await abrirEvento(page);
    await expect(page.getByRole('button', { name: 'Baixar XML' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Transmitir' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Voltar ao histórico' }).click();
    await page.getByRole('table').getByRole('button', { name: 'Abrir' }).last().click();
    await expect(page.getByText('Revisão do evento')).toBeVisible();
    await expect(page.getByRole('button', { name: /Aprovar|Baixar XML/ })).toHaveCount(0);
  });
});
