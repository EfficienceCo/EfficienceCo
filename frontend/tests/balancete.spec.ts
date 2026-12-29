import { test, expect, Page } from '@playwright/test';

// FRONT-BAL (#817): plano de contas → classificar → fechar → PDF → recusa → reabrir.
// API simulada: não precisa de backend nem de credenciais.
const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';
const CLIENTE_ID = '11111111-1111-1111-1111-111111111111';
const FECHADA = 'Competência fechada: reabra o balancete antes de alterar lançamentos';

const hoje = new Date();
const MES = hoje.getMonth() + 1;
const ANO = hoje.getFullYear();
const DATA = `${ANO}-${String(MES).padStart(2, '0')}-01`;

async function entrar(page: Page, perfil: string) {
  const parte = (dados: object) => Buffer.from(JSON.stringify(dados)).toString('base64url');
  const token = `${parte({ alg: 'HS256' })}.${parte({ sub: 'u1', perfil, cliente_id: CLIENTE_ID, exp: 9999999999 })}.x`;
  await page.addInitScript((valor) => window.localStorage.setItem('token', valor), token);
}

async function simularApi(page: Page) {
  const estado = {
    contas: [] as any[],
    lancamento: { id: 'l1', data_lancamento: DATA, descricao: 'Venda sintética', tipo: 'credito', valor: 100, conciliado: true } as any,
    balancetes: [] as any[],
  };
  const fechado = () => estado.balancetes.some((b) => !b.reaberto_em);

  await page.route(`${API_URL}/**`, async (route) => {
    const request = route.request();
    const caminho = new URL(request.url()).pathname;
    const metodo = request.method();
    const json = (status: number, corpo: unknown) => route.fulfill({ status, json: corpo });

    if (caminho === '/plano-contas/padrao') {
      estado.contas = [
        { id: '22222222-2222-2222-2222-222222222222', codigo: '1.1.1.01', nome: 'Caixa', analitica: true },
        { id: '33333333-3333-3333-3333-333333333333', codigo: '3.1.1.01', nome: 'Receitas', analitica: true },
      ];
      return json(201, { contas: 2 });
    }
    if (caminho === '/plano-contas') return json(200, estado.contas);

    if (caminho === '/lancamentos-contabeis') return json(200, [estado.lancamento]);
    if (caminho === '/lancamentos-contabeis/l1') {
      if (fechado()) return json(409, { erro: FECHADA });
      Object.assign(estado.lancamento, request.postDataJSON());
      return json(200, estado.lancamento);
    }

    if (caminho === '/balancetes' && metodo === 'POST') {
      if (!estado.lancamento.conta_debito_id) return json(422, { erro: '1 lançamento(s) sem conta contábil.' });
      const { mes, ano, percentual_variacao } = request.postDataJSON();
      estado.balancetes = [{ id: 'b1', cliente_id: CLIENTE_ID, mes, ano, percentual_variacao, gerado_em: new Date().toISOString() }];
      return json(201, estado.balancetes[0]);
    }
    if (caminho === '/balancetes') return json(200, estado.balancetes);
    if (caminho === '/balancetes/b1/pdf') {
      return route.fulfill({
        status: 200,
        contentType: 'application/pdf',
        headers: {
          'Content-Disposition': 'attachment; filename="balancete_teste.pdf"',
          'Access-Control-Expose-Headers': 'Content-Disposition',
        },
        body: '%PDF-1.4',
      });
    }
    if (caminho === '/balancetes/b1/reabrir') {
      Object.assign(estado.balancetes[0], { reaberto_em: new Date().toISOString(), motivo_reabertura: request.postDataJSON().motivo });
    }
    if (caminho.startsWith('/balancetes/b1')) {
      return json(200, {
        ...estado.balancetes[0],
        totais: { debitos: 100, creditos: 100, saldo_devedor: 100, saldo_credor: 100 },
        linhas: [{ conta_id: 'c', codigo: '1.1.1.01', nome: 'Caixa', analitica: true, saldo_anterior: 0, debitos: 100, creditos: 0, saldo_atual: 100, variacao_percentual: null, destaque: false }],
      });
    }
    // Extrato, conciliações e notificações: vazios.
    return json(200, []);
  });
  return estado;
}

async function fechar(page: Page) {
  await page.getByLabel('Mês').selectOption(String(MES));
  await page.getByLabel('Ano').fill(String(ANO));
  await page.getByRole('button', { name: 'Fechar competência' }).click();
}

test('admin: plano padrão, classificar, fechar, baixar o PDF e reabrir', async ({ page }) => {
  await entrar(page, 'admin_cliente');
  await simularApi(page);

  await page.goto('/dashboard/contabil');
  await page.getByRole('link', { name: /Balancete mensal/ }).click();

  await fechar(page);
  await expect(page.getByRole('main').getByRole('alert')).toContainText('sem conta contábil');

  await page.getByRole('link', { name: /Plano de contas/ }).click();
  await page.getByRole('button', { name: 'Aplicar plano padrão' }).click();
  await expect(page.getByText('Receitas')).toBeVisible();

  await page.goto('/dashboard/contabil/conciliacao');
  await page.getByRole('button', { name: 'Classificar', exact: true }).click();
  const modal = page.getByRole('dialog');
  await modal.getByLabel('Conta débito').selectOption({ label: '1.1.1.01 - Caixa' });
  await modal.getByLabel('Conta crédito').selectOption({ label: '3.1.1.01 - Receitas' });
  await modal.getByRole('button', { name: 'Salvar contas' }).click();
  await expect(page.getByRole('button', { name: 'Reclassificar' })).toBeVisible();
  await expect(page.getByText('Sem conta', { exact: true })).toHaveCount(0);

  await page.goto('/dashboard/contabil/balancete');
  await fechar(page);
  await page.getByRole('main').getByRole('list').getByRole('link').click();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Baixar PDF' }).click();
  expect((await download).suggestedFilename()).toBe('balancete_teste.pdf');

  // Competência fechada: a Conciliação recusa e leva de volta ao balancete.
  await page.goto('/dashboard/contabil/conciliacao');
  await page.getByRole('button', { name: 'Reclassificar' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Salvar contas' }).click();
  await page.getByRole('link', { name: 'Ver balancetes' }).click();

  await page.getByRole('main').getByRole('list').getByRole('link').click();
  await page.getByRole('button', { name: 'Reabrir', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Motivo').fill('Nota lançada depois');
  await page.getByRole('button', { name: 'Reabrir competência' }).click();
  await expect(page.getByText(/Reaberto em .*Nota lançada depois/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reabrir', exact: true })).toHaveCount(0);
});

test('funcionário fecha a competência e não vê "Reabrir"', async ({ page }) => {
  await entrar(page, 'funcionario');
  const estado = await simularApi(page);
  estado.lancamento.conta_debito_id = 'já classificado';

  await page.goto('/dashboard/contabil/balancete');
  await fechar(page);
  await page.getByRole('main').getByRole('list').getByRole('link').click();

  await expect(page.getByRole('button', { name: 'Baixar PDF' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reabrir', exact: true })).toHaveCount(0);
});
