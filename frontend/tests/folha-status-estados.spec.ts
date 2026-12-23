import { expect, Page, test } from '@playwright/test';

const API_URL = 'http://localhost:3001';
const ID = '11111111-1111-4111-8111-111111111111';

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

function arquivos(quantidade: number) {
  return Array.from({ length: quantidade }, (_, indice) => ({
    id: `arq-${indice}`,
    nome: `holerite_${indice}.pdf`,
    tipo: 'holerite',
    empresa: 'Empresa A',
    funcionario: `Funcionário ${indice}`,
  }));
}

function processamento(extra: Record<string, unknown>) {
  return {
    processamento_id: ID,
    mes_referencia: '2026-09-01',
    motivo_erro: null,
    saida_status: null,
    erros_planilha: [],
    total_funcionarios: 15,
    total_empresas: 2,
    total_arquivos_esperado: 17,
    arquivos_gerados: 0,
    arquivos: [],
    ...extra,
  };
}

async function abrirStatus(page: Page, responder: (chamada: number) => { status: number; json: unknown }) {
  let chamadas = 0;

  await page.addInitScript((token) => {
    window.localStorage.setItem('token', token);
  }, criarToken());
  await page.route(`${API_URL}/notificacoes**`, (route) => route.fulfill({ status: 200, json: [] }));
  await page.route(`${API_URL}/folha`, (route) => route.fulfill({ json: { processamentos: [] } }));
  await page.route(`${API_URL}/folha/${ID}`, (route) => {
    chamadas += 1;
    return route.fulfill(responder(chamadas));
  });

  await page.goto(`/dashboard/folha/status?processamento_id=${ID}`);
  await expect(page.getByRole('heading', { name: 'Status da folha' })).toBeVisible();

  return { chamadas: () => chamadas };
}

test.describe('Folha - tela de status (FRONT-FOLHA-1)', () => {
  test('lista cada erro da planilha com linha e motivo', async ({ page }) => {
    await abrirStatus(page, () => ({
      status: 200,
      json: processamento({
        status: 'erro',
        motivo_erro: 'Planilha com 3 linha(s) inválida(s)',
        erros_planilha: [
          { linha: 3, motivos: ["vale_transporte inválido; valores aceitos: SIM, NAO"] },
          { linha: 5, motivos: ['cpf duplicado'] },
          { linha: null, motivos: ['Planilha sem dados'] },
        ],
      }),
    }));

    const tabela = page.getByRole('table');
    await expect(tabela).toContainText('Linha 3: vale_transporte inválido; valores aceitos: SIM, NAO');
    await expect(tabela).toContainText('Linha 5: cpf duplicado');
    await expect(tabela).toContainText('Planilha: Planilha sem dados');
  });

  test('não mostra Concluído com 1 de 17 arquivos e continua atualizando até terminar', async ({
    page,
  }) => {
    const api = await abrirStatus(page, (chamada) => ({
      status: 200,
      json:
        chamada < 3
          ? processamento({
              status: 'concluido',
              saida_status: 'pendente',
              arquivos_gerados: 1,
              arquivos: arquivos(1),
            })
          : processamento({
              status: 'concluido',
              saida_status: 'concluido',
              arquivos_gerados: 17,
              arquivos: arquivos(17),
            }),
    }));

    const tabela = page.getByRole('table');
    await expect(tabela).toContainText('Processando');
    await expect(tabela).toContainText('1 de 17 arquivos gerados');
    await expect(tabela.getByText('Concluído', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Atualização automática ativa')).toBeVisible();

    await expect(tabela.getByText('Concluído', { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(tabela).toContainText('17 arquivos gerados');
    expect(api.chamadas()).toBeGreaterThanOrEqual(3);
  });

  test('falha ao gerar arquivos é um estado único e conta como pendência', async ({ page }) => {
    await abrirStatus(page, () => ({
      status: 200,
      json: processamento({
        status: 'erro',
        saida_status: 'erro',
        motivo_erro: 'Falha ao gerar o PDF',
        arquivos_gerados: 1,
        arquivos: arquivos(1),
      }),
    }));

    const tabela = page.getByRole('table');
    await expect(tabela.getByText('Concluído com falha nos arquivos')).toBeVisible();
    await expect(tabela.getByText('Concluído', { exact: true })).toHaveCount(0);
    await expect(tabela.getByText('Erro', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Baixar' })).toHaveCount(0);

    const pendente = page.getByText('Pendente', { exact: true }).locator('xpath=following-sibling::p');
    await expect(pendente).toHaveText('1');
    const concluido = page.getByText('Concluído', { exact: true }).locator('xpath=following-sibling::p');
    await expect(concluido.first()).toHaveText('0');
  });

  test('id inexistente mostra mensagem, não deixa linha fantasma e para de consultar', async ({
    page,
  }) => {
    const api = await abrirStatus(page, () => ({
      status: 404,
      json: { erro: 'Processamento não encontrado' },
    }));

    await expect(
      page.getByRole('alert').filter({ hasText: 'Processamento não encontrado' }),
    ).toBeVisible();
    await expect(page.getByText('Nenhum processamento de folha encontrado.')).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);

    const antes = api.chamadas();
    await page.waitForTimeout(6_500);
    expect(api.chamadas()).toBe(antes);

    const salvo = await page.evaluate(() =>
      Object.entries(window.localStorage).filter(([chave]) => chave.includes('folha:processamentos')),
    );
    expect(JSON.stringify(salvo)).not.toContain('11111111-1111-4111-8111-111111111111');
  });
});
