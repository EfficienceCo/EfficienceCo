import { expect, Page, test } from '@playwright/test';

const API_URL = 'http://localhost:3001';
const ID = '33333333-3333-4333-8333-333333333333';

function criarToken() {
  const payload = Buffer.from(
    JSON.stringify({
      sub: 'usuario-teste',
      email: 'patricia@teste.com',
      perfil: 'admin_cliente',
      cliente_id: 'cliente-1',
      nome: 'Patrícia',
      exp: 4_102_444_800,
    }),
  ).toString('base64url');

  return `cabecalho.${payload}.assinatura`;
}

const DETALHE = {
  processamento_id: ID,
  status: 'concluido',
  mes_referencia: '2026-09-01',
  motivo_erro: null,
  saida_status: 'concluido',
  erros_planilha: [],
  total_funcionarios: 1,
  total_empresas: 1,
  total_arquivos_esperado: 2,
  arquivos_gerados: 2,
  arquivos: [
    { id: 'h1', nome: 'holerite_Empresa_Maria.pdf', tipo: 'holerite', empresa: 'Empresa', funcionario: 'Maria' },
    { id: 'r1', nome: 'relatorio_fechamento_Empresa_2026-09.pdf', tipo: 'relatorio', empresa: 'Empresa', funcionario: null },
  ],
};

async function prepararPagina(page: Page, responderDetalhe: Parameters<Page['route']>[1]) {
  await page.addInitScript((token) => {
    window.localStorage.setItem('token', token);
  }, criarToken());
  await page.route(`${API_URL}/notificacoes**`, (route) => route.fulfill({ status: 200, json: [] }));
  await page.route(/^http:\/\/localhost:3001\/folha(\?.*)?$/, (route) =>
    route.fulfill({ status: 200, json: { processamentos: [] } }),
  );
  await page.route(`${API_URL}/folha/${ID}`, responderDetalhe);
  await page.route(`${API_URL}/folha/${ID}/download/*`, (route) => {
    return route.fulfill({
      status: 200,
      headers: {
        'content-type': 'application/pdf',
      },
      body: '%PDF-1.4 teste',
    });
  });

  await page.goto(`/dashboard/folha/status?processamento_id=${ID}`);
  await expect(page.getByRole('heading', { name: 'Status da folha' })).toBeVisible();
}

test.describe('Folha - tela de status: download e mensagens (TELA-FOLHA-ST)', () => {
  test('baixa o holerite e o relatório de fechamento pela tela', async ({ page }) => {
    await prepararPagina(page, (route) => route.fulfill({ status: 200, json: DETALHE }));

    const botoes = page.getByRole('table').getByRole('button', { name: 'Baixar' });
    await expect(botoes).toHaveCount(2);

    for (const [indice, nome] of [
      [0, 'holerite_Empresa_Maria.pdf'],
      [1, 'relatorio_fechamento_Empresa_2026-09.pdf'],
    ] as const) {
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        botoes.nth(indice).click(),
      ]);
      expect(download.suggestedFilename()).toBe(nome);
    }
  });

  test('servidor fora do ar: aviso em português, sem "Network Error"', async ({ page }) => {
    await prepararPagina(page, (route) => route.abort('failed'));

    await expect(page.getByText('Não foi possível falar com o servidor.').first()).toBeVisible();
    await expect(page.getByText(/Network Error/i)).toHaveCount(0);
  });
});
