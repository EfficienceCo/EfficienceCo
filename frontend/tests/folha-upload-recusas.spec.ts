import { expect, Page, test } from '@playwright/test';

const API_URL = 'http://localhost:3001';

function criarToken() {
  const payload = Buffer.from(
    JSON.stringify({
      sub: 'usuario-teste',
      perfil: 'admin_cliente',
      cliente_id: 'cliente-1',
      nome: 'Patrícia',
      exp: 4_102_444_800,
    }),
  ).toString('base64url');

  return `cabecalho.${payload}.assinatura`;
}

async function abrirUpload(page: Page, responderUpload: Parameters<Page['route']>[1]) {
  await page.addInitScript((token) => {
    window.localStorage.setItem('token', token);
  }, criarToken());
  await page.route(`${API_URL}/notificacoes**`, (route) => route.fulfill({ status: 200, json: [] }));
  await page.route(/^http:\/\/localhost:3001\/folha(\?.*)?$/, (route) =>
    route.fulfill({ status: 200, json: { processamentos: [] } }),
  );
  await page.route(`${API_URL}/folha/upload`, responderUpload);

  await page.goto('/dashboard/folha/upload');
  await expect(page.getByRole('heading', { name: 'Upload da folha' })).toBeVisible();
}

async function enviarPlanilha(page: Page) {
  await page.locator('input[type="file"]').setInputFiles({
    name: 'folha.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from('conteudo'),
  });
  await page.getByRole('button', { name: 'Enviar planilha' }).click();
}

const RECUSAS = [
  { nome: 'competência sem tabela', status: 400, erro: 'Não há tabela INSS/IRRF para a competência 2027-01.' },
  { nome: 'planilha vazia', status: 400, erro: 'Planilha não tem nenhuma linha de dado preenchida' },
  { nome: 'arquivo que não é xlsx', status: 400, erro: 'O arquivo enviado não é uma planilha .xlsx válida.' },
];

test.describe('Folha - recusas do upload legíveis (TELA-FOLHA-UP)', () => {
  for (const recusa of RECUSAS) {
    test(`mostra a mensagem do backend: ${recusa.nome}`, async ({ page }) => {
      await abrirUpload(page, (route) =>
        route.fulfill({ status: recusa.status, json: { erro: recusa.erro } }),
      );

      await enviarPlanilha(page);

      await expect(page.getByText(recusa.erro)).toBeVisible();
    });
  }

  test('servidor fora do ar: mensagem em português, sem "Network Error"', async ({ page }) => {
    await abrirUpload(page, (route) => route.abort('failed'));

    await enviarPlanilha(page);

    await expect(page.getByText('Não foi possível falar com o servidor.')).toBeVisible();
    await expect(page.getByText(/Network Error/i)).toHaveCount(0);
  });

  test('erro sem mensagem do backend: texto padrão, sem "status code 500"', async ({ page }) => {
    await abrirUpload(page, (route) => route.fulfill({ status: 500, body: '' }));

    await enviarPlanilha(page);

    await expect(page.getByText('Não foi possível enviar a planilha.')).toBeVisible();
    await expect(page.getByText(/status code/i)).toHaveCount(0);
  });
});
