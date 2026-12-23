import { expect, test } from '@playwright/test';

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

const PROCESSO_FOLHA = {
  id: 'processo-folha-1',
  cliente_id: 'cliente-1',
  tipo: 'folha_pagamento',
  status: 'em_andamento',
  mes_referencia: '2026-09-01',
  etapas: [
    {
      id: 'e1',
      descricao: 'Planilha da folha recebida',
      tipo: 'automatizada',
      acao: 'folha_planilha_recebida',
      status: 'pendente',
      concluida: false,
    },
  ],
};

test.describe('Processos - mês da folha (TELA-PROC)', () => {
  test('o título do processo de folha mostra o mês e o modal pede e envia o mês', async ({ page }) => {
    const posts: Array<Record<string, unknown>> = [];

    await page.addInitScript((token) => {
      window.localStorage.setItem('token', token);
    }, criarToken());
    await page.route(`${API_URL}/notificacoes**`, (route) => route.fulfill({ status: 200, json: [] }));
    await page.route(`${API_URL}/processos**`, async (route) => {
      const request = route.request();

      if (request.method() === 'POST') {
        posts.push(request.postDataJSON());
        await route.fulfill({ status: 201, json: PROCESSO_FOLHA });
        return;
      }

      await route.fulfill({ status: 200, json: [PROCESSO_FOLHA] });
    });

    await page.goto('/dashboard/processos');

    await expect(
      page.getByRole('heading', { name: 'Folha de pagamento 09/2026', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Processo 1', exact: true })).toHaveCount(0);

    await page.getByRole('button', { name: 'Novo processo' }).click();
    await page.getByLabel('Tipo de processo').selectOption('folha_pagamento');
    await page.getByLabel('Mês da folha').fill('2026-10');
    await page.getByRole('button', { name: 'Criar processo' }).click();

    await expect.poll(() => posts.length).toBe(1);
    expect(posts[0]).toMatchObject({ tipo: 'folha_pagamento', mes_referencia: '2026-10' });
  });

  test('abertura de empresa não pede o mês da folha', async ({ page }) => {
    await page.addInitScript((token) => {
      window.localStorage.setItem('token', token);
    }, criarToken());
    await page.route(`${API_URL}/notificacoes**`, (route) => route.fulfill({ status: 200, json: [] }));
    await page.route(`${API_URL}/processos**`, (route) => route.fulfill({ status: 200, json: [] }));

    await page.goto('/dashboard/processos');
    await page.getByRole('button', { name: 'Novo processo' }).click();
    await page.getByLabel('Tipo de processo').selectOption('abertura_empresa');

    await expect(page.getByLabel('Mês da folha')).toHaveCount(0);
    await expect(page.getByLabel('Nome da empresa')).toBeVisible();
  });
});
