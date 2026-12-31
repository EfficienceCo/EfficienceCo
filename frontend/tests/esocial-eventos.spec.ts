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

    await expect(page.getByText(/Vínculo preenchido com a admissão \(S-2200\) aprovada em 02\/02\/2026/)).toBeVisible();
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
