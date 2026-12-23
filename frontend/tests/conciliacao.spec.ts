import { test, expect } from '@playwright/test';
import { login } from './helpers/auth';

test.describe('Conciliação bancária — página principal (/dashboard/conciliacao) (issue #331)', () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
    await page.goto('/dashboard/conciliacao');
  });

  test('tela carrega com título, filtros e seções principais', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Conciliação Bancária' })).toBeVisible();
    await expect(page.getByText('Mês')).toBeVisible();
    await expect(page.getByText('Ano')).toBeVisible();
  });

  test('seções de lançamentos, extrato e sessões aparecem após seleção de período', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Lançamentos Internos' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Extrato Bancário' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Sessões de Conciliação' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Upload OFX' })).toBeVisible();
  });

  test('botão "Nova conciliação" não aparece sem extrato processado', async ({ page }) => {
    await expect(page.getByRole('button', { name: 'Nova conciliação' })).not.toBeVisible();
  });

  test('informa claramente quando o mesmo arquivo OFX já foi importado', async ({ page }) => {
    let totalUploads = 0;
    await page.route('**/conciliacoes/extrato', async (route) => {
      totalUploads += 1;

      if (totalUploads === 1) {
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            extrato_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
            total_transacoes: 2,
            banco: '0341',
            conta: '7890',
          }),
        });
        return;
      }

      await route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({ erro: 'Este arquivo OFX já foi importado para este cliente' }),
      });
    });

    const arquivo = {
      name: 'extrato.ofx',
      mimeType: 'application/x-ofx',
      buffer: Buffer.from('<OFX>mesmo arquivo</OFX>'),
    };
    const inputArquivo = page.locator('input[type="file"]');

    await inputArquivo.setInputFiles(arquivo);
    await expect(page.getByText('2 transações importadas')).toBeVisible();

    await inputArquivo.setInputFiles(arquivo);
    // O erro nomeia o arquivo recusado, para não parecer que o reenvio entrou (#602).
    // O extrato do primeiro envio continua na tela: ele segue gravado, e apagá-lo
    // fazia a tela dizer "Nenhum extrato enviado" ao lado do 409 (FRONT-CONC-1).
    const alerta = page.locator('main').getByRole('alert');
    await expect(alerta).toContainText('O arquivo extrato.ofx não foi importado.');
    await expect(alerta).toContainText('Este arquivo OFX já foi importado para este cliente');
    await expect(page.getByText('2 transações importadas')).toBeVisible();
    await expect(page.getByText(/Nenhum extrato enviado/)).not.toBeVisible();
  });

  test('modal de novo lançamento abre, bloqueia submit sem campos obrigatórios e fecha ao cancelar', async ({ page }) => {
    const botaoAbrir = page.getByRole('button', { name: '+ Adicionar lançamento' });
    await botaoAbrir.click();

    const dialog = page.getByRole('dialog', { name: 'Novo lançamento' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await expect(dialog).toBeFocused();
    await expect(dialog.getByRole('button', { name: 'Fechar modal' }).locator('svg')).toBeVisible();
    await expect(page.locator('main')).toHaveAttribute('inert', '');

    await page.keyboard.press('Shift+Tab');
    await expect(dialog.getByRole('button', { name: 'Adicionar lançamento' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: 'Fechar modal' })).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(botaoAbrir).toBeFocused();
    await expect(page.locator('main')).not.toHaveAttribute('inert', '');

    await botaoAbrir.click();

    // Campos "required" (data, descrição, valor) bloqueiam o submit via validação
    // nativa do HTML5 — o modal deve permanecer aberto em vez de chamar a API.
    await page.getByRole('button', { name: 'Adicionar lançamento', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Novo lançamento' })).toBeVisible();

    await page.getByRole('button', { name: 'Cancelar' }).click();
    await expect(page.getByRole('heading', { name: 'Novo lançamento' })).not.toBeVisible();
  });

  test('cria e exclui um lançamento contábil de ponta a ponta (backend do PR #338)', async ({ page }) => {
    const descricao = `Teste E2E ${Date.now()}`;
    // Data no mês que a tela abre (o atual): lançamento de outro mês não entra
    // na lista do período filtrado (FRONT-CONC-1).
    const hoje = new Date();
    const dataNoMesAtual = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-05`;

    await page.getByRole('button', { name: '+ Adicionar lançamento' }).click();
    await page.locator('#data_lancamento').fill(dataNoMesAtual);
    await page.locator('#descricao').fill(descricao);
    await page.locator('#tipo').selectOption('debito');
    await page.locator('#valor').fill('123.45');
    await page.getByRole('button', { name: 'Adicionar lançamento', exact: true }).click();

    await expect(page.getByRole('heading', { name: 'Novo lançamento' })).not.toBeVisible();
    const linha = page.getByRole('row', { name: new RegExp(descricao) });
    await expect(linha).toBeVisible();
    await expect(linha.getByText('R$ 123,45')).toBeVisible();
    await expect(linha.getByText('Débito')).toBeVisible();

    const botaoExcluir = linha.getByRole('button', { name: 'Excluir' });
    await botaoExcluir.click();

    const dialogExclusao = page.getByRole('dialog', { name: 'Confirmar exclusão' });
    await expect(dialogExclusao).toBeVisible();
    await expect(dialogExclusao).toHaveAttribute('aria-modal', 'true');
    await expect(dialogExclusao).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(dialogExclusao).not.toBeVisible();
    await expect(botaoExcluir).toBeFocused();

    await botaoExcluir.click();
    await page.getByRole('button', { name: 'Excluir lançamento' }).click();

    await expect(page.getByRole('heading', { name: 'Confirmar exclusão' })).not.toBeVisible();
    await expect(page.getByRole('heading', { name: 'Lançamentos Internos' })).toBeFocused();
    await expect(page.getByRole('row', { name: new RegExp(descricao) })).not.toBeVisible();
  });
});

// FRONT-CONC-1 (#770). Criados já ligados porque o test.fixme do TEST-FRONT-3 (#782)
// não existia quando a correção começou; o João substitui ou mescla com os dele.
// A API é simulada (page.route) para cada estado ser determinístico: o login e a
// tela são reais. Os textos de erro são os que o backend devolve.
test.describe('BUG (FRONT-CONC-1) Conciliação: a tela não contradiz o extrato e explica o que falta (#770)', () => {
  const EXTRATO_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const CONCILIACAO_ID = 'cccccccc-cccc-cccc-cccc-cccccccccccc';

  type Estado = {
    extrato?: Record<string, unknown> | null;
    lancamentos?: Record<string, unknown>[];
    conciliacoes?: Record<string, unknown>[];
    upload?: { status: number; body: Record<string, unknown> };
  };

  const extratoLivre = {
    extrato_id: EXTRATO_ID,
    banco: '0237',
    conta: '65-4',
    total_transacoes: 10,
    enviado_em: '2026-10-12T18:44:00.000Z',
    conciliacao: null,
  };

  const extratoConciliado = {
    ...extratoLivre,
    conciliacao: { id: CONCILIACAO_ID, status: 'concluida', criado_em: '2026-10-12T18:45:00.000Z' },
  };

  const lancamento = {
    id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
    data_lancamento: '2024-06-05',
    descricao: 'Pagamento fornecedor',
    tipo: 'debito',
    valor: 1000,
    conciliado: false,
  };

  // Simula as rotas da tela. Devolve as consultas do extrato feitas (mes/ano).
  async function simularApi(page: import('@playwright/test').Page, estado: Estado) {
    const consultasExtrato: string[] = [];
    await page.route(
      (url) => /\/conciliacoes\/extrato$/.test(url.pathname),
      async (route) => {
        if (route.request().method() === 'POST') {
          const upload = estado.upload ?? { status: 201, body: { ...extratoLivre } };
          await route.fulfill({ status: upload.status, contentType: 'application/json', body: JSON.stringify(upload.body) });
          return;
        }
        const url = new URL(route.request().url());
        consultasExtrato.push(`${url.searchParams.get('mes')}/${url.searchParams.get('ano')}`);
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ extrato: estado.extrato ?? null }) });
      },
    );
    await page.route(
      (url) => /\/lancamentos-contabeis$/.test(url.pathname),
      async (route) => {
        if (route.request().method() !== 'GET') {
          await route.fallback();
          return;
        }
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(estado.lancamentos ?? []) });
      },
    );
    await page.route(
      (url) => /\/conciliacoes$/.test(url.pathname),
      async (route) => {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(estado.conciliacoes ?? []) });
      },
    );
    return consultasExtrato;
  }

  async function abrirEm(page: import('@playwright/test').Page, mes: string, ano: string) {
    await page.goto('/dashboard/contabil/conciliacao');
    await expect(page.getByRole('heading', { name: 'Conciliação Bancária' })).toBeVisible();
    const selects = page.locator('main select');
    await selects.nth(0).selectOption(mes);
    await selects.nth(1).selectOption(ano);
  }

  const secaoExtrato = (page: import('@playwright/test').Page) =>
    page.locator('section', { has: page.getByRole('heading', { name: 'Extrato Bancário' }) });
  const secaoSessoes = (page: import('@playwright/test').Page) =>
    page.locator('section', { has: page.getByRole('heading', { name: 'Sessões de Conciliação' }) });

  test.beforeEach(async ({ page }) => {
    await login(page);
  });

  test('depois de concluir, o extrato aparece como conciliado, e não como "nenhum extrato"', async ({ page }) => {
    await simularApi(page, {
      extrato: extratoConciliado,
      lancamentos: [{ ...lancamento, conciliado: true }],
      conciliacoes: [{ id: CONCILIACAO_ID, status: 'concluida', criado_em: '2026-10-12T18:45:00.000Z', total_conciliadas: 5, total_transacoes: 10 }],
    });
    await abrirEm(page, '6', '2024');

    const extrato = secaoExtrato(page);
    await expect(extrato.getByText('Conciliado', { exact: true })).toBeVisible();
    await expect(extrato).toContainText('10 transações importadas. A conciliação deste extrato foi concluída.');
    await expect(extrato).toContainText('0237');
    await expect(extrato).toContainText('65-4');
    await expect(extrato.getByRole('link', { name: 'Ver conciliação' })).toHaveAttribute(
      'href',
      new RegExp(`/dashboard/conciliacao/${CONCILIACAO_ID}\\?clienteId=`),
    );
    await expect(page.getByText(/Nenhum extrato enviado/)).not.toBeVisible();
    await expect(extrato.getByRole('button', { name: 'Upload OFX' })).not.toBeVisible();

    await expect(page.getByRole('button', { name: 'Nova conciliação' })).not.toBeVisible();
    await expect(secaoSessoes(page).getByRole('note')).toHaveText(
      'O extrato de Junho/2024 já foi conciliado. Para conciliar outra conta, envie o extrato OFX dela.',
    );
  });

  test('conciliação em andamento: o extrato diz que está em andamento', async ({ page }) => {
    await simularApi(page, {
      extrato: { ...extratoConciliado, conciliacao: { id: CONCILIACAO_ID, status: 'em_andamento', criado_em: '2026-10-12T18:45:00.000Z' } },
      lancamentos: [lancamento],
    });
    await abrirEm(page, '6', '2024');

    await expect(secaoExtrato(page).getByText('Conciliação em andamento', { exact: true })).toBeVisible();
    await expect(page.getByText(/Nenhum extrato enviado/)).not.toBeVisible();
    await expect(page.getByRole('button', { name: 'Nova conciliação' })).not.toBeVisible();
    await expect(secaoSessoes(page).getByRole('note')).toContainText('já tem uma conciliação em andamento');
  });

  test('extrato sem lançamentos no mês: a tela explica por que não dá para iniciar e leva ao cadastro', async ({ page }) => {
    await simularApi(page, { extrato: { ...extratoLivre, total_transacoes: 1 }, lancamentos: [] });
    await abrirEm(page, '5', '2024');

    await expect(secaoExtrato(page)).toContainText('1 transação importada');
    await expect(page.getByRole('button', { name: 'Nova conciliação' })).not.toBeVisible();

    const motivo = secaoSessoes(page).getByRole('note');
    await expect(motivo).toContainText('Para iniciar a conciliação, cadastre os lançamentos de Maio/2024');
    await motivo.getByRole('button', { name: 'Adicionar lançamento' }).click();
    await expect(page.getByRole('dialog', { name: 'Novo lançamento' })).toBeVisible();
  });

  test('extrato livre com lançamento: "Nova conciliação" aparece e não há aviso', async ({ page }) => {
    await simularApi(page, { extrato: extratoLivre, lancamentos: [lancamento] });
    await abrirEm(page, '6', '2024');

    await expect(page.getByRole('button', { name: 'Nova conciliação' })).toBeVisible();
    await expect(secaoSessoes(page).getByRole('note')).toHaveCount(0);
  });

  test('OFX de outro período: a mensagem explica e "Ir para" leva ao mês do arquivo', async ({ page }) => {
    const consultas = await simularApi(page, {
      extrato: null,
      upload: {
        status: 400,
        body: {
          erro: 'Este extrato é de Junho/2024, mas o período selecionado é Abril/2024. Mude o período para Junho/2024 e envie o arquivo de novo.',
          campos: { mes: 'não corresponde às datas do extrato', ano: 'não corresponde às datas do extrato' },
          periodo_arquivo: { mes: 6, ano: 2024 },
        },
      },
    });
    await abrirEm(page, '4', '2024');

    await page.locator('input[type="file"]').setInputFiles({
      name: 'extrato-junho.ofx',
      mimeType: 'application/x-ofx',
      buffer: Buffer.from('<OFX>junho</OFX>'),
    });

    const alerta = secaoExtrato(page).getByRole('alert');
    await expect(alerta).toContainText('O arquivo extrato-junho.ofx não foi importado.');
    await expect(alerta).toContainText('Este extrato é de Junho/2024, mas o período selecionado é Abril/2024.');

    await alerta.getByRole('button', { name: 'Ir para Junho/2024' }).click();

    const selects = page.locator('main select');
    await expect(selects.nth(0)).toHaveValue('6');
    await expect(selects.nth(1)).toHaveValue('2024');
    await expect(secaoExtrato(page).getByRole('alert')).toHaveCount(0);
    await expect(secaoExtrato(page).getByRole('status')).toContainText(
      'Período alterado para Junho/2024. Envie o arquivo OFX de novo para importá-lo neste período.',
    );
    await expect.poll(() => consultas.at(-1)).toBe('6/2024');
    await expect(secaoExtrato(page).getByRole('button', { name: 'Upload OFX' })).toBeVisible();
  });

  const errosDeUpload: [string, number, string][] = [
    ['acima de 10 MB', 413, 'O arquivo excede o tamanho máximo permitido (10 MB).'],
    ['data impossível', 422, 'A 2ª transação do arquivo tem uma data que não existe no calendário (30/02/2024). Exporte o extrato de novo pelo internet banking e envie outra vez.'],
    ['valor fora da faixa', 422, 'A 1ª transação do arquivo tem um valor acima do máximo aceito (R$ 9.999.999.999.999,99). Confira o arquivo exportado.'],
    ['FITID repetido no arquivo', 422, 'O extrato tem duas transações com o mesmo código de identificação do banco (DUP1). O arquivo pode ter sido editado. Exporte o extrato de novo pelo internet banking e envie outra vez.'],
    ['descrição acima do teto', 422, 'A descrição da 1ª transação do arquivo tem 5.000 caracteres; o máximo aceito é 500. Confira o arquivo exportado.'],
    ['transações já importadas em outro extrato', 409, 'Todas as transações deste arquivo já foram importadas em outro extrato desta mesma conta.'],
  ];

  for (const [caso, status, mensagem] of errosDeUpload) {
    test(`erro de upload (${caso}): mensagem em português com o arquivo, sem prender o usuário`, async ({ page }) => {
      await simularApi(page, { extrato: null, upload: { status, body: { erro: mensagem, detalhe: 'motivo técnico' } } });
      await abrirEm(page, '6', '2024');

      await page.locator('input[type="file"]').setInputFiles({
        name: 'ruim.ofx',
        mimeType: 'application/x-ofx',
        buffer: Buffer.from('<OFX>ruim</OFX>'),
      });

      const alerta = secaoExtrato(page).getByRole('alert');
      await expect(alerta).toHaveText(`O arquivo ruim.ofx não foi importado. ${mensagem}`);
      await expect(alerta).not.toContainText('motivo técnico');
      await expect(alerta).not.toContainText(/File too large|malformado|FITID|DTPOSTED|TRNAMT/);
      await expect(alerta.getByRole('button', { name: /^Ir para/ })).toHaveCount(0);
      // Não fica preso: o upload continua disponível no mesmo período.
      await expect(secaoExtrato(page).getByRole('button', { name: 'Upload OFX' })).toBeEnabled();
    });
  }

  test('modal de lançamento não aceita descrição acima de 500 nem categoria acima de 100 caracteres', async ({ page }) => {
    await simularApi(page, { extrato: null, lancamentos: [] });
    await abrirEm(page, '6', '2024');

    await page.getByRole('button', { name: '+ Adicionar lançamento' }).click();
    await page.locator('#descricao').fill('x'.repeat(600));
    await expect(page.locator('#descricao')).toHaveValue('x'.repeat(500));
    await page.locator('#categoria').fill('y'.repeat(150));
    await expect(page.locator('#categoria')).toHaveValue('y'.repeat(100));
  });

  test('criar lançamento enquanto a lista ainda carrega não deixa a tela presa em "Carregando"', async ({ page }) => {
    await simularApi(page, { extrato: extratoLivre });
    let criou = false;
    const criado = { ...lancamento, id: 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', descricao: 'Criado durante a carga' };
    await page.route(
      (url) => /\/lancamentos-contabeis$/.test(url.pathname),
      async (route) => {
        if (route.request().method() === 'POST') {
          criou = true;
          await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(criado) });
          return;
        }
        // Antes do POST a listagem demora (o lançamento é criado no meio dela) e
        // volta vazia; depois, já traz o lançamento novo.
        if (!criou) await new Promise((resolve) => setTimeout(resolve, 3000));
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(criou ? [criado] : []) });
      },
    );
    await abrirEm(page, '6', '2024');
    await expect(page.getByText('Carregando lançamentos...')).toBeVisible();

    await page.getByRole('button', { name: '+ Adicionar lançamento' }).click();
    await page.locator('#data_lancamento').fill('2024-06-05');
    await page.locator('#descricao').fill('Criado durante a carga');
    await page.locator('#valor').fill('1000');
    await page.getByRole('button', { name: 'Adicionar lançamento', exact: true }).click();

    await expect(page.getByRole('row', { name: /Criado durante a carga/ })).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('Carregando lançamentos...')).toHaveCount(0);
    await expect(page.getByText('Carregando sessões...')).toHaveCount(0);
  });

  test('lançamento de outro mês é salvo, mas não entra na lista do período filtrado', async ({ page }) => {
    await simularApi(page, { extrato: extratoLivre, lancamentos: [] });
    await page.route(
      (url) => /\/lancamentos-contabeis$/.test(url.pathname),
      async (route) => {
        if (route.request().method() !== 'POST') {
          await route.fallback();
          return;
        }
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({ ...lancamento, id: 'dddddddd-dddd-dddd-dddd-dddddddddddd', data_lancamento: '2024-07-03', descricao: 'Lançamento de julho' }),
        });
      },
    );
    await abrirEm(page, '6', '2024');

    await page.getByRole('button', { name: '+ Adicionar lançamento' }).click();
    await page.locator('#data_lancamento').fill('2024-07-03');
    await page.locator('#descricao').fill('Lançamento de julho');
    await page.locator('#valor').fill('10');
    await page.getByRole('button', { name: 'Adicionar lançamento', exact: true }).click();

    await expect(page.getByRole('dialog', { name: 'Novo lançamento' })).not.toBeVisible();
    await expect(page.locator('main').getByRole('status')).toHaveText('Lançamento salvo em 03/07/2024. Ele aparece ao filtrar Julho/2024.');
    await expect(page.getByRole('row', { name: /Lançamento de julho/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Nova conciliação' })).not.toBeVisible();
  });
});
