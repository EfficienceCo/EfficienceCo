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
    await expect(page.getByRole('button', { name: 'Enviar extrato OFX' })).toBeVisible();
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
// tela são reais. Os textos de erro são os que o backend devolve. Os helpers
// abaixo servem aos blocos da FRONT-CONC-1 e da FRONT-CONC-2.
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
  banco_nome: 'Bradesco',
  conta: '7654',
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

test.describe('BUG (FRONT-CONC-1) Conciliação: a tela não contradiz o extrato e explica o que falta (#770)', () => {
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
    // Banco pelo nome e conta pelos últimos dígitos (FRONT-CONC-3, #772).
    await expect(extrato).toContainText('Bradesco');
    await expect(extrato).toContainText('final 7654');
    await expect(extrato).not.toContainText('0237');
    await expect(extrato.getByRole('link', { name: 'Ver conciliação' })).toHaveAttribute(
      'href',
      new RegExp(`/dashboard/conciliacao/${CONCILIACAO_ID}\\?clienteId=`),
    );
    await expect(page.getByText(/Nenhum extrato enviado/)).not.toBeVisible();
    await expect(extrato.getByRole('button', { name: 'Enviar extrato OFX' })).not.toBeVisible();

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
    await expect(secaoExtrato(page).getByRole('button', { name: 'Enviar extrato OFX' })).toBeVisible();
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
      await expect(secaoExtrato(page).getByRole('button', { name: 'Enviar extrato OFX' })).toBeEnabled();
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

// FRONT-CONC-2 (#771). Criados já ligados, como os da FRONT-CONC-1: o test.fixme
// do TEST-FRONT-3 (#782) não existia quando a correção começou.
test.describe('BUG (FRONT-CONC-2) Conciliação: no celular Valor, Excluir e "Ver detalhes" aparecem e texto longo não estoura (#771)', () => {
  type Page = import('@playwright/test').Page;
  type Locator = import('@playwright/test').Locator;

  // 80 caracteres sem espaço (o "Como testar" da issue) e 500 (o teto do backend, #716).
  const SEM_ESPACO_80 = 'PAGAMENTOFORNECEDOR'.repeat(5).slice(0, 80);
  const SEM_ESPACO_500 = 'X'.repeat(500);
  const COM_ESPACOS = 'Pagamento de fornecedor de material de escritório referente ao pedido 4512 '.repeat(4).trim();

  const lancamentos = [
    { id: 'l1111111-1111-1111-1111-111111111111', data_lancamento: '2024-06-03', descricao: SEM_ESPACO_80, tipo: 'debito', valor: 1234.56, conciliado: false },
    { id: 'l2222222-2222-2222-2222-222222222222', data_lancamento: '2024-06-04', descricao: SEM_ESPACO_500, tipo: 'credito', valor: 98.7, conciliado: false },
    { id: 'l3333333-3333-3333-3333-333333333333', data_lancamento: '2024-06-05', descricao: COM_ESPACOS, tipo: 'debito', valor: 10, conciliado: false },
    { id: 'l4444444-4444-4444-4444-444444444444', data_lancamento: '2024-06-06', descricao: 'Tarifa bancária', tipo: 'debito', valor: 25, conciliado: true },
  ];

  const sessoes = [
    { id: 's1111111-1111-1111-1111-111111111111', status: 'concluida', criado_em: '2024-07-01T12:00:00.000Z', total_conciliadas: 3, total_transacoes: 4 },
    { id: 's2222222-2222-2222-2222-222222222222', status: 'em_andamento', criado_em: '2024-07-02T12:00:00.000Z', total_conciliadas: 0, total_transacoes: 4 },
    { id: 's3333333-3333-3333-3333-333333333333', status: 'concluida', criado_em: '2024-07-03T12:00:00.000Z', total_conciliadas: 4, total_transacoes: 4 },
  ];

  const LARGURAS = [375, 768, 1440];

  const secaoLancamentos = (page: Page) =>
    page.locator('section', { has: page.getByRole('heading', { name: 'Lançamentos Internos' }) });

  async function abrir(page: Page, largura: number) {
    await page.setViewportSize({ width: largura, height: largura === 375 ? 812 : 900 });
    await simularApi(page, { extrato: extratoLivre, lancamentos, conciliacoes: sessoes });
    await abrirEm(page, '6', '2024');
    await expect(secaoLancamentos(page).getByText('Carregando lançamentos...')).toHaveCount(0);
    await expect(secaoSessoes(page).getByText('Carregando sessões...')).toHaveCount(0);
  }

  // Nem a página nem nenhum bloco da tela rola na horizontal (a tabela antiga
  // rolava dentro do card, sem indicação, e escondia Valor e Excluir).
  async function semRolagemHorizontal(page: Page) {
    const vazamentos = await page.evaluate(() => {
      const achados: string[] = [];
      if (document.documentElement.scrollWidth > window.innerWidth) {
        achados.push(`página ${document.documentElement.scrollWidth} > ${window.innerWidth}`);
      }
      document.querySelectorAll('main section, main section *').forEach((elemento) => {
        const html = elemento as HTMLElement;
        if (html.offsetParent !== null && html.scrollWidth > html.clientWidth + 1 && getComputedStyle(html).overflowX !== 'visible') {
          achados.push(`${html.tagName}.${html.className} ${html.scrollWidth} > ${html.clientWidth}`);
        }
      });
      return achados;
    });
    expect(vazamentos).toEqual([]);
  }

  // O elemento cabe inteiro, na horizontal, dentro do container (o card da seção).
  async function cabeDentro(elemento: Locator, container: Locator) {
    const caixa = await elemento.boundingBox();
    const limite = await container.boundingBox();
    expect(caixa).not.toBeNull();
    expect(limite).not.toBeNull();
    expect(caixa!.x).toBeGreaterThanOrEqual(limite!.x - 0.5);
    expect(caixa!.x + caixa!.width).toBeLessThanOrEqual(limite!.x + limite!.width + 0.5);
  }

  test.beforeEach(async ({ page }) => {
    await login(page);
  });

  test('375 px: cada lançamento mostra Valor e Excluir, cada sessão mostra "Ver detalhes", sem rolagem horizontal', async ({ page }) => {
    await abrir(page, 375);
    const secao = secaoLancamentos(page);

    // Abaixo de lg a tabela larga sai da tela e da árvore de acessibilidade.
    await expect(secao.locator('table')).toBeHidden();
    await expect(secaoSessoes(page).locator('table')).toBeHidden();

    const cards = secao.getByRole('listitem');
    await expect(cards).toHaveCount(4);
    for (const [indice, valor] of ['R$ 1.234,56', 'R$ 98,70', 'R$ 10,00', 'R$ 25,00'].entries()) {
      const card = cards.nth(indice);
      await expect(card.getByText(valor, { exact: true })).toBeVisible();
      await cabeDentro(card.getByText(valor, { exact: true }), card);
    }

    // Excluir só nos não conciliados, e inteiro dentro do card.
    for (const indice of [0, 1, 2]) {
      const excluir = cards.nth(indice).getByRole('button', { name: 'Excluir' });
      await expect(excluir).toBeVisible();
      await cabeDentro(excluir, cards.nth(indice));
    }
    await expect(cards.nth(3).getByRole('button', { name: 'Excluir' })).toHaveCount(0);
    await expect(cards.nth(3).getByText('Conciliado', { exact: true })).toBeVisible();
    await expect(cards.nth(0).getByText('Não conciliado', { exact: true })).toBeVisible();
    await expect(cards.nth(0).getByText('Débito', { exact: true })).toBeVisible();
    await expect(cards.nth(1).getByText('Crédito', { exact: true })).toBeVisible();

    const cardsSessoes = secaoSessoes(page).getByRole('listitem');
    await expect(cardsSessoes).toHaveCount(3);
    for (const [indice, sessao] of sessoes.entries()) {
      const card = cardsSessoes.nth(indice);
      const link = card.getByRole('link', { name: 'Ver detalhes' });
      await expect(link).toBeVisible();
      await cabeDentro(link, card);
      await expect(link).toHaveAttribute('href', new RegExp(`/dashboard/conciliacao/${sessao.id}\\?clienteId=`));
    }
    await expect(cardsSessoes.nth(0)).toContainText('Concluída');
    await expect(cardsSessoes.nth(0)).toContainText('3 de 4');
    await expect(cardsSessoes.nth(1)).toContainText('Em andamento');

    await semRolagemHorizontal(page);
  });

  for (const largura of LARGURAS) {
    test(`${largura} px: descrição longa sem espaço não empurra Valor e Excluir para fora do card`, async ({ page }) => {
      await abrir(page, largura);
      const secao = secaoLancamentos(page);

      const excluir = secao.getByRole('button', { name: 'Excluir' }).filter({ visible: true });
      await expect(excluir).toHaveCount(3);
      for (let indice = 0; indice < 3; indice += 1) {
        await cabeDentro(excluir.nth(indice), secao);
      }
      for (const valor of ['R$ 1.234,56', 'R$ 98,70']) {
        const celula = secao.getByText(valor, { exact: true }).filter({ visible: true });
        await expect(celula).toHaveCount(1);
        await cabeDentro(celula, secao);
      }
      if (largura >= 1024) {
        await expect(secao.locator('table')).toBeVisible();
        await expect(secao.getByRole('columnheader', { name: 'Valor' })).toBeVisible();
        await cabeDentro(secao.getByRole('columnheader', { name: 'Ações' }), secao);
      }

      await semRolagemHorizontal(page);
    });
  }

  for (const largura of [375, 1440]) {
    test(`${largura} px: descrição longa aparece cortada, com "Ver mais" que mostra o texto inteiro`, async ({ page }) => {
      await abrir(page, largura);
      const secao = secaoLancamentos(page);

      // Linha (tabela) ou card visível que contém o texto.
      const item = (texto: string) => secao.locator('li, tr').filter({ visible: true }).filter({ hasText: texto });

      // As longas (com e sem espaço) cortam; "Tarifa bancária" cabe e não tem botão.
      await expect(item(SEM_ESPACO_500).getByRole('button', { name: 'Ver mais' })).toHaveCount(1);
      await expect(item(COM_ESPACOS).getByRole('button', { name: 'Ver mais' })).toHaveCount(1);
      await expect(item('Tarifa bancária').getByRole('button', { name: /Ver (mais|menos)/ })).toHaveCount(0);

      const descricao = secao.getByText(SEM_ESPACO_500, { exact: true }).filter({ visible: true });
      const alturaFechada = (await descricao.boundingBox())!.height;
      const botao = item(SEM_ESPACO_500).getByRole('button', { name: 'Ver mais' });
      await expect(botao).toHaveAttribute('aria-expanded', 'false');
      await botao.click();

      const botaoAberto = item(SEM_ESPACO_500).getByRole('button', { name: 'Ver menos' });
      await expect(botaoAberto).toHaveAttribute('aria-expanded', 'true');
      const caixaAberta = (await descricao.boundingBox())!;
      expect(caixaAberta.height).toBeGreaterThan(alturaFechada * 2);
      // Aberto, o texto inteiro cabe na caixa: nada fica escondido.
      expect(await descricao.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
      await cabeDentro(descricao, secao);
      await semRolagemHorizontal(page);

      await botaoAberto.click();
      await expect(secao.getByRole('button', { name: 'Ver menos' }).filter({ visible: true })).toHaveCount(0);
      expect((await descricao.boundingBox())!.height).toBeCloseTo(alturaFechada, 0);
    });
  }

  test('375 px: Excluir pelo card abre a confirmação e devolve o foco ao botão', async ({ page }) => {
    await abrir(page, 375);
    const card = secaoLancamentos(page).getByRole('listitem').nth(0);
    const excluir = card.getByRole('button', { name: 'Excluir' });
    await excluir.click();

    const dialog = page.getByRole('dialog', { name: 'Confirmar exclusão' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(SEM_ESPACO_80);
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(excluir).toBeFocused();
  });

  test('375 px: nome de arquivo longo sem espaço no erro do upload não estoura o card do extrato', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await simularApi(page, {
      extrato: null,
      upload: { status: 409, body: { erro: 'Este arquivo OFX já foi importado para este cliente' } },
    });
    await abrirEm(page, '6', '2024');

    const nome = `${'extrato_bancario_itau_conta_corrente_'.repeat(3)}junho.ofx`;
    await page.locator('input[type="file"]').setInputFiles({
      name: nome,
      mimeType: 'application/x-ofx',
      buffer: Buffer.from('<OFX>repetido</OFX>'),
    });

    const alerta = secaoExtrato(page).getByRole('alert');
    await expect(alerta).toContainText(`O arquivo ${nome} não foi importado.`);
    await cabeDentro(alerta, secaoExtrato(page));
    await semRolagemHorizontal(page);
  });

  test('1440 px: as tabelas seguem como antes e os cards ficam ocultos', async ({ page }) => {
    await abrir(page, 1440);
    const secao = secaoLancamentos(page);

    await expect(secao.getByRole('listitem')).toHaveCount(0);
    for (const coluna of ['Data', 'Descrição', 'Tipo', 'Valor', 'Conciliado?', 'Ações']) {
      await expect(secao.getByRole('columnheader', { name: coluna, exact: true })).toBeVisible();
    }
    const linha = secao.getByRole('row', { name: /Tarifa bancária/ });
    await expect(linha.getByText('R$ 25,00')).toBeVisible();
    await expect(linha.getByText('Sim', { exact: true })).toBeVisible();

    const sessoesTabela = secaoSessoes(page);
    await expect(sessoesTabela.getByRole('listitem')).toHaveCount(0);
    await expect(sessoesTabela.getByRole('link', { name: 'Ver detalhes' })).toHaveCount(3);
    await expect(sessoesTabela.getByRole('row', { name: /3 \/ 4/ })).toBeVisible();
  });
});

// FRONT-CONC-3 (#772). Criados já ligados, como os da FRONT-CONC-1 e 2: o test.fixme do
// TEST-FRONT-3 (#782) não existia. A revisão usa a API simulada abaixo; o login e a tela
// são reais.
type DetalheRevisao = {
  status?: string;
  extrato?: Record<string, unknown> | null;
};

const bradesco = { banco: '0237', banco_nome: 'Bradesco', conta: '7654' };
const itau = { banco: '0341', banco_nome: 'Itaú', conta: '0021' };

function detalheRevisao({ status = 'em_andamento', extrato = bradesco }: DetalheRevisao = {}) {
  return {
    id: CONCILIACAO_ID,
    status,
    mes: 6,
    ano: 2024,
    extrato,
    total_transacoes: 1,
    total_conciliadas: 1,
    total_pendentes: 0,
    pares: {
      automatico: [
        {
          id: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
          transacao: { data_lancamento: '2024-06-05', descricao: 'PAGAMENTO FORNECEDOR', valor: -1000, tipo: 'debito' },
          lancamento: { ...lancamento },
        },
      ],
      provavel: [],
      sem_par: [],
    },
  };
}

// Concluir responde quando `liberarConclusao` é chamado: dá para testar o modal no meio da ação.
async function simularRevisao(page: import('@playwright/test').Page, detalhe = detalheRevisao()) {
  let liberarConclusao: () => void = () => {};
  const conclusaoLiberada = new Promise<void>((resolve) => {
    liberarConclusao = resolve;
  });
  let atual = detalhe;
  await page.route(
    (url) => new RegExp(`/conciliacoes/${CONCILIACAO_ID}$`).test(url.pathname),
    async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(atual) });
    },
  );
  await page.route(
    (url) => /\/conciliacoes\/[^/]+\/concluir$/.test(url.pathname),
    async (route) => {
      await conclusaoLiberada;
      atual = { ...atual, status: 'concluida' };
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: CONCILIACAO_ID, status: 'concluida' }) });
    },
  );
  return { liberarConclusao };
}

async function abrirRevisao(page: import('@playwright/test').Page) {
  await page.goto(`/dashboard/conciliacao/${CONCILIACAO_ID}`);
  await expect(page.getByRole('heading', { name: 'Revisão da conciliação' })).toBeVisible();
}

// Elementos focáveis fora do diálogo que não estão inertes. Com o modal aberto, tem que ser
// nenhum: nem a página, nem o menu lateral, nem o cabeçalho do AppShell.
async function focaveisForaDoDialogo(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"]');
    const seletor =
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    return Array.from(document.querySelectorAll<HTMLElement>(seletor))
      .filter((el) => !dialog?.contains(el) && !el.closest('[inert]'))
      .map((el) => el.outerHTML.slice(0, 80));
  });
}

const focoDentroDoDialogo = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"]');
    return Boolean(dialog && dialog.contains(document.activeElement));
  });

test.describe('BUG (FRONT-CONC-3) Conciliação: modal "Concluir" acessível pelo teclado e banco pelo nome (#772)', () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
  });

  test('Concluir abre um diálogo com foco dentro; Esc fecha e devolve o foco ao botão', async ({ page }) => {
    await simularRevisao(page);
    await abrirRevisao(page);

    const botao = page.getByRole('button', { name: 'Concluir conciliação' });
    await botao.focus();
    await page.keyboard.press('Enter');

    const dialog = page.getByRole('dialog', { name: 'Concluir conciliação' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    // Texto do resumo da TELA-CONC-REV (#775), que substituiu "Deseja realmente concluir...?".
    await expect(dialog).toHaveAccessibleDescription(/Depois de concluir, as decisões não podem ser alteradas\./);
    expect(await focoDentroDoDialogo(page)).toBe(true);

    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(botao).toBeFocused();
  });

  test('Tab e Shift+Tab ficam presos no diálogo', async ({ page }) => {
    await simularRevisao(page);
    await abrirRevisao(page);
    await page.getByRole('button', { name: 'Concluir conciliação' }).click();
    const dialog = page.getByRole('dialog', { name: 'Concluir conciliação' });
    await expect(dialog).toBeVisible();

    for (let i = 0; i < 5; i += 1) {
      await page.keyboard.press('Tab');
      expect(await focoDentroDoDialogo(page)).toBe(true);
    }
    for (let i = 0; i < 5; i += 1) {
      await page.keyboard.press('Shift+Tab');
      expect(await focoDentroDoDialogo(page)).toBe(true);
    }
  });

  test('com o diálogo aberto o fundo fica inerte, inclusive o menu lateral; ao fechar, volta ao normal', async ({ page }) => {
    await simularRevisao(page);
    await abrirRevisao(page);
    const ocultosAntes = await page.locator('[aria-hidden="true"]').count();
    const menuContabil = page.getByRole('link', { name: 'Contábil', exact: true });
    await expect(menuContabil).toHaveCount(1);
    const botao = page.getByRole('button', { name: 'Concluir conciliação' });
    await botao.click();
    await expect(page.getByRole('dialog', { name: 'Concluir conciliação' })).toBeVisible();

    expect(await focaveisForaDoDialogo(page)).toEqual([]);
    // O menu lateral (fora do <div> da página) também sai da árvore de acessibilidade.
    await expect(menuContabil).toHaveCount(0);

    await page.getByRole('button', { name: 'Cancelar' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('[inert]')).toHaveCount(0);
    await expect(page.locator('[aria-hidden="true"]')).toHaveCount(ocultosAntes);
    await expect(menuContabil).toHaveCount(1);
    await expect(botao).toBeFocused();
  });

  test('durante a conclusão Esc não fecha; concluída, o foco vai para o download do relatório', async ({ page }) => {
    const { liberarConclusao } = await simularRevisao(page);
    await abrirRevisao(page);
    await page.getByRole('button', { name: 'Concluir conciliação' }).click();
    const dialog = page.getByRole('dialog', { name: 'Concluir conciliação' });

    await dialog.getByRole('button', { name: 'Concluir conciliação' }).click();
    await expect(dialog.getByRole('button', { name: 'Concluindo...' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();

    liberarConclusao();
    await expect(dialog).not.toBeVisible();
    await expect(page.getByRole('button', { name: 'Baixar relatório (PDF)' })).toBeFocused();
  });

  test('breadcrumb da revisão mostra o nome do banco e o final da conta, não o código', async ({ page }) => {
    await simularRevisao(page);
    await abrirRevisao(page);

    const trilha = page.locator('main nav').first();
    await expect(trilha).toContainText('Bradesco · conta final 7654 — Junho/2024');
    await expect(trilha).not.toContainText('0237');
  });

  test('dois extratos de bancos diferentes: cada revisão mostra o seu banco', async ({ page }) => {
    let extrato: Record<string, unknown> = itau;
    await page.route(
      (url) => new RegExp(`/conciliacoes/${CONCILIACAO_ID}$`).test(url.pathname),
      async (route) => {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(detalheRevisao({ extrato })) });
      },
    );

    await abrirRevisao(page);
    const trilha = page.locator('main nav').first();
    await expect(trilha).toContainText('Itaú · conta final 0021 — Junho/2024');

    extrato = { banco: '999', banco_nome: '999', conta: '1234' };
    await page.reload();
    await expect(trilha).toContainText('999 · conta final 1234 — Junho/2024');
  });

  test('tela principal: o card do extrato mostra o nome do banco e o final da conta', async ({ page }) => {
    await simularApi(page, { extrato: { ...extratoLivre, ...itau }, lancamentos: [lancamento] });
    await abrirEm(page, '6', '2024');

    const extrato = secaoExtrato(page);
    await expect(extrato).toContainText('Itaú');
    await expect(extrato).toContainText('final 0021');
    await expect(extrato).not.toContainText('0341');
  });

  test('tela principal: com o modal de lançamento aberto, o menu lateral também fica inerte', async ({ page }) => {
    await simularApi(page, { extrato: extratoLivre, lancamentos: [lancamento] });
    await abrirEm(page, '6', '2024');

    await page.getByRole('button', { name: 'Adicionar lançamento' }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(await focaveisForaDoDialogo(page)).toEqual([]);

    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('[inert]')).toHaveCount(0);
  });
});

// TELA-CONC (#774). Criados já ligados, como os blocos da FRONT-CONC-1, 2 e 3: o
// test.fixme do TEST-FRONT-3 (#782) não existe. Login real, API simulada.
// Mesmo padrão de clientes-regime.spec.ts: o perfil sai do payload do token, e
// a API é simulada, então a assinatura não é conferida. Usado pela TELA-CONC e pela TELA-CONC-REV.
function tokenAdminEfficience() {
  const payload = Buffer.from(JSON.stringify({
    sub: 'admin-playwright',
    id: 'admin-playwright',
    email: 'admin@teste.local',
    perfil: 'admin_efficience',
    exp: Math.floor(Date.now() / 1000) + 3600,
  })).toString('base64url');
  return `e30.${payload}.assinatura`;
}

test.describe('BUG (TELA-CONC) Conciliação: tela principal sem inglês, sem contradição e com saída para erro (#774)', () => {
  type Page = import('@playwright/test').Page;

  const SEM_CONEXAO = 'Não foi possível falar com o servidor. Verifique sua conexão e tente novamente.';
  const secaoLancamentos = (page: Page) =>
    page.locator('section', { has: page.getByRole('heading', { name: 'Lançamentos Internos' }) });

  test.beforeEach(async ({ page }) => {
    await login(page);
  });

  test('backend fora do ar: mensagem em português, sem "Nenhum extrato enviado", e "Tentar de novo" recarrega', async ({ page }) => {
    let foraDoAr = true;
    await simularApi(page, { extrato: extratoLivre, lancamentos: [lancamento], conciliacoes: [] });
    // Registrada depois, tem prioridade: derruba as consultas até "voltar o servidor".
    await page.route(
      (url) => /\/(conciliacoes\/extrato|conciliacoes|lancamentos-contabeis)$/.test(url.pathname),
      async (route) => {
        if (foraDoAr && route.request().method() === 'GET') {
          await route.abort('connectionrefused');
          return;
        }
        await route.fallback();
      },
    );
    await abrirEm(page, '6', '2024');

    await expect(secaoLancamentos(page)).toContainText(SEM_CONEXAO);
    await expect(secaoExtrato(page)).toContainText(SEM_CONEXAO);
    await expect(secaoSessoes(page)).toContainText(SEM_CONEXAO);
    await expect(page.locator('main')).not.toContainText('Network Error');
    // Sem resposta, a tela não sabe se há extrato: não pode afirmar que não há.
    await expect(secaoExtrato(page)).not.toContainText('Nenhum extrato enviado');

    foraDoAr = false;
    await secaoLancamentos(page).getByRole('button', { name: 'Tentar de novo' }).click();
    await expect(secaoLancamentos(page).getByRole('row', { name: /Pagamento fornecedor/ })).toBeVisible();
    await expect(secaoSessoes(page)).not.toContainText(SEM_CONEXAO);
    await expect(secaoSessoes(page)).toContainText('Nenhuma sessão de conciliação para o período.');

    await secaoExtrato(page).getByRole('button', { name: 'Tentar de novo' }).click();
    await expect(secaoExtrato(page)).toContainText('10 transações importadas');
    await expect(secaoExtrato(page)).not.toContainText(SEM_CONEXAO);
  });

  test('modal de lançamento barra ano com mais de 4 dígitos e valor acima do teto, sem chamar a API', async ({ page }) => {
    await simularApi(page, { extrato: extratoLivre, lancamentos: [lancamento] });
    const envios: string[] = [];
    page.on('request', (requisicao) => {
      if (requisicao.method() === 'POST' && /\/lancamentos-contabeis$/.test(new URL(requisicao.url()).pathname)) {
        envios.push(requisicao.postData() ?? '');
      }
    });
    await abrirEm(page, '6', '2024');

    await page.getByRole('button', { name: '+ Adicionar lançamento' }).click();
    const dialog = page.getByRole('dialog', { name: 'Novo lançamento' });
    // O Chrome aceita até 6 dígitos no ano do campo de data e o valor vira
    // "20245-06-05"; o fill do Playwright recusa esse valor num type="date".
    await page.locator('#data_lancamento').evaluate((campo: HTMLInputElement) => {
      campo.type = 'text';
    });
    await page.locator('#data_lancamento').fill('20245-06-05');
    await page.locator('#descricao').fill('Ano com cinco dígitos');
    await page.locator('#valor').fill('10');
    await dialog.getByRole('button', { name: 'Adicionar lançamento', exact: true }).click();
    await expect(dialog).toContainText('Informe uma data válida, com o ano em 4 dígitos.');

    await page.locator('#data_lancamento').fill('2024-06-05');
    await page.locator('#valor').fill('10000000000000');
    await dialog.getByRole('button', { name: 'Adicionar lançamento', exact: true }).click();
    await expect(dialog).toContainText('O valor pode ser no máximo R$ 9.999.999.999.999,99.');

    await expect(dialog).not.toContainText('data_lancamento');
    expect(envios).toEqual([]);
  });

  test('409 em "Nova conciliação" recarrega o período: o botão some e a sessão criada em outra aba aparece', async ({ page }) => {
    const estado: Estado = { extrato: extratoLivre, lancamentos: [lancamento], conciliacoes: [] };
    await simularApi(page, estado);
    await page.route(
      (url) => /\/conciliacoes$/.test(url.pathname),
      async (route) => {
        if (route.request().method() !== 'POST') {
          await route.fallback();
          return;
        }
        // Outra aba criou a sessão deste extrato um instante antes.
        estado.extrato = {
          ...extratoLivre,
          conciliacao: { id: CONCILIACAO_ID, status: 'em_andamento', criado_em: '2026-10-12T18:45:00.000Z' },
        };
        estado.conciliacoes = [
          {
            id: CONCILIACAO_ID, mes: 6, ano: 2024, status: 'em_andamento', total_transacoes: 10, total_conciliadas: 0,
            criado_em: '2026-10-12T18:45:00.000Z', extrato: { banco: '0237', banco_nome: 'Bradesco', conta: '7654' },
          },
        ];
        await route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({ erro: 'Este extrato já tem uma conciliação associada (em andamento ou concluída)' }),
        });
      },
    );
    await abrirEm(page, '6', '2024');

    await secaoSessoes(page).getByRole('button', { name: 'Nova conciliação' }).click();
    await expect(secaoSessoes(page)).toContainText('Este extrato já tem uma conciliação associada');
    await expect(secaoSessoes(page).getByRole('button', { name: 'Nova conciliação' })).toHaveCount(0);
    await expect(secaoExtrato(page).getByRole('link', { name: 'Ver conciliação' })).toBeVisible();
    await expect(secaoSessoes(page).getByRole('link', { name: 'Ver detalhes' })).toHaveCount(1);
    await expect(secaoSessoes(page)).not.toContainText('Nenhuma sessão de conciliação');

    // O erro é do período em que aconteceu: trocar de mês o apaga.
    await page.getByLabel('Mês').selectOption('7');
    await expect(secaoSessoes(page)).not.toContainText('Este extrato já tem uma conciliação associada');
  });

  for (const largura of [375, 1440]) {
    test(`lista de sessões mostra o banco e o final da conta de cada sessão (${largura} px)`, async ({ page }) => {
      await page.setViewportSize({ width: largura, height: largura === 375 ? 812 : 900 });
      await simularApi(page, {
        extrato: extratoLivre,
        lancamentos: [lancamento],
        conciliacoes: [
          {
            id: CONCILIACAO_ID, mes: 6, ano: 2024, status: 'em_andamento', total_transacoes: 10, total_conciliadas: 4,
            criado_em: '2026-10-12T18:45:00.000Z', extrato: { banco: '0237', banco_nome: 'Bradesco', conta: '7654' },
          },
          {
            id: 'cccccccc-cccc-cccc-cccc-ccccccccccc2', mes: 6, ano: 2024, status: 'concluida', total_transacoes: 8,
            total_conciliadas: 8, criado_em: '2026-10-10T10:00:00.000Z', extrato: { banco: '0341', banco_nome: 'Itaú', conta: '0021' },
          },
        ],
      });
      await abrirEm(page, '6', '2024');

      const sessoes = secaoSessoes(page);
      await expect(sessoes.getByText('Bradesco · conta final 7654').filter({ visible: true })).toHaveCount(1);
      await expect(sessoes.getByText('Itaú · conta final 0021').filter({ visible: true })).toHaveCount(1);
      await expect(sessoes).not.toContainText('0341');
      if (largura === 1440) {
        await expect(sessoes.getByRole('columnheader', { name: 'Conta', exact: true })).toBeVisible();
        await expect(sessoes.getByRole('columnheader', { name: 'Iniciada em', exact: true })).toBeVisible();
      }
    });
  }

  test('modal de exclusão: descrição longa sem espaços não sai do diálogo em 375 px', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await simularApi(page, { extrato: extratoLivre, lancamentos: [{ ...lancamento, descricao: 'X'.repeat(500) }] });
    await abrirEm(page, '6', '2024');

    await secaoLancamentos(page).getByRole('button', { name: 'Excluir' }).filter({ visible: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Confirmar exclusão' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Ver mais' })).toBeVisible();
    const vazamentos = await dialog.evaluate((raiz) =>
      [raiz, ...raiz.querySelectorAll('*')]
        .filter((elemento) => elemento.scrollWidth > elemento.clientWidth + 1)
        .map((elemento) => `${elemento.tagName} ${elemento.scrollWidth} > ${elemento.clientWidth}`),
    );
    expect(vazamentos).toEqual([]);
    await expect(dialog).toContainText('R$ 1.000,00');
  });

  test('lista longa mostra os 20 lançamentos mais recentes e "Mostrar todos"; trocar de mês volta aos 20', async ({ page }) => {
    const muitos = Array.from({ length: 25 }, (_, indice) => ({
      ...lancamento,
      id: `bbbbbbbb-bbbb-bbbb-bbbb-${String(indice).padStart(12, '0')}`,
      data_lancamento: `2024-06-${String(25 - indice).padStart(2, '0')}`,
      descricao: `Lançamento número ${indice + 1}`,
    }));
    await simularApi(page, { extrato: extratoLivre, lancamentos: muitos });
    await abrirEm(page, '6', '2024');

    const secao = secaoLancamentos(page);
    const linhas = secao.locator('tbody tr');
    await expect(linhas).toHaveCount(20);
    await expect(secao).toContainText('Mostrando os 20 lançamentos mais recentes de 25.');
    await expect(secao.getByRole('row', { name: /Lançamento número 21\b/ })).toHaveCount(0);

    const mostrarTodos = secao.getByRole('button', { name: 'Mostrar todos os 25 lançamentos' });
    await expect(mostrarTodos).toHaveAttribute('aria-expanded', 'false');
    await mostrarTodos.click();
    await expect(linhas).toHaveCount(25);
    await expect(secao.getByRole('button', { name: 'Mostrar só os 20 mais recentes' })).toHaveAttribute('aria-expanded', 'true');

    await page.getByLabel('Mês').selectOption('7');
    await expect(linhas).toHaveCount(20);
  });

  test('admin_efficience: erro na lista de clientes tem "Tentar de novo" e destrava o seletor', async ({ page }) => {
    let falhar = true;
    await page.route(
      (url) => /\/clientes$/.test(url.pathname),
      async (route) => {
        if (falhar) {
          await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ erro: 'Erro ao listar clientes' }) });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([{ id: 'dddddddd-dddd-dddd-dddd-dddddddddddd', nome: 'Padaria Aurora' }]),
        });
      },
    );
    await simularApi(page, { extrato: extratoLivre, lancamentos: [lancamento] });
    await page.addInitScript((token) => window.localStorage.setItem('token', token), tokenAdminEfficience());
    await page.goto('/dashboard/contabil/conciliacao');

    await expect(page.locator('main')).toContainText('Erro ao listar clientes');
    const seletorCliente = page.locator('main select').first();
    await expect(seletorCliente).toBeDisabled();

    falhar = false;
    await page.getByRole('button', { name: 'Tentar de novo' }).click();
    await expect(seletorCliente).toBeEnabled();
    await expect(page.locator('main')).not.toContainText('Erro ao listar clientes');
    await seletorCliente.selectOption({ label: 'Padaria Aurora' });
    await expect(secaoExtrato(page)).toContainText('10 transações importadas');
  });
});

// TELA-CONC-REV (#775): a revisão (/dashboard/conciliacao/[id]) depois do 409 de confirmar/rejeitar em
// paralelo (PR #711), com texto longo, sem inglês e com o resumo no modal "Concluir". Criados já ligados,
// como os blocos anteriores: o TEST-FRONT-3 (#782) não tem estes casos. Login real, API simulada.
test.describe('BUG (TELA-CONC-REV) Conciliação: revisão trata 409, texto longo e conclui sabendo o que fica de fora (#775)', () => {
  type Page = import('@playwright/test').Page;
  type Resposta = { status: number; body: unknown };

  const SEM_CONEXAO = 'Não foi possível falar com o servidor. Verifique sua conexão e tente novamente.';
  const PAR_JA_DECIDIDO = 'Este par já foi decidido em outra aba ou por outra pessoa. A revisão foi atualizada com a decisão registrada.';
  const JA_CONCLUIDA = 'Esta conciliação foi concluída em outra aba ou por outra pessoa. A revisão foi atualizada.';
  const LONGO = (letra: string) => letra.repeat(300);

  const tx = (id: string, data: string, descricao: string, valor: number) => ({ id, data_lancamento: data, descricao, valor });
  const lanc = (id: string, data: string, descricao: string, valor: number) => ({ id, data_lancamento: data, descricao, valor: Math.abs(valor) });
  const provavel = (id: string, descricao: string, valor: number, dia: number) => ({
    id,
    confianca: 'provavel',
    confirmado_em: null as string | null,
    transacao: tx(`t-${id}`, `2024-06-${String(dia).padStart(2, '0')}`, `BANCO ${descricao}`, valor),
    lancamento: lanc(`l-${id}`, `2024-06-${String(dia - 2).padStart(2, '0')}`, `Lançamento ${descricao}`, valor),
  });

  type Opcoes = { status?: string; provaveis?: number; textoLongo?: boolean; semPar?: boolean };
  function detalhe({ status = 'em_andamento', provaveis = 2, textoLongo = false, semPar = true }: Opcoes = {}) {
    const texto = (normal: string, letra: string) => (textoLongo ? LONGO(letra) : normal);
    return {
      id: CONCILIACAO_ID,
      status,
      mes: 6,
      ano: 2024,
      extrato: bradesco,
      total_transacoes: 6,
      pares: {
        automatico: [
          { id: 'a1', confianca: 'automatico', transacao: tx('t1', '2024-06-05', texto('PAGTO FORNECEDOR', 'A'), -1000), lancamento: lanc('l1', '2024-06-05', texto('Pagamento fornecedor', 'B'), -1000) },
          { id: 'a2', confianca: 'automatico', transacao: tx('t2', '2024-06-10', 'TED RECEBIDA', 2450.5), lancamento: lanc('l2', '2024-06-10', 'Recebimento cliente', 2450.5) },
        ],
        provavel: [
          { ...provavel('p1', textoLongo ? LONGO('C') : 'PIX JOSE', 890.15, 18) },
          provavel('p2', 'CONTA DE LUZ', -42.9, 17),
        ].slice(0, provaveis),
        sem_par: semPar
          ? [
              { id: 's1', confianca: 'sem_par', transacao: tx('t6', '2024-06-05', texto('SAQUE CAIXA', 'E'), -300), lancamento: null },
              { id: 's2', confianca: 'sem_par', transacao: tx('t7', '2024-06-28', 'RENDIMENTO', 33.33), lancamento: null },
              { id: 's3', confianca: 'sem_par', transacao: null, lancamento: lanc('l6', '2024-06-15', texto('Material de escritório', 'F'), -75) },
            ]
          : [],
      },
    };
  }

  type Estado = {
    detalhe: ReturnType<typeof detalhe>;
    carregar?: (() => Resposta | 'abortar') | null;
    acaoPar?: (acao: string, parId: string) => Promise<Resposta> | Resposta;
    concluir?: () => Resposta;
    relatorio?: () => Resposta | 'abortar';
    requisicoesDetalhe: string[];
  };

  async function simularRevisaoCompleta(page: Page, estado: Estado) {
    await page.route(
      (url) => new RegExp(`/conciliacoes/${CONCILIACAO_ID}$`).test(url.pathname),
      async (route) => {
        estado.requisicoesDetalhe.push(route.request().url());
        const resposta = estado.carregar?.();
        if (resposta === 'abortar') {
          await route.abort('connectionrefused');
          return;
        }
        const { status, body } = resposta ?? { status: 200, body: estado.detalhe };
        await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      },
    );
    await page.route(
      (url) => /\/pares\/[^/]+\/(confirmar|rejeitar)$/.test(url.pathname),
      async (route) => {
        const partes = new URL(route.request().url()).pathname.split('/');
        const acao = partes.pop() as string;
        const parId = partes.pop() as string;
        const { status, body } = await (estado.acaoPar?.(acao, parId) ?? { status: 200, body: { id: parId } });
        await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      },
    );
    await page.route(
      (url) => /\/conciliacoes\/[^/]+\/concluir$/.test(url.pathname),
      async (route) => {
        const { status, body } = estado.concluir?.() ?? { status: 200, body: { status: 'concluida' } };
        await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      },
    );
    await page.route(
      (url) => /\/conciliacoes\/[^/]+\/relatorio$/.test(url.pathname),
      async (route) => {
        const resposta = estado.relatorio?.() ?? { status: 500, body: { erro: 'Erro ao gerar relatório da conciliação' } };
        if (resposta === 'abortar') {
          await route.abort('connectionrefused');
          return;
        }
        await route.fulfill({ status: resposta.status, contentType: 'application/json', body: JSON.stringify(resposta.body) });
      },
    );
  }

  const novoEstado = (opcoes: Opcoes = {}): Estado => ({ detalhe: detalhe(opcoes), requisicoesDetalhe: [] });
  const secao = (page: Page, titulo: string) =>
    page.locator('main section', { has: page.getByRole('heading', { name: titulo, exact: true }) });
  // Em 1440 px a tabela é a visível; os cards (lg:hidden) ficam fora da árvore de acessibilidade.
  const linhaDoPar = (page: Page, texto: string) => secao(page, 'Provável').getByRole('row', { name: new RegExp(texto) });

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await login(page);
  });

  test('409 ao confirmar (par decidido em outra aba): explica, atualiza a revisão e não deixa o par com botões', async ({ page }) => {
    const estado = novoEstado();
    estado.acaoPar = () => {
      // A outra aba confirmou primeiro: no banco o par já está confirmado.
      const p1 = { ...estado.detalhe.pares.provavel[0], confirmado_em: '2026-12-21T10:00:00Z' };
      estado.detalhe = { ...estado.detalhe, pares: { ...estado.detalhe.pares, provavel: [p1, estado.detalhe.pares.provavel[1]] } };
      return { status: 409, body: { erro: 'Par não está disponível para confirmação' } };
    };
    await simularRevisaoCompleta(page, estado);
    await abrirRevisao(page);

    await linhaDoPar(page, 'PIX JOSE').getByRole('button', { name: 'Confirmar' }).click();

    await expect(secao(page, 'Provável').getByRole('status')).toHaveText(PAR_JA_DECIDIDO);
    await expect(linhaDoPar(page, 'PIX JOSE')).toHaveCount(0);
    await expect(secao(page, 'Provável')).toContainText('1 sem decisão');
    await expect(page.getByText('3 de 6 transações conciliadas')).toBeVisible();
    await expect(page.locator('main')).not.toContainText('Par não está disponível');
  });

  test('409 ao rejeitar: a revisão mostra o par onde ele está agora (sem par) e a mensagem clara', async ({ page }) => {
    const estado = novoEstado();
    estado.acaoPar = () => {
      // A outra aba rejeitou: o par virou dois itens sem par.
      const [p1, p2] = estado.detalhe.pares.provavel;
      estado.detalhe = {
        ...estado.detalhe,
        pares: {
          ...estado.detalhe.pares,
          provavel: [p2],
          sem_par: [
            ...estado.detalhe.pares.sem_par,
            { id: 'p1', confianca: 'sem_par', transacao: p1.transacao, lancamento: null },
            { id: 'p1-l', confianca: 'sem_par', transacao: null, lancamento: p1.lancamento },
          ],
        },
      };
      return { status: 409, body: { erro: 'Par não está disponível para rejeição' } };
    };
    await simularRevisaoCompleta(page, estado);
    await abrirRevisao(page);

    await linhaDoPar(page, 'PIX JOSE').getByRole('button', { name: 'Rejeitar' }).click();

    await expect(secao(page, 'Provável').getByRole('status')).toHaveText(PAR_JA_DECIDIDO);
    await expect(linhaDoPar(page, 'PIX JOSE')).toHaveCount(0);
    await expect(secao(page, 'Sem par').getByRole('row', { name: /BANCO PIX JOSE/ })).toBeVisible();
    await expect(secao(page, 'Sem par').getByRole('row', { name: /Lançamento PIX JOSE/ })).toBeVisible();
    await expect(page.locator('main')).not.toContainText('Par não está disponível');
  });

  test('dois pares em ação ao mesmo tempo: terminar o primeiro não reativa os botões do segundo', async ({ page }) => {
    const estado = novoEstado();
    const liberar: Record<string, () => void> = {};
    estado.acaoPar = (_acao, parId) =>
      new Promise<Resposta>((resolve) => {
        liberar[parId] = () => resolve({ status: 200, body: { id: parId } });
      });
    await simularRevisaoCompleta(page, estado);
    await abrirRevisao(page);

    await linhaDoPar(page, 'PIX JOSE').getByRole('button', { name: 'Confirmar' }).click();
    await linhaDoPar(page, 'CONTA DE LUZ').getByRole('button', { name: 'Confirmar' }).click();
    await expect.poll(() => Object.keys(liberar).length).toBe(2);
    // O primeiro par segue em ação enquanto o segundo começa.
    await expect(linhaDoPar(page, 'PIX JOSE').getByRole('button').first()).toBeDisabled();

    liberar.p1();
    await expect(linhaDoPar(page, 'PIX JOSE')).toHaveCount(0);
    await expect(linhaDoPar(page, 'CONTA DE LUZ').getByRole('button').first()).toBeDisabled();
    await expect(linhaDoPar(page, 'CONTA DE LUZ').getByRole('button').last()).toBeDisabled();

    liberar.p2();
    await expect(secao(page, 'Provável')).toContainText('Nenhum par provável pendente de decisão.');
  });

  test('concluir quando outra aba já concluiu: o modal fecha, a tela mostra Concluída e o foco vai para o relatório', async ({ page }) => {
    const estado = novoEstado({ provaveis: 0 });
    estado.concluir = () => {
      estado.detalhe = { ...estado.detalhe, status: 'concluida' };
      return { status: 409, body: { erro: 'Conciliação já foi concluída' } };
    };
    await simularRevisaoCompleta(page, estado);
    await abrirRevisao(page);

    await page.getByRole('button', { name: 'Concluir conciliação' }).click();
    const dialog = page.getByRole('dialog', { name: 'Concluir conciliação' });
    await dialog.getByRole('button', { name: 'Concluir conciliação' }).click();

    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: JA_CONCLUIDA })).toBeVisible();
    await expect(page.getByText('Concluída', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Baixar relatório (PDF)' })).toBeFocused();
    await expect(page.getByRole('button', { name: 'Concluir conciliação' })).toHaveCount(0);
  });

  test('backend fora do ar: mensagem em português e "Tentar de novo" carrega a revisão', async ({ page }) => {
    const estado = novoEstado();
    let foraDoAr = true;
    estado.carregar = () => (foraDoAr ? 'abortar' : null);
    await simularRevisaoCompleta(page, estado);
    await page.goto(`/dashboard/conciliacao/${CONCILIACAO_ID}`);

    await expect(page.locator('main')).toContainText(SEM_CONEXAO);
    await expect(page.locator('main')).not.toContainText('Network Error');

    foraDoAr = false;
    await page.getByRole('button', { name: 'Tentar de novo' }).click();
    await expect(page.getByText('2 de 6 transações conciliadas')).toBeVisible();
    await expect(page.locator('main')).not.toContainText(SEM_CONEXAO);
  });

  test('admin_efficience sem cliente na URL: explica como abrir, sem chamar a API nem mostrar "cliente_id"', async ({ page }) => {
    const estado = novoEstado();
    estado.carregar = () => ({ status: 400, body: { erro: 'cliente_id é obrigatório' } });
    await simularRevisaoCompleta(page, estado);
    await page.addInitScript((token) => window.localStorage.setItem('token', token), tokenAdminEfficience());
    await page.goto(`/dashboard/conciliacao/${CONCILIACAO_ID}`);

    await expect(page.locator('main')).toContainText('escolha o cliente na tela de Conciliação');
    await expect(page.getByRole('link', { name: 'Ir para Conciliação Bancária' })).toBeVisible();
    await expect(page.locator('main')).not.toContainText('cliente_id');
    expect(estado.requisicoesDetalhe).toEqual([]);
  });

  for (const largura of [375, 768, 1440]) {
    test(`texto longo sem espaços em ${largura} px não alarga a página nem tira Valor e ações da tela`, async ({ page }) => {
      await page.setViewportSize({ width: largura, height: 900 });
      await simularRevisaoCompleta(page, novoEstado({ textoLongo: true }));
      await abrirRevisao(page);
      await page.getByRole('button', { name: 'Ver pares' }).click();

      const larguraPagina = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(larguraPagina).toBeLessThanOrEqual(largura);
      // Nenhuma tabela ou card visível passa da largura do seu cartão.
      const estouros = await page.evaluate(() =>
        Array.from(document.querySelectorAll<HTMLElement>('main section table, main section article'))
          .filter((el) => el.offsetParent !== null)
          .filter((el) => {
            const cartao = el.closest('section') as HTMLElement;
            return el.getBoundingClientRect().right > cartao.getBoundingClientRect().right + 1;
          }).length,
      );
      expect(estouros).toBe(0);
      await expect(page.getByRole('button', { name: 'Ver mais' }).first()).toBeVisible();
      const confirmar = await page.getByRole('button', { name: 'Confirmar' }).first().boundingBox();
      expect((confirmar?.x ?? 0) + (confirmar?.width ?? 0)).toBeLessThanOrEqual(largura);
    });
  }

  test('"Concluir" desabilitado mostra o motivo na tela, ligado ao botão', async ({ page }) => {
    await simularRevisaoCompleta(page, novoEstado());
    await abrirRevisao(page);

    const botao = page.getByRole('button', { name: 'Concluir conciliação' });
    await expect(botao).toBeDisabled();
    const motivo = page.getByText('Para concluir, confirme ou rejeite os 2 pares prováveis abaixo.');
    await expect(motivo).toBeVisible();
    await expect(botao).toHaveAttribute('aria-describedby', (await motivo.getAttribute('id')) as string);
  });

  test('modal "Concluir" resume o que fica conciliado e o que fica sem par antes do passo sem volta', async ({ page }) => {
    const estado = novoEstado({ provaveis: 0 });
    await simularRevisaoCompleta(page, estado);
    await abrirRevisao(page);

    await page.getByRole('button', { name: 'Concluir conciliação' }).click();
    const dialog = page.getByRole('dialog', { name: 'Concluir conciliação' });
    await expect(dialog).toContainText('2 de 6 transações conciliadas (33%).');
    await expect(dialog).toContainText('Ficam sem par: 2 transações do extrato e 1 lançamento.');
    await expect(dialog).toContainText('Depois de concluir, as decisões não podem ser alteradas.');
    await expect(dialog).toContainText('O lançamento sem par continua como não conciliado na tela de Conciliação.');
    await dialog.getByRole('button', { name: 'Cancelar' }).click();

    estado.detalhe = detalhe({ provaveis: 0, semPar: false });
    await abrirRevisao(page);
    await page.getByRole('button', { name: 'Concluir conciliação' }).click();
    await expect(dialog).toContainText('Nenhum item fica sem par.');
    await expect(dialog).not.toContainText('sem par aparecem no relatório');
  });

  test('nada em inglês nem código interno: "Ver pares", status desconhecido e erro de rede no relatório', async ({ page }) => {
    const estado = novoEstado();
    await simularRevisaoCompleta(page, estado);
    await abrirRevisao(page);

    await expect(page.getByRole('button', { name: 'Ver pares' })).toBeVisible();
    await expect(secao(page, 'Automático')).toContainText('2 pares conciliados');
    await expect(secao(page, 'Provável')).toContainText('Confirmar e rejeitar não podem ser desfeitos.');
    await expect(page.locator('main')).not.toContainText(/match/i);

    estado.detalhe = { ...detalhe({ provaveis: 0 }), status: 'cancelada' };
    await abrirRevisao(page);
    await expect(page.getByText('Situação não reconhecida')).toBeVisible();
    await expect(page.locator('main')).not.toContainText('cancelada');

    estado.detalhe = detalhe({ provaveis: 0, status: 'concluida' });
    estado.relatorio = () => 'abortar';
    await abrirRevisao(page);
    await page.getByRole('button', { name: 'Baixar relatório (PDF)' }).click();
    await expect(page.locator('main').getByRole('alert')).toHaveText(SEM_CONEXAO);
    await expect(page.locator('main')).not.toContainText('Network Error');
  });
});
