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

async function abrirUpload(page: Page, processamentos: Array<Record<string, unknown>>) {
  await page.addInitScript((token) => {
    window.localStorage.setItem('token', token);
  }, criarToken());

  await page.route(`${API_URL}/notificacoes**`, (route) => route.fulfill({ status: 200, json: [] }));
  await page.route(`${API_URL}/folha?**`, (route) =>
    route.fulfill({ status: 200, json: { processamentos } }),
  );

  await page.goto('/dashboard/folha/upload');
  await expect(page.getByRole('heading', { name: 'Upload da folha' })).toBeVisible();
}

test.describe('Folha - tela de upload (FRONT-FOLHA-3)', () => {
  test('avisa que a competência já tem folha enviada e que o novo envio vira o vigente', async ({
    page,
  }) => {
    await abrirUpload(page, [
      {
        id: 'p2',
        mes_referencia: '2026-09-01',
        status: 'concluido',
        vigente: true,
        criado_em: '2026-10-02T12:00:00Z',
        enviado_por_nome: 'Patrícia',
      },
      {
        id: 'p1',
        mes_referencia: '2026-09-01',
        status: 'concluido',
        vigente: false,
        criado_em: '2026-10-01T12:00:00Z',
        enviado_por_nome: 'João',
      },
    ]);

    await page.getByLabel('Mês de referência').fill('2026-09');

    const aviso = page.getByRole('status').filter({ hasText: 'Já existe folha enviada' });
    await expect(aviso).toContainText('09/2026');
    await expect(aviso).toContainText('Patrícia');
    await expect(aviso).toContainText('vigente');
  });

  test('sem folha na competência não mostra o aviso de reenvio', async ({ page }) => {
    await abrirUpload(page, []);

    await page.getByLabel('Mês de referência').fill('2026-09');

    await expect(page.getByText('Já existe folha enviada')).toHaveCount(0);
  });

  test('explica o tratamento do sócio e escreve "até" com acento', async ({ page }) => {
    await abrirUpload(page, []);

    await expect(page.getByText(/horas extras, faltas e vale-transporte são ignorados/)).toBeVisible();
    await expect(page.getByText(/11% do pró-labore, até o teto/)).toBeVisible();
    await expect(page.getByText('ter até 10 MB.')).toBeVisible();
    await expect(page.getByText(/ter ate 10 MB/)).toHaveCount(0);
  });
});
