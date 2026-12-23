import { expect, Page, test } from '@playwright/test';

const API_URL = 'http://localhost:3001';
const ID_NOVO = '22222222-2222-4222-8222-222222222222';
const ID_ANTIGO = '11111111-1111-4111-8111-111111111111';
const EMPRESA_LONGA = 'Comercio de Materiais de Construcao e Acabamentos Industriais do Sul Ltda';
const FUNCIONARIO_LONGO = 'Maria Aparecida dos Santos Albuquerque de Oliveira Pereira Nogueira';

function criarToken(perfil = 'admin_cliente') {
  const payload = Buffer.from(
    JSON.stringify({
      sub: 'usuario-teste',
      email: 'colega@teste.com',
      perfil,
      cliente_id: 'cliente-1',
      nome: 'Colega',
      exp: 4_102_444_800,
    }),
  ).toString('base64url');

  return `cabecalho.${payload}.assinatura`;
}

function detalhe(id: string) {
  return {
    processamento_id: id,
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
      {
        id: `${id}-h`,
        nome: `holerite_${EMPRESA_LONGA}_${FUNCIONARIO_LONGO}.pdf`.replace(/ /g, '_'),
        tipo: 'holerite',
        empresa: EMPRESA_LONGA,
        funcionario: FUNCIONARIO_LONGO,
      },
      {
        id: `${id}-r`,
        nome: `relatorio_fechamento_${EMPRESA_LONGA}_2026-09.pdf`.replace(/ /g, '_'),
        tipo: 'relatorio',
        empresa: EMPRESA_LONGA,
        funcionario: null,
      },
    ],
  };
}

async function abrirStatusLimpo(page: Page, lista: Array<Record<string, unknown>>) {
  await page.addInitScript((token) => {
    // Navegador limpo: só o token, nenhuma lista guardada.
    window.localStorage.setItem('token', token);
  }, criarToken());
  await page.route(`${API_URL}/notificacoes**`, (route) => route.fulfill({ status: 200, json: [] }));
  await page.route(/^http:\/\/localhost:3001\/folha(\?.*)?$/, (route) =>
    route.fulfill({ status: 200, json: { processamentos: lista } }),
  );
  await page.route(/^http:\/\/localhost:3001\/folha\/[0-9a-f-]{36}$/, (route) => {
    const id = route.request().url().split('/').pop() as string;
    return route.fulfill({ status: 200, json: detalhe(id) });
  });

  await page.goto('/dashboard/folha/status');
  await expect(page.getByRole('heading', { name: 'Status da folha' })).toBeVisible();
}

const DOIS_ENVIOS = [
  {
    id: ID_NOVO,
    mes_referencia: '2026-09-01',
    status: 'concluido',
    saida_status: 'concluido',
    origem: 'web',
    criado_em: '2026-10-02T12:00:00Z',
    enviado_por_nome: 'Ana',
    vigente: true,
  },
  {
    id: ID_ANTIGO,
    mes_referencia: '2026-09-01',
    status: 'concluido',
    saida_status: 'concluido',
    origem: 'agente',
    criado_em: '2026-10-01T12:00:00Z',
    enviado_por_nome: null,
    vigente: false,
  },
];

test.describe('Folha - lista de processamentos vinda do servidor (FRONT-FOLHA-2)', () => {
  test('navegador limpo mostra os envios do escritório, com empresa e o vigente marcado', async ({
    page,
  }) => {
    await abrirStatusLimpo(page, DOIS_ENVIOS);

    const tabela = page.getByRole('table');
    await expect(tabela.getByRole('row')).toHaveCount(3);
    await expect(tabela.getByText('Vigente', { exact: true })).toHaveCount(1);
    await expect(tabela.getByText('Substituído por envio mais recente')).toHaveCount(1);
    await expect(tabela).toContainText('Enviado por Ana');
    await expect(tabela).toContainText(EMPRESA_LONGA);
    await expect(tabela).not.toContainText('Empresa não informada');
    await expect(tabela).toContainText(FUNCIONARIO_LONGO);
    await expect(page.getByText('Nenhum processamento de folha encontrado.')).toHaveCount(0);
  });

  test('escritório sem processamentos não mostra nada', async ({ page }) => {
    await abrirStatusLimpo(page, []);

    await expect(page.getByText('Nenhum processamento de folha encontrado.')).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
  });

  for (const largura of [390, 768]) {
    test(`sem rolagem horizontal em ${largura}px e com Baixar visível`, async ({ page }) => {
      await page.setViewportSize({ width: largura, height: 900 });
      await abrirStatusLimpo(page, DOIS_ENVIOS);

      const botoes = page.getByRole('button', { name: 'Baixar' });
      await expect(botoes.first()).toBeVisible();

      const { rolagem, janela } = await page.evaluate(() => ({
        rolagem: document.documentElement.scrollWidth,
        janela: window.innerWidth,
      }));
      expect(rolagem).toBeLessThanOrEqual(janela);

      const caixa = await botoes.first().boundingBox();
      expect((caixa?.x ?? 0) + (caixa?.width ?? 0)).toBeLessThanOrEqual(janela);
    });
  }

  test('com mais de 25 envios, mostra os 25 mais recentes em ordem', async ({ page }) => {
    const envios = Array.from({ length: 26 }, (_, i) => ({
      ...DOIS_ENVIOS[1],
      id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      criado_em: new Date(Date.UTC(2026, 8, i + 1)).toISOString(),
      enviado_por_nome: `Envio ${i + 1};`,
    })).reverse();
    await abrirStatusLimpo(page, envios);

    const linhas = page.getByRole('table').getByRole('row');
    await expect(linhas).toHaveCount(26);
    await page.waitForLoadState('networkidle');
    const nomes = (await linhas.allInnerTexts()).slice(1).map((texto) => texto.match(/Envio (\d+);/)?.[1]);
    expect(nomes).toEqual(Array.from({ length: 25 }, (_, i) => String(26 - i)));
  });

  test('listagem que responde depois do detalhe não apaga os erros da planilha', async ({ page }) => {
    await page.addInitScript((token) => window.localStorage.setItem('token', token), criarToken());
    await page.route(`${API_URL}/notificacoes**`, (route) => route.fulfill({ status: 200, json: [] }));
    await page.route(`${API_URL}/folha/${ID_NOVO}`, (route) =>
      route.fulfill({
        json: {
          ...detalhe(ID_NOVO),
          status: 'erro',
          saida_status: null,
          motivo_erro: 'Planilha com 1 linha inválida',
          erros_planilha: [{ linha: 3, motivos: ['cpf inválido'] }],
          arquivos: [],
        },
      }),
    );
    await page.route(/^http:\/\/localhost:3001\/folha(\?.*)?$/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      await route.fulfill({ json: { processamentos: [{ ...DOIS_ENVIOS[0], status: 'erro', saida_status: null }] } });
    });

    await page.goto(`/dashboard/folha/status?processamento_id=${ID_NOVO}`);

    const tabela = page.getByRole('table');
    await expect(tabela).toContainText('Linha 3: cpf inválido');
    await expect(tabela).toContainText('Enviado por Ana');
    await expect(tabela).toContainText('Linha 3: cpf inválido');
    await expect(tabela).toContainText('Planilha com 1 linha inválida');
  });

  test('servidor com erro não diz que não há folha', async ({ page }) => {
    await page.addInitScript((token) => window.localStorage.setItem('token', token), criarToken());
    await page.route(`${API_URL}/notificacoes**`, (route) => route.fulfill({ status: 200, json: [] }));
    await page.route(/^http:\/\/localhost:3001\/folha(\?.*)?$/, (route) => route.fulfill({ status: 500, json: {} }));

    await page.goto('/dashboard/folha/status');

    await expect(page.locator('p.text-rose-800')).toBeVisible();
    await expect(page.getByText('Nenhum processamento de folha encontrado.')).toHaveCount(0);
  });

  test('admin_efficience sem cliente é convidado a escolher um', async ({ page }) => {
    await page.addInitScript(
      (token) => window.localStorage.setItem('token', token),
      criarToken('admin_efficience'),
    );
    await page.route(`${API_URL}/notificacoes**`, (route) => route.fulfill({ status: 200, json: [] }));

    await page.goto('/dashboard/folha/status');

    await expect(page.getByText('Selecione um cliente para ver a folha.')).toBeVisible();
    await expect(page.getByText('Nenhum processamento de folha encontrado.')).toHaveCount(0);
  });

  test('em 375px, o mês fica numa linha mesmo com o selo de falha', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 900 });
    await page.addInitScript((token) => window.localStorage.setItem('token', token), criarToken());
    await page.route(`${API_URL}/notificacoes**`, (route) => route.fulfill({ status: 200, json: [] }));
    await page.route(/^http:\/\/localhost:3001\/folha(\?.*)?$/, (route) =>
      route.fulfill({ json: { processamentos: [{ ...DOIS_ENVIOS[0], status: 'erro', saida_status: 'erro' }] } }),
    );
    await page.route(`${API_URL}/folha/${ID_NOVO}`, (route) =>
      route.fulfill({ json: { ...detalhe(ID_NOVO), status: 'erro', saida_status: 'erro' } }),
    );

    await page.goto('/dashboard/folha/status');

    const mes = page.locator('article').getByText('setembro de 2026', { exact: true });
    await expect(mes).toBeVisible();
    expect((await mes.boundingBox())?.height).toBeLessThan(30);
  });
});
