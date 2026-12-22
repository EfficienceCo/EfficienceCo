import { test, expect, Page } from '@playwright/test';
import { login } from './helpers/auth';

// Competência pseudo-única por execução: a apuração é uma entidade natural
// (cliente + mês + ano, sem texto livre pra tornar única como em outros
// testes) e, uma vez aprovada, o card de edição some — rodar duas vezes sobre
// o mesmo período faria a segunda execução pular a etapa de edição. Variar a
// competência a cada execução evita colidir com o resultado de uma rodada
// anterior.
// Desde o #500 o seletor de Ano vai do ano atual até 2020, mas a competência
// pseudo-única segue restrita às 60 combinações (mês × 5 anos) — janela
// suficiente pra não colidir e que continua válida em qualquer ano corrente.
// Desde o #497 ela também
// precisa ser uma competência já fechada: o backend recusa mês corrente ou
// futuro com 422 COMPETENCIA_NAO_FECHADA, e o seletor nem oferece esses meses.
// `Date.now() % n` sozinho colide fácil entre dois testes do mesmo arquivo
// rodando a poucos segundos de distância — por isso soma um índice que avança
// a cada chamada, garantindo competências distintas dentro do mesmo run.
let indiceCompetencia = 0;

function ultimaCompetenciaFechada(hoje = new Date()) {
  const ano = hoje.getFullYear();
  const mes = hoje.getMonth() + 1;
  return mes === 1 ? { ano: ano - 1, mes: 12 } : { ano, mes: mes - 1 };
}

function proximaCompetencia() {
  const ultima = ultimaCompetenciaFechada();
  const maisRecente = ultima.ano * 12 + (ultima.mes - 1);
  const maisAntiga = (ultima.ano - 4) * 12;
  const slot = (Date.now() + indiceCompetencia) % (maisRecente - maisAntiga + 1);
  indiceCompetencia += 1;

  const total = maisRecente - slot;

  return {
    ano: Math.floor(total / 12),
    mes: (total % 12) + 1,
  };
}

// Uma competência já aprovada perde o card de edição e o botão de aprovar, e o
// Supabase de dev acumula aprovações de execuções antigas (não há DELETE de
// apuração — issue #500), então sortear uma única competência falha sempre que
// o sorteio cai numa dessas. Confirmado na main, antes do #497. Tenta
// competências diferentes até achar uma ainda em rascunho.
async function abrirCompetenciaEmRascunho(page: Page, tentativas = 12) {
  for (let tentativa = 0; tentativa < tentativas; tentativa += 1) {
    const { ano, mes } = proximaCompetencia();

    await page.getByLabel('Mês').selectOption(String(mes));
    await page.getByLabel('Ano').selectOption(String(ano));
    await page.getByRole('button', { name: 'Calcular DAS' }).click();
    await expect(page.getByRole('heading', { name: 'Resultado do cálculo' })).toBeVisible({
      timeout: 15000,
    });

    if (await page.getByRole('heading', { name: 'Editar valor' }).isVisible()) {
      return { ano, mes };
    }
  }

  throw new Error(
    `Nenhuma competência em rascunho encontrada em ${tentativas} tentativas — o Supabase de dev está saturado de apurações aprovadas.`,
  );
}

function tokenFrontendDeTeste(perfil = 'admin_cliente') {
  const payload = Buffer.from(JSON.stringify({
    sub: 'usuario-playwright',
    id: 'usuario-playwright',
    email: 'contador@teste.local',
    perfil,
    cliente_id: 'cliente-teste',
    exp: Math.floor(Date.now() / 1000) + 3600,
  })).toString('base64url');

  return `e30.${payload}.assinatura`;
}

function apuracaoDetalhada(overrides = {}) {
  return {
    id: 'apuracao-fluxo',
    cliente_id: 'cliente-teste',
    periodo_mes: 8,
    periodo_ano: 2026,
    regime: 'simples_nacional',
    status: 'rascunho',
    anexo_original: 'I',
    anexo_efetivo: 'I',
    rbt12: 250000,
    rbt12_usado: 250000,
    receita_mes: 20000,
    faixa_limite: 360000,
    aliquota_nominal: 0.073,
    parcela_deduzir: 5940,
    aliquota_efetiva: 0.04924,
    valor_calculado: 984.8,
    fator_r: null,
    historico_edicoes: [],
    rbt12_mensal: Array.from({ length: 12 }, (_, indice) => ({
      referencia: `2025-${String(indice + 1).padStart(2, '0')}`,
      mes: indice + 1,
      ano: 2025,
      receita_nfes: indice === 0 ? 250000 : 0,
      receita_historico: 0,
      total: indice === 0 ? 250000 : 0,
    })),
    notas_fiscais: {
      consideradas: [{
        id: 'nfe-1',
        chave_nfe: '35260800000000000000550010000000011000000010',
        data_emissao: '2026-08-10',
        valor_total: 20000,
        motivo: 'Nota fiscal de saída incluída na receita da competência.',
      }],
      excluidas: [],
    },
    ...overrides,
  };
}

test.describe('Apuração Fiscal — página /dashboard/fiscal/apuracao (issue #356)', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    if (/reabre|traduz os códigos|traduz COMPETENCIA_NAO_FECHADA|fluxo completo isolado|competência em aberto/.test(testInfo.title)) {
      const token = tokenFrontendDeTeste();
      await page.addInitScript((valorToken) => window.localStorage.setItem('token', valorToken), token);
      await page.goto('/dashboard/fiscal/apuracao');
      return;
    }

    await login(page);
    await page.goto('/dashboard/fiscal/apuracao');
  });

  test('tela carrega com título e filtros', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Apuração Fiscal' })).toBeVisible();
    await expect(page.getByText('Mês')).toBeVisible();
    await expect(page.getByText('Ano')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Calcular DAS' })).toBeVisible();
  });

  test('calcula o DAS e exibe o breakdown completo (RBT12, Anexo, alíquota, valor)', async ({ page }) => {
    const { ano, mes } = proximaCompetencia();
    await page.getByLabel('Mês').selectOption(String(mes));
    await page.getByLabel('Ano').selectOption(String(ano));
    await page.getByRole('button', { name: 'Calcular DAS' }).click();

    const resultado = page.locator('section', { hasText: 'Resultado do cálculo' }).first();
    await expect(resultado.getByRole('heading', { name: 'Resultado do cálculo' })).toBeVisible({
      timeout: 15000,
    });
    await expect(resultado.getByText('Simples Nacional', { exact: true })).toBeVisible();
    await expect(resultado.getByText(/^Anexo [IVX]+$/)).toBeVisible();
    await expect(resultado.getByText('RBT12', { exact: true }).locator('..')).toContainText(/R\$\s[\d.]+,\d{2}/);
    await expect(resultado.getByText('Faixa de receita', { exact: true }).locator('..')).toContainText(/R\$/);
    await expect(resultado.getByText('Alíquota nominal', { exact: true }).locator('..')).toContainText(/\d+,\d{2}%/);
    await expect(resultado.getByText('Alíquota efetiva', { exact: true }).locator('..')).toContainText(/\d+,\d{2}%/);
    await expect(resultado.getByText('Valor do DAS', { exact: true }).locator('..')).toContainText(/R\$/);

    const composicao = page.locator('section', { hasText: 'Composição da RBT12' }).first();
    await expect(composicao.getByRole('heading', { name: 'Composição da RBT12' })).toBeVisible();
    await expect(composicao.locator('tbody tr')).toHaveCount(12);
    await expect(page.getByRole('heading', { name: 'Notas fiscais auditadas' })).toBeVisible();
  });

  test('reabre uma apuração existente sem tentar criar uma duplicata', async ({ page }) => {
    let chamadasPost = 0;
    const apuracaoExistente = {
      id: 'apuracao-existente',
      cliente_id: 'cliente-teste',
      periodo_mes: 8,
      periodo_ano: 2026,
      regime: 'simples_nacional',
      status: 'rascunho',
      anexo_original: 'I',
      anexo_efetivo: 'I',
      rbt12: 250000,
      rbt12_usado: 250000,
      receita_mes: 20000,
      faixa_limite: 360000,
      aliquota_nominal: 0.073,
      parcela_deduzir: 5940,
      aliquota_efetiva: 0.04924,
      valor_calculado: 984.8,
      fator_r: null,
      historico_edicoes: [],
      rbt12_mensal: Array.from({ length: 12 }, (_, indice) => ({
        referencia: `2025-${String(indice + 1).padStart(2, '0')}`,
        mes: indice + 1,
        ano: 2025,
        receita_nfes: 0,
        receita_historico: 0,
        total: 0,
      })),
      notas_fiscais: { consideradas: [], excluidas: [] },
    };

    await page.route('**/apuracoes**', async (route) => {
      const requisicao = route.request();
      const url = new URL(requisicao.url());

      if (url.pathname === '/apuracoes' && requisicao.method() === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([
          { id: apuracaoExistente.id, regime: 'simples_nacional' },
        ]) });
        return;
      }

      if (url.pathname === `/apuracoes/${apuracaoExistente.id}` && requisicao.method() === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(apuracaoExistente) });
        return;
      }

      if (url.pathname === '/apuracoes' && requisicao.method() === 'POST') {
        chamadasPost += 1;
      }

      await route.continue();
    });

    await page.reload();
    await page.getByLabel('Mês').selectOption('8');
    await page.getByLabel('Ano').selectOption('2026');
    await page.getByRole('button', { name: 'Calcular DAS' }).click();

    await expect(page.getByRole('heading', { name: 'Resultado do cálculo' })).toBeVisible();
    await expect(page.getByText('R$ 984,80')).toBeVisible();
    expect(chamadasPost).toBe(0);
  });

  test('reabre apuração com composição desatualizada e avisa a divergência (#499)', async ({ page }) => {
    const competenciaConsistente = ultimaCompetenciaFechada();
    const dataCompetenciaDivergente = new Date(
      competenciaConsistente.ano,
      competenciaConsistente.mes - 2,
      1,
    );
    const competenciaDivergente = {
      ano: dataCompetenciaDivergente.getFullYear(),
      mes: dataCompetenciaDivergente.getMonth() + 1,
    };
    const divergente = apuracaoDetalhada({
      id: 'apuracao-divergente',
      periodo_mes: competenciaDivergente.mes,
      periodo_ano: competenciaDivergente.ano,
      breakdown_desatualizado: true,
      breakdown_divergencia: {
        rbt12_persistido: 250000,
        rbt12_reconstruido: 275000,
        receita_mes_persistida: 20000,
        receita_mes_reconstruida: 20000,
      },
    });
    const consistente = apuracaoDetalhada({
      id: 'apuracao-consistente',
      periodo_mes: competenciaConsistente.mes,
      periodo_ano: competenciaConsistente.ano,
      breakdown_desatualizado: false,
    });
    let atual = divergente;

    await page.route('**/apuracoes**', async (route) => {
      const url = new URL(route.request().url());

      if (url.pathname === '/apuracoes' && route.request().method() === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([
          { id: atual.id, regime: 'simples_nacional' },
        ]) });
        return;
      }

      if (url.pathname === `/apuracoes/${atual.id}` && route.request().method() === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(atual) });
        return;
      }

      await route.continue();
    });

    await page.reload();
    await page.getByLabel('Mês').selectOption(String(competenciaDivergente.mes));
    await page.getByLabel('Ano').selectOption(String(competenciaDivergente.ano));
    await page.getByRole('button', { name: 'Calcular DAS' }).click();

    const aviso = page.getByTestId('aviso-breakdown-desatualizado');
    await expect(aviso).toBeVisible();
    await expect(aviso).toContainText('Composição desatualizada');
    await expect(aviso).toContainText('R$ 275.000,00');
    await expect(aviso).toContainText('R$ 250.000,00');

    atual = consistente;
    await page.getByLabel('Mês').selectOption(String(competenciaConsistente.mes));
    await page.getByLabel('Ano').selectOption(String(competenciaConsistente.ano));
    await page.getByRole('button', { name: 'Calcular DAS' }).click();
    await expect(page.getByRole('heading', { name: 'Composição da RBT12' })).toBeVisible();
    await expect(page.getByTestId('aviso-breakdown-desatualizado')).toHaveCount(0);
  });

  test('traduz os códigos de regime não suportado e ausência de folha em orientações claras', async ({ page }) => {
    let codigoErro = 'REGIME_NAO_SUPORTADO';

    await page.route('**/apuracoes**', async (route) => {
      const requisicao = route.request();
      const url = new URL(requisicao.url());

      if (url.pathname === '/apuracoes' && requisicao.method() === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
        return;
      }

      if (url.pathname === '/apuracoes' && requisicao.method() === 'POST') {
        await route.fulfill({
          status: 422,
          contentType: 'application/json',
          body: JSON.stringify({ erro: codigoErro }),
        });
        return;
      }

      await route.continue();
    });

    await page.reload();
    await page.getByRole('button', { name: 'Calcular DAS' }).click();
    await expect(page.getByText('Regime não suportado', { exact: true })).toBeVisible();
    await expect(page.getByText('REGIME_NAO_SUPORTADO')).not.toBeVisible();

    codigoErro = 'FATOR_R_SEM_FOLHA';
    await page.getByRole('button', { name: 'Calcular DAS' }).click();
    await expect(page.getByText('Não foi possível calcular o Fator R')).toBeVisible();
    await expect(page.getByText(/Importe as folhas de pagamento dos 12 meses anteriores/)).toBeVisible();
  });

  // #497 — o seletor não pode oferecer competência em aberto, e o 422 do
  // backend precisa virar orientação legível se ela chegar por outro caminho
  // (relógio da máquina adiantado, requisição fora da tela).
  test('bloqueia o cálculo de competência em aberto e nasce no último mês fechado', async ({ page }) => {
    const ultima = ultimaCompetenciaFechada();

    await expect(page.getByLabel('Mês')).toHaveValue(String(ultima.mes));
    await expect(page.getByLabel('Ano')).toHaveValue(String(ultima.ano));

    // O ano da última competência fechada é o mais recente do seletor.
    await expect(page.getByLabel('Ano').locator('option').first()).toHaveText(String(ultima.ano));
    await expect(page.getByLabel('Ano').locator(`option[value="${ultima.ano + 1}"]`)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Calcular DAS' })).toBeEnabled();

    // Dezembro fechado significa que estamos em janeiro: nenhum mês do ano
    // ofertado está em aberto, não há o que bloquear.
    if (ultima.mes < 12) {
      await page.getByLabel('Mês').selectOption(String(ultima.mes + 1));

      await expect(page.getByRole('button', { name: 'Calcular DAS' })).toBeDisabled();
      await expect(page.getByText(/ainda não fechou\. O DAS só pode ser apurado/)).toBeVisible();

      await page.getByLabel('Mês').selectOption(String(ultima.mes));
      await expect(page.getByRole('button', { name: 'Calcular DAS' })).toBeEnabled();
    }
  });

  test('traduz COMPETENCIA_NAO_FECHADA em orientação clara com a competência máxima', async ({ page }) => {
    await page.route('**/apuracoes**', async (route) => {
      const requisicao = route.request();
      const url = new URL(requisicao.url());

      if (url.pathname === '/apuracoes' && requisicao.method() === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
        return;
      }

      if (url.pathname === '/apuracoes' && requisicao.method() === 'POST') {
        await route.fulfill({
          status: 422,
          contentType: 'application/json',
          body: JSON.stringify({ erro: 'COMPETENCIA_NAO_FECHADA', competencia_maxima: '2026-08' }),
        });
        return;
      }

      await route.continue();
    });

    await page.reload();
    await page.getByRole('button', { name: 'Calcular DAS' }).click();

    await expect(page.getByText('Competência ainda não fechou', { exact: true })).toBeVisible();
    await expect(page.getByText(/Escolha uma competência até Agosto\/2026/)).toBeVisible();
    await expect(page.getByText('COMPETENCIA_NAO_FECHADA')).not.toBeVisible();
    await expect(page.getByRole('heading', { name: 'Resultado do cálculo' })).not.toBeVisible();
  });

  test('fluxo completo isolado: calcula, audita, edita com histórico e aprova', async ({ page }) => {
    const apuracaoInicial = apuracaoDetalhada();

    await page.route('**/apuracoes**', async (route) => {
      const requisicao = route.request();
      const url = new URL(requisicao.url());

      if (url.pathname === '/apuracoes' && requisicao.method() === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
        return;
      }

      if (url.pathname === '/apuracoes' && requisicao.method() === 'POST') {
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify(apuracaoInicial),
        });
        return;
      }

      if (url.pathname === `/apuracoes/${apuracaoInicial.id}` && requisicao.method() === 'PATCH') {
        const payload = requisicao.postDataJSON();
        expect(payload).toEqual({
          valor_editado: 999.99,
          motivo: 'Ajuste combinado com o cliente',
        });
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: apuracaoInicial.id,
            valor_editado: 999.99,
            historico_edicoes: [{
              valor_anterior: 984.8,
              valor_novo: 999.99,
              motivo: payload.motivo,
              editado_por: 'contador@teste.local',
              editado_em: '2026-08-21T18:00:00.000Z',
            }],
          }),
        });
        return;
      }

      if (url.pathname === `/apuracoes/${apuracaoInicial.id}/aprovar` && requisicao.method() === 'PATCH') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: apuracaoInicial.id,
            status: 'aprovado',
            aprovado_por: 'contador@teste.local',
            aprovado_em: '2026-08-21T18:05:00.000Z',
          }),
        });
        return;
      }

      await route.continue();
    });

    await page.reload();
    await page.getByRole('button', { name: 'Calcular DAS' }).click();

    await expect(page.getByRole('heading', { name: 'Resultado do cálculo' })).toBeVisible();
    await expect(page.locator('section', { hasText: 'Composição da RBT12' }).first().locator('tbody tr')).toHaveCount(12);
    await expect(page.getByText('Consideradas (1)')).toBeVisible();

    const secaoEditar = page.locator('section', { hasText: 'Editar valor' }).first();
    await secaoEditar.locator('input[type="number"]').fill('999.99');
    await secaoEditar.locator('textarea').fill('Ajuste combinado com o cliente');
    await secaoEditar.getByRole('button', { name: 'Salvar edição' }).click();

    const historico = page.locator('section', { hasText: 'Histórico de edições' }).first();
    await expect(historico.getByText('Ajuste combinado com o cliente')).toBeVisible();
    await expect(historico.getByText('por contador@teste.local')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Composição da RBT12' })).toBeVisible();

    await page.getByRole('button', { name: 'Aprovar DAS' }).click();
    await page.getByRole('button', { name: 'Confirmar aprovação' }).click();
    await expect(page.getByText('Aprovado', { exact: true })).toBeVisible();
    await expect(page.getByText(/Aprovado por contador@teste.local em/)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Editar valor' })).not.toBeVisible();
    await expect(page.getByRole('heading', { name: 'Composição da RBT12' })).toBeVisible();
  });

  test('edita o valor com motivo e o histórico de edições aparece na tela', async ({ page }) => {
    await abrirCompetenciaEmRascunho(page);

    const secaoEditar = page.locator('section', { hasText: 'Editar valor' }).first();
    await expect(secaoEditar).toBeVisible();

    const campoValor = secaoEditar.locator('input[type="number"]');
    await campoValor.fill('999.99');
    await secaoEditar.locator('textarea').fill('Ajuste combinado com o cliente');
    await secaoEditar.getByRole('button', { name: 'Salvar edição' }).click();

    const secaoHistorico = page.locator('section', { hasText: 'Histórico de edições' }).first();
    await expect(secaoHistorico).toBeVisible();
    await expect(secaoHistorico.getByText('Ajuste combinado com o cliente')).toBeVisible();
    await expect(secaoHistorico.getByText('R$ 999,99')).toBeVisible();
  });

  test('aprova o DAS via modal de confirmação e o status muda visualmente', async ({ page }) => {
    await abrirCompetenciaEmRascunho(page);

    // exact: o botão 'Excluir rascunho' (#500) também casa com o texto solto.
    await expect(page.getByText('Rascunho', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Aprovar DAS' }).click();
    await expect(page.getByRole('heading', { name: 'Confirmar aprovação' })).toBeVisible();
    await page.getByRole('button', { name: 'Confirmar aprovação' }).click();

    await expect(page.getByRole('heading', { name: 'Confirmar aprovação' })).not.toBeVisible();
    await expect(page.getByText('Aprovado', { exact: true })).toBeVisible();
    await expect(page.getByText(/Aprovado por .+ em/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Aprovar DAS' })).toBeDisabled();

    // Após aprovado, a apuração é imutável — o card de edição some.
    await expect(page.getByRole('heading', { name: 'Editar valor' })).not.toBeVisible();
  });
});

test.describe('Sidebar — Apuração Fiscal nested em Fiscal (issue #356, atualizado pelo #358)', () => {
  test('link direto de Apuração Fiscal não existe mais — vive sob Fiscal', async ({ page }) => {
    await login(page);

    const sidebar = page.locator('aside.nova-sidebar');
    await expect(sidebar.getByRole('link', { name: 'Apuração Fiscal' })).toHaveCount(0);
    await expect(sidebar.getByRole('link', { name: 'Fiscal', exact: true })).toBeVisible();
  });

  test('URL antiga /dashboard/apuracoes redireciona para /dashboard/fiscal/apuracao', async ({ page }) => {
    await login(page);
    await page.goto('/dashboard/apuracoes');

    await expect(page).toHaveURL(/\/dashboard\/fiscal\/apuracao$/);
    await expect(page.getByRole('heading', { name: 'Apuração Fiscal' })).toBeVisible();
  });

  test('highlight ativo em /dashboard/fiscal/apuracao', async ({ page }) => {
    await login(page);
    await page.goto('/dashboard/fiscal/apuracao');

    const sidebar = page.locator('aside.nova-sidebar');
    const link = sidebar.getByRole('link', { name: 'Fiscal', exact: true });
    await expect(link).toHaveClass(/bg-sky-400\/10/);

    const outroLink = sidebar.getByRole('link', { name: 'Contábil' });
    await expect(outroLink).not.toHaveClass(/bg-sky-400\/10/);
  });
});

test.describe('Apuração Fiscal — excluir rascunho e janela de anos (issue #500)', () => {
  test.beforeEach(async ({ page }) => {
    const token = tokenFrontendDeTeste();
    await page.addInitScript((valorToken) => window.localStorage.setItem('token', valorToken), token);
    await page.goto('/dashboard/fiscal/apuracao');
  });

  test('seletor de Ano vai do ano atual até 2020, sem cortar em ano atual - 4', async ({ page }) => {
    const anoAtual = new Date().getFullYear();
    const seletor = page.getByLabel('Ano');

    await expect(seletor.locator('option')).toHaveCount(anoAtual - 2020 + 1);
    await expect(seletor.locator('option').first()).toHaveText(String(anoAtual));
    await expect(seletor.locator('option').last()).toHaveText('2020');

    // O ano que a janela antiga escondia (atual - 5) agora é selecionável.
    await seletor.selectOption(String(anoAtual - 5));
    await expect(seletor).toHaveValue(String(anoAtual - 5));
  });

  test('exclui o rascunho pelo modal e a competência volta ao estado não apurado', async ({ page }) => {
    const apuracao = apuracaoDetalhada({ id: 'apuracao-excluir' });
    let excluida = false;
    let chamadasDelete = 0;

    await page.route('**/apuracoes**', async (route) => {
      const requisicao = route.request();
      const url = new URL(requisicao.url());

      if (url.pathname === '/apuracoes' && requisicao.method() === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
        return;
      }

      if (url.pathname === '/apuracoes' && requisicao.method() === 'POST') {
        // Depois do DELETE o registro sumiu — um novo cálculo cria outro
        // rascunho em vez de esbarrar no 409 de duplicata.
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify(excluida ? { ...apuracao, id: 'apuracao-recriada' } : apuracao),
        });
        return;
      }

      if (url.pathname === `/apuracoes/${apuracao.id}` && requisicao.method() === 'DELETE') {
        chamadasDelete += 1;
        excluida = true;
        await route.fulfill({ status: 204, body: '' });
        return;
      }

      await route.continue();
    });

    await page.reload();
    await page.getByRole('button', { name: 'Calcular DAS' }).click();
    await expect(page.getByRole('heading', { name: 'Resultado do cálculo' })).toBeVisible();

    // Cancelar não remove nada.
    await page.getByRole('button', { name: 'Excluir rascunho' }).click();
    await expect(page.getByRole('heading', { name: 'Excluir rascunho' })).toBeVisible();
    await page.getByRole('button', { name: 'Cancelar' }).click();
    await expect(page.getByRole('heading', { name: 'Excluir rascunho' })).not.toBeVisible();
    await expect(page.getByRole('heading', { name: 'Resultado do cálculo' })).toBeVisible();
    expect(chamadasDelete).toBe(0);

    await page.getByRole('button', { name: 'Excluir rascunho' }).click();
    await expect(page.getByText(/O cálculo e o histórico de edições serão perdidos/)).toBeVisible();
    await page.getByRole('button', { name: 'Confirmar exclusão' }).click();

    await expect(page.getByRole('heading', { name: 'Excluir rascunho' })).not.toBeVisible();
    await expect(page.getByRole('heading', { name: 'Resultado do cálculo' })).not.toBeVisible();
    await expect(page.getByRole('heading', { name: 'Editar valor' })).not.toBeVisible();
    await expect(page.getByRole('button', { name: 'Aprovar DAS' })).toHaveCount(0);
    expect(chamadasDelete).toBe(1);

    // A mesma competência pode ser recalculada do zero.
    await page.getByRole('button', { name: 'Calcular DAS' }).click();
    await expect(page.getByRole('heading', { name: 'Resultado do cálculo' })).toBeVisible();
  });

  test('apuração aprovada não oferece exclusão', async ({ page }) => {
    const apuracao = apuracaoDetalhada({
      id: 'apuracao-aprovada',
      status: 'aprovado',
      aprovado_por: 'contador@teste.local',
      aprovado_em: '2026-08-21T18:05:00.000Z',
    });

    await page.route('**/apuracoes**', async (route) => {
      const requisicao = route.request();
      const url = new URL(requisicao.url());

      if (url.pathname === '/apuracoes' && requisicao.method() === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
        return;
      }

      if (url.pathname === '/apuracoes' && requisicao.method() === 'POST') {
        await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(apuracao) });
        return;
      }

      await route.continue();
    });

    await page.reload();
    await page.getByRole('button', { name: 'Calcular DAS' }).click();

    await expect(page.getByRole('heading', { name: 'Resultado do cálculo' })).toBeVisible();
    await expect(page.getByText(/Aprovado por contador@teste.local em/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Excluir rascunho' })).toHaveCount(0);
  });

  test('erro do backend aparece no modal e o rascunho continua na tela', async ({ page }) => {
    const apuracao = apuracaoDetalhada({ id: 'apuracao-conflito' });

    await page.route('**/apuracoes**', async (route) => {
      const requisicao = route.request();
      const url = new URL(requisicao.url());

      if (url.pathname === '/apuracoes' && requisicao.method() === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
        return;
      }

      if (url.pathname === '/apuracoes' && requisicao.method() === 'POST') {
        await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(apuracao) });
        return;
      }

      if (url.pathname === `/apuracoes/${apuracao.id}` && requisicao.method() === 'DELETE') {
        await route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({ erro: 'Apuração já aprovada não pode ser excluída' }),
        });
        return;
      }

      await route.continue();
    });

    await page.reload();
    await page.getByRole('button', { name: 'Calcular DAS' }).click();
    await expect(page.getByRole('heading', { name: 'Resultado do cálculo' })).toBeVisible();

    await page.getByRole('button', { name: 'Excluir rascunho' }).click();
    await page.getByRole('button', { name: 'Confirmar exclusão' }).click();

    await expect(page.getByText('Apuração já aprovada não pode ser excluída')).toBeVisible();
    await page.getByRole('button', { name: 'Cancelar' }).click();
    await expect(page.getByRole('heading', { name: 'Resultado do cálculo' })).toBeVisible();
  });
});

test.describe('Apuração Fiscal — RBT12 proporcional e data de início (BUG-APUR-08)', () => {
  const MESES_ANTERIORES = Array.from({ length: 12 }, (_, indice) => {
    const mes = ((indice + 7) % 12) + 1;
    return { mes, ano: indice + 7 >= 12 ? 2026 : 2025 };
  });

  // Janela de agosto/2026 (ago/2025 a jul/2026); `comDado` define quantos meses
  // finais têm receita e `omitidos` quantos meses iniciais saem da lista — o
  // backend (#621) remove os meses anteriores ao início em vez de marcá-los.
  function janela(comDado: number, omitidos = 0) {
    return MESES_ANTERIORES.slice(omitidos).map(({ mes, ano }, posicao) => {
      const indice = posicao + omitidos;
      const tem = indice >= 12 - comDado;
      return {
        referencia: `${ano}-${String(mes).padStart(2, '0')}`,
        mes,
        ano,
        receita_nfes: tem ? 50000 : 0,
        receita_historico: 0,
        total: tem ? 50000 : 0,
        periodo_fechado: true,
      };
    });
  }

  async function abrirApuracao(page: Page, apuracao: Record<string, unknown>) {
    await page.addInitScript((token) => window.localStorage.setItem('token', token), tokenFrontendDeTeste());
    await page.goto('/dashboard/fiscal/apuracao');

    await page.route('**/apuracoes**', async (route) => {
      const requisicao = route.request();
      const url = new URL(requisicao.url());

      if (url.pathname === '/apuracoes' && requisicao.method() === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([
          { id: apuracao.id, regime: 'simples_nacional' },
        ]) });
        return;
      }

      if (url.pathname === `/apuracoes/${apuracao.id}` && requisicao.method() === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(apuracao) });
        return;
      }

      await route.continue();
    });

    await page.reload();
    await page.getByLabel('Mês').selectOption('8');
    await page.getByLabel('Ano').selectOption('2026');
    await page.getByRole('button', { name: 'Calcular DAS' }).click();
    await expect(page.getByRole('heading', { name: 'Composição da RBT12' })).toBeVisible();
  }

  test('RBT12 proporcional exibe o banner azul com N e lista só os meses de atividade', async ({ page }) => {
    await abrirApuracao(page, apuracaoDetalhada({
      id: 'apuracao-proporcional',
      rbt12: 600000,
      rbt12_usado: 600000,
      rbt12_metodo: 'proporcional_inicio_atividade',
      meses_atividade: 2,
      rbt12_mensal: janela(2, 10),
    }));

    const banner = page.getByTestId('aviso-rbt12-proporcional');
    await expect(banner).toContainText('média dos 2 meses de atividade × 12');
    await expect(page.getByTestId('aviso-sem-data-inicio')).toHaveCount(0);

    const composicao = page.locator('section', { hasText: 'Composição da RBT12' }).first();
    await expect(composicao.locator('tbody tr')).toHaveCount(2);
    await expect(composicao.locator('tbody')).toContainText('Junho/2026');
    await expect(composicao.locator('tbody')).not.toContainText('Maio/2026');
  });

  test('1º mês de atividade exibe "receita do mês × 12" em vez de média', async ({ page }) => {
    await abrirApuracao(page, apuracaoDetalhada({
      id: 'apuracao-primeiro-mes',
      rbt12: 600000,
      rbt12_usado: 600000,
      rbt12_metodo: 'proporcional_inicio_atividade',
      meses_atividade: 0,
      rbt12_mensal: [],
    }));

    const banner = page.getByTestId('aviso-rbt12-proporcional');
    await expect(banner).toContainText('1º mês de atividade, receita do mês × 12');
    await expect(banner).not.toContainText('média');
    await expect(banner).not.toContainText('0 meses');
  });

  test('sem data de início e com poucos meses de dado exibe o banner âmbar', async ({ page }) => {
    await abrirApuracao(page, apuracaoDetalhada({
      id: 'apuracao-sem-data',
      data_inicio_atividade: null, // FRONT-APUR-1: o aviso só vale com o cadastro sem a data
      rbt12_metodo: 'janela_12_meses',
      meses_atividade: null,
      rbt12_mensal: janela(3),
    }));

    await expect(page.getByTestId('aviso-sem-data-inicio')).toContainText('não tem data de início de atividade');
    await expect(page.getByTestId('aviso-rbt12-proporcional')).toHaveCount(0);
  });

  test('cliente com 12 meses de dado não exibe banner nenhum', async ({ page }) => {
    await abrirApuracao(page, apuracaoDetalhada({
      id: 'apuracao-normal',
      rbt12_metodo: 'janela_12_meses',
      meses_atividade: null,
      rbt12_mensal: janela(12),
    }));

    await expect(page.getByTestId('aviso-sem-data-inicio')).toHaveCount(0);
    await expect(page.getByTestId('aviso-rbt12-proporcional')).toHaveCount(0);
  });
});

test.describe('Apuração Fiscal — aviso ao recalcular e feedback de sucesso (BUG-APUR-10)', () => {
  // Abre uma apuração em rascunho (GET existente) e devolve os contadores das
  // chamadas de recálculo/exclusão; `respostaRecalculo` é o corpo do PATCH.
  async function abrirRascunho(
    page: Page,
    apuracao: Record<string, unknown>,
    respostaRecalculo: Record<string, unknown> = {},
  ) {
    const chamadas = { recalculos: 0, exclusoes: 0 };

    await page.addInitScript((token) => window.localStorage.setItem('token', token), tokenFrontendDeTeste());
    await page.goto('/dashboard/fiscal/apuracao');

    await page.route('**/apuracoes**', async (route) => {
      const requisicao = route.request();
      const url = new URL(requisicao.url());
      const metodo = requisicao.method();

      if (url.pathname === '/apuracoes' && metodo === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([
          { id: apuracao.id, regime: 'simples_nacional' },
        ]) });
        return;
      }

      if (url.pathname === `/apuracoes/${apuracao.id}` && metodo === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(apuracao) });
        return;
      }

      if (url.pathname === `/apuracoes/${apuracao.id}/recalcular` && metodo === 'PATCH') {
        chamadas.recalculos += 1;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ...apuracao, valor_editado: null, valor_calculado: 943.48, ...respostaRecalculo }),
        });
        return;
      }

      if (url.pathname === `/apuracoes/${apuracao.id}` && metodo === 'DELETE') {
        chamadas.exclusoes += 1;
        await route.fulfill({ status: 204, body: '' });
        return;
      }

      await route.continue();
    });

    await page.reload();
    await page.getByLabel('Mês').selectOption('8');
    await page.getByLabel('Ano').selectOption('2026');
    await page.getByRole('button', { name: 'Calcular DAS' }).click();
    await expect(page.getByRole('heading', { name: 'Resultado do cálculo' })).toBeVisible();

    return chamadas;
  }

  test('recalcular sem edição manual não abre modal e mostra os dois valores', async ({ page }) => {
    const chamadas = await abrirRascunho(page, apuracaoDetalhada({ id: 'apuracao-rec-simples' }));

    await page.getByRole('button', { name: 'Recalcular' }).click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('mensagem-sucesso')).toHaveText('DAS recalculado: de R$ 984,80 para R$ 943,48.');
    expect(chamadas.recalculos).toBe(1);
  });

  test('recalcular com edição manual pede confirmação; Cancelar não chama a API', async ({ page }) => {
    // O backend não devolve flag de descarte: o aviso vem do estado anterior ao recálculo.
    const chamadas = await abrirRascunho(
      page,
      apuracaoDetalhada({ id: 'apuracao-rec-editada', valor_editado: 930 }),
    );

    await page.getByRole('button', { name: 'Recalcular' }).click();
    const dialogo = page.getByRole('dialog');
    await expect(dialogo).toContainText('valor editado manualmente (R$ 930,00)');
    await expect(dialogo.getByRole('button', { name: 'Cancelar' })).toBeFocused();

    await dialogo.getByRole('button', { name: 'Cancelar' }).click();
    await expect(dialogo).toHaveCount(0);
    expect(chamadas.recalculos).toBe(0);

    // Esc também fecha.
    await page.getByRole('button', { name: 'Recalcular' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(chamadas.recalculos).toBe(0);

    await page.getByRole('button', { name: 'Recalcular' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Recalcular' }).click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('mensagem-sucesso')).toHaveText(
      'DAS recalculado: de R$ 930,00 para R$ 943,48. A edição manual anterior foi descartada.',
    );
    expect(chamadas.recalculos).toBe(1);
  });

  test('excluir mostra a mensagem verde mesmo com a tela voltando ao estado inicial', async ({ page }) => {
    const chamadas = await abrirRascunho(page, apuracaoDetalhada({ id: 'apuracao-exc' }));

    await page.getByRole('button', { name: 'Excluir rascunho' }).click();
    await page.getByRole('button', { name: 'Confirmar exclusão' }).click();

    await expect(page.getByRole('heading', { name: 'Resultado do cálculo' })).not.toBeVisible();
    await expect(page.getByTestId('mensagem-sucesso')).toHaveText('Rascunho de 08/2026 excluído.');
    expect(chamadas.exclusoes).toBe(1);

    // Some sozinha em ~5 s.
    await expect(page.getByTestId('mensagem-sucesso')).toHaveCount(0, { timeout: 8000 });
  });
});

test.describe('Apuração Fiscal — aviso de responsabilidade na aprovação (BUG-APUR-18)', () => {
  async function abrirRascunho(page: Page) {
    const apuracao = apuracaoDetalhada({ id: 'apuracao-aprovar' });
    const chamadas = { aprovacoes: 0 };

    await page.addInitScript((token) => window.localStorage.setItem('token', token), tokenFrontendDeTeste());
    await page.goto('/dashboard/fiscal/apuracao');

    await page.route('**/apuracoes**', async (route) => {
      const requisicao = route.request();
      const url = new URL(requisicao.url());

      if (url.pathname === '/apuracoes' && requisicao.method() === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([
          { id: apuracao.id, regime: 'simples_nacional' },
        ]) });
        return;
      }

      if (url.pathname === `/apuracoes/${apuracao.id}` && requisicao.method() === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(apuracao) });
        return;
      }

      if (url.pathname === `/apuracoes/${apuracao.id}/aprovar` && requisicao.method() === 'PATCH') {
        chamadas.aprovacoes += 1;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: apuracao.id,
            status: 'aprovado',
            aprovado_por: 'contador@teste.local',
            aprovado_em: '2026-08-21T18:05:00.000Z',
          }),
        });
        return;
      }

      await route.continue();
    });

    await page.reload();
    await page.getByLabel('Mês').selectOption('8');
    await page.getByLabel('Ano').selectOption('2026');
    await page.getByRole('button', { name: 'Calcular DAS' }).click();
    await expect(page.getByRole('heading', { name: 'Resultado do cálculo' })).toBeVisible();

    return chamadas;
  }

  test('o botão fica desabilitado até marcar a ciência e o modal traz o resumo de conferência', async ({ page }) => {
    await abrirRascunho(page);

    await page.getByRole('button', { name: 'Aprovar DAS' }).click();
    const confirmar = page.getByRole('button', { name: 'Confirmar aprovação' });

    await expect(page.getByText(/A aprovação é de responsabilidade do contador/)).toBeVisible();
    const resumo = page.getByTestId('resumo-conferencia');
    await expect(resumo).toContainText('R$ 250.000,00');
    await expect(resumo).toContainText('Anexo I');
    await expect(resumo).toContainText('R$ 20.000,00');
    await expect(resumo).toContainText('4,924%');
    await expect(resumo).toContainText('R$ 984,80');

    await expect(confirmar).toBeDisabled();
    await page.getByLabel('Conferi os valores acima').check();
    await expect(confirmar).toBeEnabled();
  });

  test('marcar a ciência habilita e a aprovação chama a API', async ({ page }) => {
    const chamadas = await abrirRascunho(page);

    await page.getByRole('button', { name: 'Aprovar DAS' }).click();
    await page.getByLabel('Conferi os valores acima').check();
    await page.getByRole('button', { name: 'Confirmar aprovação' }).click();

    await expect(page.getByText(/Aprovado por contador@teste.local em/)).toBeVisible();
    expect(chamadas.aprovacoes).toBe(1);
  });

  test('reabrir o modal reseta a ciência', async ({ page }) => {
    await abrirRascunho(page);

    await page.getByRole('button', { name: 'Aprovar DAS' }).click();
    await page.getByLabel('Conferi os valores acima').check();
    await page.getByRole('button', { name: 'Cancelar' }).click();

    await page.getByRole('button', { name: 'Aprovar DAS' }).click();
    await expect(page.getByLabel('Conferi os valores acima')).not.toBeChecked();
    await expect(page.getByRole('button', { name: 'Confirmar aprovação' })).toBeDisabled();
  });
});

test.describe('Apuração Fiscal — Composição da RBT12 no mobile (BUG-APUR-16)', () => {
  async function abrirComposicao(page: Page) {
    const apuracao = apuracaoDetalhada({ id: 'apuracao-mobile' });

    await page.addInitScript((token) => window.localStorage.setItem('token', token), tokenFrontendDeTeste());
    await page.goto('/dashboard/fiscal/apuracao');

    await page.route('**/apuracoes**', async (route) => {
      const requisicao = route.request();
      const url = new URL(requisicao.url());

      if (url.pathname === '/apuracoes' && requisicao.method() === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([
          { id: apuracao.id, regime: 'simples_nacional' },
        ]) });
        return;
      }

      if (url.pathname === `/apuracoes/${apuracao.id}` && requisicao.method() === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(apuracao) });
        return;
      }

      await route.continue();
    });

    await page.reload();
    await page.getByLabel('Mês').selectOption('8');
    await page.getByLabel('Ano').selectOption('2026');
    await page.getByRole('button', { name: 'Calcular DAS' }).click();
    await expect(page.getByRole('heading', { name: 'Composição da RBT12' })).toBeVisible();
  }

  test('a 390 px mostra Histórico informado e Total em cartões, sem overflow de página', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await abrirComposicao(page);

    const cartoes = page.getByTestId('composicao-rbt12-cartoes');
    await expect(cartoes.locator('dl')).toHaveCount(12);
    await expect(cartoes.getByText('Histórico informado').first()).toBeVisible();
    await expect(cartoes.getByText('Total', { exact: true }).first()).toBeVisible();
    await expect(cartoes.getByText('RBT12', { exact: true })).toBeVisible();

    // A tabela larga fica fora da tela e da árvore de acessibilidade.
    await expect(page.locator('table').first()).toBeHidden();

    const larguras = await page.evaluate(() => ({
      pagina: document.documentElement.scrollWidth,
      janela: window.innerWidth,
    }));
    expect(larguras.pagina).toBeLessThanOrEqual(larguras.janela);
  });

  test('no desktop a tabela segue como antes e os cartões ficam ocultos', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await abrirComposicao(page);

    const composicao = page.locator('section', { hasText: 'Composição da RBT12' }).first();
    await expect(composicao.locator('tbody tr')).toHaveCount(12);
    await expect(composicao.getByRole('columnheader', { name: 'Histórico informado' })).toBeVisible();
    await expect(composicao.getByRole('columnheader', { name: 'Total' })).toBeVisible();
    await expect(page.getByTestId('composicao-rbt12-cartoes')).toBeHidden();
  });
});

test.describe('Apuração Fiscal — precisão e nome do cliente (BUG-APUR-14)', () => {
  async function abrirApuracaoMockada(page: Page, overrides = {}) {
    const apuracao = apuracaoDetalhada({
      id: 'apuracao-precisao',
      cliente_nome: 'Cliente Teste',
      rbt12: 240000,
      rbt12_usado: 240000,
      aliquota_nominal: 0.073,
      aliquota_efetiva: 0.04825,
      valor_calculado: 965,
      ...overrides,
    });

    await page.addInitScript((token) => window.localStorage.setItem('token', token), tokenFrontendDeTeste());
    await page.route('**/apuracoes**', async (route) => {
      const requisicao = route.request();
      const url = new URL(requisicao.url());

      if (url.pathname === '/apuracoes' && requisicao.method() === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([
          { id: apuracao.id, regime: 'simples_nacional' },
        ]) });
        return;
      }

      if (url.pathname === `/apuracoes/${apuracao.id}` && requisicao.method() === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(apuracao) });
        return;
      }

      await route.continue();
    });

    await page.goto('/dashboard/fiscal/apuracao');
    await page.getByLabel('Mês').selectOption('8');
    await page.getByLabel('Ano').selectOption('2026');
    await page.getByRole('button', { name: 'Calcular DAS' }).click();
    const resultado = page.locator('section', { hasText: 'Resultado do cálculo' }).first();
    await expect(resultado.getByRole('heading', { name: 'Resultado do cálculo' })).toBeVisible();
    return resultado;
  }

  test('mostra até quatro casas nas alíquotas e mantém o DAS de R$ 965,00', async ({ page }) => {
    // folha12 preenchido = Fator R apurado (não provisório #619 / review #633).
    const resultado = await abrirApuracaoMockada(page, { fator_r: 0.4, folha12: 96000 });
    await expect(resultado.getByText('Alíquota nominal', { exact: true }).locator('..')).toContainText('7,30%');
    await expect(resultado.getByText('Alíquota efetiva', { exact: true }).locator('..')).toContainText('4,825%');
    await expect(resultado.getByText('Fator R', { exact: true }).locator('..')).toContainText('40,00%');
    await expect(resultado.getByText('Valor do DAS', { exact: true }).locator('..')).toContainText('R$ 965,00');
  });

  test('admin_cliente vê o nome da empresa no cabeçalho e nos dois modais', async ({ page }) => {
    const resultado = await abrirApuracaoMockada(page);
    const cabecalho = resultado.getByText('Cliente Teste · Agosto/2026', { exact: true });
    await expect(cabecalho).toBeVisible();
    await expect(cabecalho).not.toContainText('@');

    await page.getByRole('button', { name: 'Aprovar DAS' }).click();
    const modalAprovar = page.getByRole('heading', { name: 'Confirmar aprovação' }).locator('..');
    await expect(modalAprovar).toContainText('Cliente Teste');
    await expect(modalAprovar).not.toContainText('@');
    await page.getByRole('button', { name: 'Cancelar' }).click();

    await page.getByRole('button', { name: 'Excluir rascunho' }).click();
    const modalExcluir = page.getByRole('heading', { name: 'Excluir rascunho' }).locator('..');
    await expect(modalExcluir).toContainText('Cliente Teste');
    await expect(modalExcluir).not.toContainText('@');
  });

  test('sem nome da empresa não usa o e-mail do usuário como fallback', async ({ page }) => {
    const resultado = await abrirApuracaoMockada(page, { cliente_nome: null });
    await expect(resultado.getByText(/Agosto\/2026/)).not.toContainText('@');
  });
});

test.describe('Apuração Fiscal — chip FS12 só com Fator R (BUG-APUR-11 / #611)', () => {
  async function abrirApuracaoMockada(page: Page, overrides = {}) {
    const apuracao = apuracaoDetalhada({
      id: 'apuracao-folha-status',
      cliente_nome: 'Cliente Teste',
      ...overrides,
    });

    await page.addInitScript((token) => window.localStorage.setItem('token', token), tokenFrontendDeTeste());
    await page.route('**/apuracoes**', async (route) => {
      const requisicao = route.request();
      const url = new URL(requisicao.url());

      if (url.pathname === '/apuracoes' && requisicao.method() === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([{ id: apuracao.id, regime: 'simples_nacional' }]),
        });
        return;
      }

      if (url.pathname === `/apuracoes/${apuracao.id}` && requisicao.method() === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(apuracao),
        });
        return;
      }

      await route.continue();
    });

    await page.goto('/dashboard/fiscal/apuracao');
    await page.getByLabel('Mês').selectOption('8');
    await page.getByLabel('Ano').selectOption('2026');
    await page.getByRole('button', { name: 'Calcular DAS' }).click();
    const resultado = page.locator('section', { hasText: 'Resultado do cálculo' }).first();
    await expect(resultado.getByRole('heading', { name: 'Resultado do cálculo' })).toBeVisible();
    return resultado;
  }

  test('Anexo I legado com folha_status pendente não mostra o chip FS12', async ({ page }) => {
    const resultado = await abrirApuracaoMockada(page, {
      anexo_original: 'I',
      anexo_efetivo: 'I',
      fator_r: null,
      folha_status: 'pendente',
    });

    await expect(resultado.getByText('Folha (FS12)')).toHaveCount(0);
    await expect(resultado.getByText('Folha pendente')).toHaveCount(0);
  });

  test('Anexo V com Fator R mostra o chip de status da folha', async ({ page }) => {
    const resultado = await abrirApuracaoMockada(page, {
      anexo_original: 'V',
      anexo_efetivo: 'III',
      fator_r: 0.4,
      folha12: 96000,
      folha_status: 'verificado',
    });

    await expect(resultado.getByText('Folha (FS12)')).toBeVisible();
    await expect(resultado.getByText('Folha em dia')).toBeVisible();
  });
});


// ---------------------------------------------------------------------------
// FRONT-APUR-1 (#768) — o contador não vê código interno, o DAS provisório diz
// que é provisório e o aviso de início de atividade só aparece sem a data.
// Tudo com a API simulada (page.route): nenhum desses estados dá para forçar
// no banco de dev sem sujá-lo. Cada teste foi provado por mutação (ver PR).
// ---------------------------------------------------------------------------
type RespostaSimulada = { status: number; body: unknown };

type SimulacaoApuracao = {
  // Apuração que já existe: a tela a abre em vez de criar.
  existente?: Record<string, unknown>;
  // Resposta do POST /apuracoes (criação) ou 'abortar' para simular rede fora do ar.
  criar?: RespostaSimulada | 'abortar';
  recalcular?: RespostaSimulada;
  aprovar?: RespostaSimulada;
};

async function abrirApuracaoSimulada(page: Page, simulacao: SimulacaoApuracao, mes = 8, ano = 2026) {
  await page.addInitScript((token) => window.localStorage.setItem('token', token), tokenFrontendDeTeste());

  await page.route('**/apuracoes**', async (route) => {
    const requisicao = route.request();
    const { pathname } = new URL(requisicao.url());
    const metodo = requisicao.method();
    const json = (resposta: RespostaSimulada) =>
      route.fulfill({ status: resposta.status, contentType: 'application/json', body: JSON.stringify(resposta.body) });

    if (pathname === '/apuracoes' && metodo === 'GET') {
      const lista = simulacao.existente ? [{ id: simulacao.existente.id, regime: 'simples_nacional' }] : [];
      return json({ status: 200, body: lista });
    }
    if (simulacao.existente && pathname === `/apuracoes/${simulacao.existente.id}` && metodo === 'GET') {
      return json({ status: 200, body: simulacao.existente });
    }
    if (pathname === '/apuracoes' && metodo === 'POST' && simulacao.criar) {
      return simulacao.criar === 'abortar' ? route.abort('connectionrefused') : json(simulacao.criar);
    }
    if (pathname.endsWith('/recalcular') && metodo === 'PATCH' && simulacao.recalcular) {
      return json(simulacao.recalcular);
    }
    if (pathname.endsWith('/aprovar') && metodo === 'PATCH' && simulacao.aprovar) {
      return json(simulacao.aprovar);
    }
    return route.continue();
  });

  await page.goto('/dashboard/fiscal/apuracao');
  await page.getByLabel('Mês').selectOption(String(mes));
  await page.getByLabel('Ano').selectOption(String(ano));
  await page.getByRole('button', { name: 'Calcular DAS' }).click();
}

const MOTIVO_FOLHA_EM_PROCESSAMENTO =
  'A folha ainda aguarda confirmação ou processamento. Meses pendentes: 2026-05, 2026-06.';
const MOTIVO_FALHA_ENVIO =
  'O agente não conseguiu enviar a planilha destes meses. Corrija ou recoloque o arquivo nas pastas Folha/2026-05, Folha/2026-06 do computador do escritório: o agente confirma o envio completo do mês na próxima verificação. Planilha enviada pela tela de Folha não substitui essa confirmação.';

// Cliente C do QA-F: Anexo V, folha ainda não confirmada → provisório (fator_r 0 é sentinela).
function apuracaoProvisoria(overrides = {}) {
  return apuracaoDetalhada({
    id: 'apuracao-provisoria',
    anexo_original: 'V',
    anexo_efetivo: 'V',
    anexo: 'V',
    fator_r: 0,
    folha12: null,
    folha_status: 'pendente',
    receita_mes: 20000,
    valor_calculado: 3150,
    aliquota_efetiva: 0.1575,
    data_inicio_atividade: '2018-03-01',
    bloqueio_folha: {
      erro: 'FOLHA_PENDENTE',
      motivo: MOTIVO_FOLHA_EM_PROCESSAMENTO,
      mesesPendentes: ['2026-05', '2026-06'],
    },
    ...overrides,
  });
}

test.describe('FRONT-APUR-1 — erros do cálculo em português, sem código interno (PRB-AP-42)', () => {
  const CASOS = [
    {
      codigo: 'RBT12_ACIMA_DO_LIMITE', // cliente F, 09/2026
      extras: {},
      titulo: 'Receita acima do limite do Simples Nacional',
      texto: /passou de R\$ 4,8 milhões, o teto do Simples Nacional.*verifique se o cliente precisa ser desenquadrado/,
    },
    {
      codigo: 'PERIODO_ANTERIOR_AO_INICIO_ATIVIDADE', // cliente A, 05/2026
      extras: { data_inicio_atividade: '2026-06-15' },
      titulo: 'Competência anterior ao início de atividade',
      texto: /anterior ao início de atividade do cliente \(15\/06\/2026\).*a partir de Junho\/2026/,
    },
    {
      codigo: 'ANEXO_INVALIDO',
      extras: {},
      titulo: 'Cliente sem Anexo do Simples definido',
      texto: /Informe o Anexo em Clientes/,
    },
    {
      codigo: 'RBT12_INVALIDO',
      extras: {},
      titulo: 'Receita dos 12 meses inválida',
      texto: /receita dos últimos 12 meses \(RBT12\) calculada para este cliente é inválida/,
    },
    {
      codigo: 'RECEITA_MES_INVALIDA',
      extras: {},
      titulo: 'Receita da competência inválida',
      texto: /receita da competência calculada para este cliente é inválida/,
    },
    {
      codigo: 'FOLHA12_INVALIDA',
      extras: {},
      titulo: 'Folha dos 12 meses inválida',
      texto: /folha dos últimos 12 meses, usada no Fator R, calculada para este cliente é inválida/,
    },
    {
      codigo: 'FATOR_R_SEM_FOLHA',
      extras: {},
      titulo: 'Não foi possível calcular o Fator R',
      texto: /Importe as folhas de pagamento dos 12 meses anteriores/,
    },
    {
      codigo: 'FOLHA_PENDENTE',
      extras: { motivo: MOTIVO_FOLHA_EM_PROCESSAMENTO, mesesPendentes: ['2026-05', '2026-06'] },
      titulo: 'Folha de pagamento pendente',
      texto: /A folha ainda aguarda confirmação ou processamento\. Meses pendentes: 05\/2026, 06\/2026\./,
    },
  ];

  for (const caso of CASOS) {
    test(`${caso.codigo} vira "${caso.titulo}" e o código não aparece`, async ({ page }) => {
      await abrirApuracaoSimulada(page, {
        criar: { status: caso.codigo === 'FOLHA_PENDENTE' ? 409 : 422, body: { erro: caso.codigo, ...caso.extras } },
      });

      const cartao = page.getByTestId('erro-apuracao');
      await expect(cartao).toBeVisible();
      await expect(cartao).toContainText(caso.titulo);
      await expect(cartao).toContainText(caso.texto);
      await expect(page.locator('body')).not.toContainText(caso.codigo);
      await expect(page.getByRole('heading', { name: 'Resultado do cálculo' })).toHaveCount(0);
    });
  }

  test('código que a tela não conhece vira mensagem genérica, nunca o próprio código', async ({ page }) => {
    await abrirApuracaoSimulada(page, { criar: { status: 422, body: { erro: 'CODIGO_NOVO_DO_BACKEND' } } });

    await expect(page.getByTestId('erro-apuracao')).toContainText('Não foi possível calcular o DAS. Tente novamente');
    await expect(page.locator('body')).not.toContainText('CODIGO_NOVO_DO_BACKEND');
  });

  test('frase em português do backend passa como está', async ({ page }) => {
    await abrirApuracaoSimulada(page, {
      criar: { status: 409, body: { erro: 'Já existe uma apuração para este cliente, período e regime' } },
    });

    await expect(page.getByTestId('erro-apuracao')).toContainText('Já existe uma apuração para este cliente, período e regime');
  });

  test('frase do backend que cita campo da API (snake_case) vira mensagem genérica', async ({ page }) => {
    await abrirApuracaoSimulada(
      page,
      {
        existente: apuracaoProvisoria(),
        recalcular: { status: 400, body: { erro: 'valor_editado deve ter até duas casas decimais' } },
      },
      7,
    );
    await page.getByRole('button', { name: 'Recalcular' }).click();

    await expect(page.getByText('Não foi possível recalcular o DAS.')).toBeVisible();
    await expect(page.locator('body')).not.toContainText('valor_editado');
  });

  test('editar valor com mais de duas casas decimais é barrado na tela, sem mostrar o erro do backend', async ({ page }) => {
    await abrirApuracaoSimulada(page, { existente: apuracaoProvisoria() }, 7);

    const secaoEditar = page.locator('section', { hasText: 'Editar valor' }).first();
    await secaoEditar.locator('input[type="number"]').fill('10.555');
    await secaoEditar.locator('textarea').fill('teste');
    await secaoEditar.getByRole('button', { name: 'Salvar edição' }).click();

    await expect(secaoEditar.getByText('Use no máximo duas casas decimais.')).toBeVisible();
    await expect(page.locator('body')).not.toContainText('valor_editado');
  });

  test('sem resposta do servidor a tela fala em português, não "Network Error"', async ({ page }) => {
    await abrirApuracaoSimulada(page, { criar: 'abortar' });

    await expect(page.getByTestId('erro-apuracao')).toContainText('Não foi possível falar com o servidor');
    await expect(page.locator('body')).not.toContainText(/network error/i);
  });

  test('Recalcular do provisório traduz o erro na própria faixa do cartão (cliente C 07/2026)', async ({ page }) => {
    await abrirApuracaoSimulada(
      page,
      {
        existente: apuracaoProvisoria({ periodo_mes: 7 }),
        recalcular: { status: 422, body: { erro: 'FATOR_R_SEM_FOLHA' } },
      },
      7,
    );
    await page.getByRole('button', { name: 'Recalcular' }).click();

    await expect(page.getByText(/Não foi possível calcular o Fator R\. Importe as folhas/)).toBeVisible();
    await expect(page.locator('body')).not.toContainText('FATOR_R_SEM_FOLHA');
  });

  test('Recalcular com folha pendente mostra o motivo da folha, não a frase de "aprovar"', async ({ page }) => {
    await abrirApuracaoSimulada(page, {
      existente: apuracaoProvisoria(),
      recalcular: {
        status: 409,
        body: { erro: 'FOLHA_PENDENTE', motivo: MOTIVO_FOLHA_EM_PROCESSAMENTO, mesesPendentes: ['2026-05', '2026-06'] },
      },
    });
    await page.getByRole('button', { name: 'Recalcular' }).click();

    await expect(page.getByText(/Meses pendentes: 05\/2026, 06\/2026/).last()).toBeVisible();
    await expect(page.locator('body')).not.toContainText('FOLHA_PENDENTE');
    await expect(page.getByText(/antes de aprovar o DAS/)).toHaveCount(0);
  });

  test('aprovar com 409 de folha mostra o motivo no modal, sem código', async ({ page }) => {
    await abrirApuracaoSimulada(page, {
      existente: apuracaoDetalhada({ id: 'apuracao-aprovar' }), // a tela acha que dá; a API barra
      aprovar: { status: 409, body: { erro: 'FOLHA_PENDENTE', motivo: MOTIVO_FALHA_ENVIO, mesesPendentes: ['2026-05', '2026-06'] } },
    });
    await page.getByRole('button', { name: 'Aprovar DAS' }).click();
    await page.getByLabel('Conferi os valores acima').check();
    await page.getByRole('button', { name: 'Confirmar aprovação' }).click();

    await expect(page.getByText(/O agente não conseguiu enviar a planilha destes meses/)).toBeVisible();
    // Nome de pasta fica como está (o contador procura assim no computador); o resto vira MM/AAAA.
    await expect(page.getByText(/Folha\/2026-05, Folha\/2026-06/)).toBeVisible();
    await expect(page.locator('body')).not.toContainText('FOLHA_PENDENTE');
  });
});

test.describe('FRONT-APUR-1 — DAS provisório se identifica como provisório (PRB-AP-43)', () => {
  test('provisório mostra selo, o porquê, o que fazer, e trava a aprovação com o motivo visível', async ({ page }) => {
    await abrirApuracaoSimulada(page, { existente: apuracaoProvisoria() });

    await expect(page.getByTestId('selo-das-provisorio')).toHaveText('Provisório');

    const aviso = page.getByTestId('aviso-das-provisorio');
    await expect(aviso).toContainText('Este valor é provisório: não aprove nem pague.');
    await expect(aviso).toContainText('pior caso, a tabela do Anexo V');
    await expect(aviso).toContainText('O que fazer');
    await expect(aviso).toContainText('Meses pendentes: 05/2026, 06/2026');
    await expect(aviso).toContainText('clique em Recalcular');
    await expect(page.locator('body')).not.toContainText('2026-05');

    await expect(page.getByRole('button', { name: 'Aprovar DAS' })).toBeDisabled();
    // O motivo está na tela, não só no tooltip do botão desabilitado (que o celular não mostra).
    await expect(page.getByTestId('aviso-aprovacao-bloqueada')).toContainText('Aprovação bloqueada.');
  });

  test('DAS definitivo não tem selo nem aviso de provisório e aprova normalmente', async ({ page }) => {
    await abrirApuracaoSimulada(page, {
      existente: apuracaoDetalhada({
        id: 'apuracao-definitiva',
        anexo_original: 'V',
        anexo_efetivo: 'III',
        fator_r: 0.4,
        folha12: 96000,
        folha_status: 'verificado',
        bloqueio_folha: null,
      }),
    });

    await expect(page.getByRole('heading', { name: 'Resultado do cálculo' })).toBeVisible();
    await expect(page.getByTestId('selo-das-provisorio')).toHaveCount(0);
    await expect(page.getByTestId('aviso-das-provisorio')).toHaveCount(0);
    await expect(page.getByTestId('aviso-aprovacao-bloqueada')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Aprovar DAS' })).toBeEnabled();
  });

  test('DAS definitivo com folha bloqueada pelo agente trava o Aprovar e diz o motivo, sem rótulo de provisório', async ({ page }) => {
    await abrirApuracaoSimulada(page, {
      existente: apuracaoDetalhada({
        id: 'apuracao-falha-envio',
        anexo_original: 'V',
        anexo_efetivo: 'V',
        fator_r: 0.1,
        folha12: 36000,
        folha_status: 'pendente',
        bloqueio_folha: { erro: 'FOLHA_PENDENTE', motivo: MOTIVO_FALHA_ENVIO, mesesPendentes: ['2026-05', '2026-06'] },
      }),
    });

    await expect(page.getByRole('button', { name: 'Aprovar DAS' })).toBeDisabled();
    // O motivo fica no aviso do resultado, perto do valor (TELA-APUR); o rodapé só aponta para ele.
    await expect(page.getByTestId('aviso-pendencia-folha')).toContainText('O agente não conseguiu enviar a planilha');
    await expect(page.getByTestId('aviso-aprovacao-bloqueada')).toContainText('Aprovação bloqueada.');
    await expect(page.getByTestId('selo-das-provisorio')).toHaveCount(0);
    await expect(page.getByTestId('aviso-das-provisorio')).toHaveCount(0);
  });

  test('depois de Recalcular com a folha completa o selo some e o Aprovar libera', async ({ page }) => {
    await abrirApuracaoSimulada(page, {
      existente: apuracaoProvisoria(),
      recalcular: {
        status: 200,
        body: apuracaoProvisoria({
          anexo_efetivo: 'III',
          anexo: 'III',
          fator_r: 0.4,
          folha12: 96000,
          folha_status: 'verificado',
          valor_calculado: 1800,
          bloqueio_folha: null,
          edicao_descartada: false,
        }),
      },
    });
    await expect(page.getByTestId('selo-das-provisorio')).toBeVisible();

    await page.getByRole('button', { name: 'Recalcular' }).click();

    await expect(page.getByTestId('mensagem-sucesso')).toContainText('DAS recalculado');
    await expect(page.getByTestId('selo-das-provisorio')).toHaveCount(0);
    await expect(page.getByTestId('aviso-das-provisorio')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Aprovar DAS' })).toBeEnabled();
  });

  test('em 375 px o aviso e o motivo cabem na tela, sem rolagem horizontal', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await abrirApuracaoSimulada(page, { existente: apuracaoProvisoria() });

    await expect(page.getByTestId('aviso-das-provisorio')).toBeVisible();
    await expect(page.getByTestId('aviso-aprovacao-bloqueada')).toBeVisible();
    const estouro = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(estouro).toBeLessThanOrEqual(0);
  });
});

test.describe('FRONT-APUR-1 — aviso de início de atividade só com a data nula (PRB-AP-44)', () => {
  // Janela de agosto/2026 (ago/2025 a jul/2026); `semReceita` lista os meses sem receita (1 a 12).
  function janelaCom(semReceita: number[]) {
    return Array.from({ length: 12 }, (_, indice) => {
      const mes = ((indice + 7) % 12) + 1;
      const ano = indice + 7 >= 12 ? 2026 : 2025;
      const tem = !semReceita.includes(mes);
      return {
        referencia: `${ano}-${String(mes).padStart(2, '0')}`,
        mes,
        ano,
        receita_nfes: tem ? 25000 : 0,
        receita_historico: 0,
        total: tem ? 25000 : 0,
        periodo_fechado: true,
      };
    });
  }

  const base = { rbt12_metodo: 'janela_12_meses', meses_atividade: null };

  test('data nula e poucos meses de dado: aviso âmbar pedindo a data', async ({ page }) => {
    await abrirApuracaoSimulada(page, {
      existente: apuracaoDetalhada({ ...base, id: 'sem-data', data_inicio_atividade: null, rbt12_mensal: janelaCom([1, 2, 3, 4]) }),
    });

    await expect(page.getByTestId('aviso-sem-data-inicio')).toContainText('não tem data de início de atividade');
    await expect(page.getByTestId('aviso-meses-sem-receita')).toHaveCount(0);
  });

  test('cliente B (início 01/03/2019) com 2 meses sem receita: sem o aviso âmbar, a tela fala dos meses', async ({ page }) => {
    await abrirApuracaoSimulada(
      page,
      { existente: apuracaoDetalhada({ ...base, id: 'cliente-b', data_inicio_atividade: '2019-03-01', rbt12_mensal: janelaCom([2, 5]) }) },
      7,
    );

    await expect(page.getByRole('heading', { name: 'Composição da RBT12' })).toBeVisible();
    await expect(page.getByTestId('aviso-sem-data-inicio')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('não tem data de início de atividade');
    const nota = page.getByTestId('aviso-meses-sem-receita');
    await expect(nota).toContainText('2 meses da janela sem receita');
    await expect(nota).toContainText('Fevereiro/2026, Maio/2026');
    await expect(nota).toContainText('entram como zero na RBT12');
  });

  test('com 1 mês sem receita a frase vai para o singular', async ({ page }) => {
    await abrirApuracaoSimulada(page, {
      existente: apuracaoDetalhada({ ...base, id: 'um-mes', data_inicio_atividade: '2019-03-01', rbt12_mensal: janelaCom([5]) }),
    });

    await expect(page.getByTestId('aviso-meses-sem-receita')).toContainText('1 mês da janela sem receita (Maio/2026)');
  });

  test('data preenchida e 12 meses com receita: nenhum aviso', async ({ page }) => {
    await abrirApuracaoSimulada(page, {
      existente: apuracaoDetalhada({ ...base, id: 'completo', data_inicio_atividade: '2019-03-01', rbt12_mensal: janelaCom([]) }),
    });

    await expect(page.getByRole('heading', { name: 'Composição da RBT12' })).toBeVisible();
    await expect(page.getByTestId('aviso-sem-data-inicio')).toHaveCount(0);
    await expect(page.getByTestId('aviso-meses-sem-receita')).toHaveCount(0);
  });

  test('resposta sem o campo data_inicio_atividade (API antiga) não afirma que falta a data', async ({ page }) => {
    await abrirApuracaoSimulada(page, {
      existente: apuracaoDetalhada({ ...base, id: 'api-antiga', rbt12_mensal: janelaCom([1, 2, 3, 4]) }),
    });

    await expect(page.getByRole('heading', { name: 'Composição da RBT12' })).toBeVisible();
    await expect(page.getByTestId('aviso-sem-data-inicio')).toHaveCount(0);
  });
});

test.describe('Apuração Fiscal — modal, perfis e ordem das notas (FRONT-APUR-2 / #769)', () => {
  type Chamada = { metodo: string; caminho: string };

  async function abrir(
    page: Page,
    { perfil, apuracao, existe = true }: { perfil: string; apuracao: Record<string, unknown>; existe?: boolean },
  ) {
    const chamadas: Chamada[] = [];
    await page.addInitScript((token) => window.localStorage.setItem('token', token), tokenFrontendDeTeste(perfil));
    await page.route('**/apuracoes**', async (route) => {
      const requisicao = route.request();
      const url = new URL(requisicao.url());
      chamadas.push({ metodo: requisicao.method(), caminho: url.pathname });

      if (url.pathname === '/apuracoes' && requisicao.method() === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(
          existe ? [{ id: apuracao.id, regime: 'simples_nacional' }] : [],
        ) });
        return;
      }

      if (url.pathname === `/apuracoes/${apuracao.id}` && requisicao.method() === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(apuracao) });
        return;
      }

      // Qualquer mutação inesperada falha o teste em vez de chegar à API real.
      await route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ erro: 'Acesso negado: perfil sem permissão' }) });
    });

    await page.goto('/dashboard/fiscal/apuracao');
    await page.getByLabel('Mês').selectOption('7');
    await page.getByLabel('Ano').selectOption('2026');
    return chamadas;
  }

  const clienteB = () => apuracaoDetalhada({
    id: 'apuracao-cliente-b',
    cliente_nome: 'Cliente B',
    periodo_mes: 7,
    receita_mes: 25000,
    aliquota_efetiva: 0.050328,
    valor_calculado: 1258.21,
  });

  test('BUG (FRONT-APUR-2): o modal de aprovação mostra a mesma alíquota da tela e a conta do DAS', async ({ page }) => {
    await abrir(page, { perfil: 'admin_cliente', apuracao: clienteB() });
    await page.getByRole('button', { name: 'Calcular DAS' }).click();
    const resultado = page.locator('section', { hasText: 'Resultado do cálculo' }).first();
    await expect(resultado.getByText('Alíquota efetiva', { exact: true }).locator('..')).toContainText('5,0328%');

    await page.getByRole('button', { name: 'Aprovar DAS' }).click();
    const resumo = page.getByTestId('resumo-conferencia');
    await expect(resumo.getByText('Alíquota efetiva', { exact: true }).locator('..')).toContainText('5,0328%');
    await expect(resumo.getByText('Receita do mês', { exact: true }).locator('..')).toContainText('R$ 25.000,00');
    await expect(resumo.getByText('Valor do DAS', { exact: true }).locator('..')).toContainText('R$ 1.258,21');
  });

  test('BUG (FRONT-APUR-2): funcionario só consulta — abre a apuração existente sem nenhuma ação', async ({ page }) => {
    const chamadas = await abrir(page, { perfil: 'funcionario', apuracao: clienteB() });

    await expect(page.getByRole('heading', { name: 'Resultado do cálculo' })).toBeVisible();
    await expect(page.getByTestId('aviso-somente-consulta')).toBeVisible();
    for (const nome of ['Calcular DAS', 'Recalcular', 'Excluir rascunho', 'Aprovar DAS']) {
      await expect(page.getByRole('button', { name: nome })).toHaveCount(0);
    }
    await expect(page.getByRole('heading', { name: 'Editar valor' })).toHaveCount(0);
    expect(chamadas.filter((c) => c.metodo !== 'GET')).toEqual([]);
  });

  test('funcionario sem apuração na competência vê o aviso e nada é criado', async ({ page }) => {
    const chamadas = await abrir(page, { perfil: 'funcionario', apuracao: clienteB(), existe: false });

    await expect(page.getByTestId('consulta-sem-apuracao')).toContainText('Nenhuma apuração calculada para Julho/2026');
    await expect(page.getByRole('button', { name: 'Calcular DAS' })).toHaveCount(0);
    expect(chamadas.filter((c) => c.metodo !== 'GET')).toEqual([]);
  });

  test('admin_cliente continua vendo todas as ações que a API permite', async ({ page }) => {
    await abrir(page, { perfil: 'admin_cliente', apuracao: clienteB() });
    await page.getByRole('button', { name: 'Calcular DAS' }).click();
    await expect(page.getByRole('heading', { name: 'Resultado do cálculo' })).toBeVisible();
    for (const nome of ['Recalcular', 'Excluir rascunho', 'Aprovar DAS']) {
      await expect(page.getByRole('button', { name: nome })).toBeVisible();
    }
    await expect(page.getByRole('heading', { name: 'Editar valor' })).toBeVisible();
    await expect(page.getByTestId('aviso-somente-consulta')).toHaveCount(0);
  });

  test('BUG (FRONT-APUR-2): subtítulo da composição acompanha o modo proporcional', async ({ page }) => {
    await abrir(page, {
      perfil: 'admin_cliente',
      apuracao: apuracaoDetalhada({
        id: 'apuracao-prop',
        rbt12_metodo: 'proporcional_inicio_atividade',
        meses_atividade: 3,
        rbt12_mensal: [
          { referencia: '2026-04', mes: 4, ano: 2026, receita_nfes: 10000, receita_historico: 0, total: 10000 },
          { referencia: '2026-05', mes: 5, ano: 2026, receita_nfes: 10000, receita_historico: 0, total: 10000 },
          { referencia: '2026-06', mes: 6, ano: 2026, receita_nfes: 10000, receita_historico: 0, total: 10000 },
        ],
      }),
    });
    await page.getByRole('button', { name: 'Calcular DAS' }).click();
    const composicao = page.locator('section', { hasText: 'Composição da RBT12' }).first();
    await expect(composicao).toContainText('Receitas dos 3 meses de atividade');
    await expect(composicao).not.toContainText('12 meses anteriores');
  });

  test('375 px: funcionario e o modal de aprovação não estouram a largura', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const semRolagemHorizontal = () => page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );

    await abrir(page, { perfil: 'funcionario', apuracao: clienteB() });
    await expect(page.getByRole('heading', { name: 'Resultado do cálculo' })).toBeVisible();
    await expect(page.getByTestId('aviso-somente-consulta')).toBeVisible();
    expect(await semRolagemHorizontal()).toBe(true);

    // Mesma largura com admin_cliente: modal de aprovação inteiro dentro da tela.
    const adminPage = await page.context().newPage();
    await adminPage.setViewportSize({ width: 375, height: 812 });
    await abrir(adminPage, { perfil: 'admin_cliente', apuracao: clienteB() });
    await adminPage.getByRole('button', { name: 'Calcular DAS' }).click();
    await adminPage.getByRole('button', { name: 'Aprovar DAS' }).click();
    const resumo = adminPage.getByTestId('resumo-conferencia');
    await expect(resumo).toBeVisible();
    const caixa = await resumo.boundingBox();
    expect(caixa!.x).toBeGreaterThanOrEqual(0);
    expect(caixa!.x + caixa!.width).toBeLessThanOrEqual(375);
    expect(await adminPage.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    )).toBe(true);
    await adminPage.screenshot({ path: 'test-results/apur2-375-modal.png' });
  });

  test('BUG (FRONT-APUR-2): notas consideradas saem em ordem cronológica de emissão', async ({ page }) => {
    // Chave de 44 dígitos com o número da nota nas posições 26 a 34 (TELA-APUR mostra "NF-e nº").
    const nota = (id: string, data: string) => ({
      id, chave_nfe: `3526${'0'.repeat(21)}${id.padStart(9, '0')}1${'0'.repeat(9)}`, data_emissao: data, valor_total: 1000, motivo: 'Incluída.',
    });
    await abrir(page, {
      perfil: 'admin_cliente',
      apuracao: apuracaoDetalhada({
        id: 'apuracao-notas',
        notas_fiscais: {
          consideradas: [nota('0001', '2026-01-15'), nota('0002', '2025-09-10'), nota('0003', '2025-12-01')],
          excluidas: [],
        },
      }),
    });
    await page.getByRole('button', { name: 'Calcular DAS' }).click();
    const notas = page.locator('span.font-medium', { hasText: /^NF-e nº/ });
    await expect(notas).toHaveText(['NF-e nº 2', 'NF-e nº 3', 'NF-e nº 1']);
  });
});

// ---------------------------------------------------------------------------
// TELA-APUR (#776) — revisão da tela com os estados novos do backend (DAS-1 a 4)
// e com FRONT-APUR-1 e 2 juntas. API simulada (page.route), como nos blocos
// acima. Cada teste foi provado por mutação (ver PR).
// ---------------------------------------------------------------------------
test.describe('BUG (TELA-APUR) — Apuração lapidada (#776)', () => {
  // Provisório reaberto cuja folha já chegou: o backend barra a aprovação com o
  // motivo "calculado com outra folha", sem mês pendente (respostaPendenciasFolha).
  const MOTIVO_RECALCULAR =
    'Este DAS foi calculado com outra folha; use Recalcular para refazê-lo (mês sem folha conta como zero).';
  const bloqueioSoRecalcular = { erro: 'FOLHA_PENDENTE', motivo: MOTIVO_RECALCULAR, mesesPendentes: [] };

  test('BUG (TELA-APUR): funcionario com a consulta fora do ar vê o erro em português (antes a tela ficava vazia)', async ({ page }) => {
    const errosDaPagina: string[] = [];
    page.on('pageerror', (erro) => errosDaPagina.push(erro.message));
    await page.addInitScript((token) => window.localStorage.setItem('token', token), tokenFrontendDeTeste('funcionario'));
    await page.route('**/apuracoes**', (route) => route.abort('connectionrefused'));

    await page.goto('/dashboard/fiscal/apuracao');

    await expect(page.getByTestId('erro-apuracao')).toContainText('Não foi possível falar com o servidor');
    expect(errosDaPagina).toEqual([]);
  });

  test('BUG (TELA-APUR): provisório reaberto com a folha já no sistema manda recalcular, não esperar a folha', async ({ page }) => {
    await abrirApuracaoSimulada(page, { existente: apuracaoProvisoria({ bloqueio_folha: bloqueioSoRecalcular }) });

    const aviso = page.getByTestId('aviso-das-provisorio');
    await expect(aviso).toContainText('A folha do período já está no sistema.');
    await expect(aviso).toContainText('Clique em Recalcular para calcular o valor definitivo');
    await expect(aviso).not.toContainText('ainda não está confirmada');
    await expect(page.getByTestId('selo-folha')).toContainText('Folha atualizada: recalcule');
    await expect(page.locator('body')).not.toContainText('Aguardando confirmação do agente');
  });

  test('BUG (TELA-APUR): falha de envio do agente sem mês (agente antigo) não vira "só recalcular"', async ({ page }) => {
    await abrirApuracaoSimulada(page, {
      existente: apuracaoProvisoria({
        dados_folha: { falhaUpload: true, mesesEncontrados: [], totalMesesEncontrados: 0 },
        bloqueio_folha: { erro: 'FOLHA_PENDENTE', motivo: 'O agente não conseguiu enviar arquivos de folha.', mesesPendentes: [] },
      }),
    });

    await expect(page.getByTestId('aviso-das-provisorio')).toContainText('ainda não está confirmada');
    await expect(page.getByTestId('selo-folha')).toContainText('Folha pendente');
  });

  test('BUG (TELA-APUR): DAS definitivo com folha pendente explica o motivo junto do valor, não só no rodapé', async ({ page }) => {
    await abrirApuracaoSimulada(page, {
      existente: apuracaoDetalhada({
        id: 'apuracao-definitiva-pendente',
        anexo_original: 'V',
        anexo_efetivo: 'V',
        fator_r: 0.1,
        folha12: 24000,
        folha_status: 'pendente',
        bloqueio_folha: { erro: 'FOLHA_PENDENTE', motivo: MOTIVO_FOLHA_EM_PROCESSAMENTO, mesesPendentes: ['2026-05', '2026-06'] },
      }),
    });

    const resultado = page.locator('section', { hasText: 'Resultado do cálculo' }).first();
    await expect(resultado.getByTestId('aviso-pendencia-folha')).toContainText('Meses pendentes: 05/2026, 06/2026');
    await expect(page.getByTestId('aviso-aprovacao-bloqueada')).toContainText('Veja o que fazer no aviso do resultado.');
    await expect(page.getByTestId('aviso-aprovacao-bloqueada')).not.toContainText('Meses pendentes');
  });

  test('BUG (TELA-APUR): DAS definitivo calculado com outra folha pede Recalcular', async ({ page }) => {
    await abrirApuracaoSimulada(page, {
      existente: apuracaoDetalhada({
        id: 'apuracao-folha-mudou', anexo_original: 'V', anexo_efetivo: 'V', fator_r: 0.1, folha12: 24000,
        folha_status: 'pendente', bloqueio_folha: bloqueioSoRecalcular,
      }),
    });

    await expect(page.getByTestId('aviso-pendencia-folha')).toContainText('A folha de pagamento mudou depois deste cálculo.');
    await expect(page.getByRole('button', { name: 'Aprovar DAS' })).toBeDisabled();
  });

  test('BUG (TELA-APUR): Recalcular recusado por folha pendente atualiza o aviso e não repete o motivo em vermelho', async ({ page }) => {
    await abrirApuracaoSimulada(page, {
      existente: apuracaoProvisoria({ bloqueio_folha: bloqueioSoRecalcular }),
      recalcular: { status: 409, body: { erro: 'FOLHA_PENDENTE', motivo: MOTIVO_FALHA_ENVIO, mesesPendentes: ['2026-05', '2026-06'] } },
    });

    await page.getByRole('button', { name: 'Recalcular' }).click();

    const erro = page.getByTestId('erro-recalcular');
    await expect(erro).toHaveText('O DAS não foi recalculado: a folha de pagamento continua pendente. Veja o que falta no aviso abaixo.');
    await expect(erro).toHaveClass(/bg-amber-50/);
    await expect(page.getByTestId('aviso-das-provisorio')).toContainText('O agente não conseguiu enviar a planilha');
    await expect(page.getByText('O agente não conseguiu enviar a planilha', { exact: false })).toHaveCount(1);
    await expect(page.getByTestId('selo-folha')).toContainText('Folha pendente');
  });

  test('BUG (TELA-APUR): o erro do Recalcular não passa para a próxima competência', async ({ page }) => {
    await abrirApuracaoSimulada(page, {
      existente: apuracaoProvisoria({ bloqueio_folha: bloqueioSoRecalcular }),
      recalcular: { status: 500, body: { erro: 'Erro ao recalcular apuração' } },
    });
    await page.getByRole('button', { name: 'Recalcular' }).click();
    await expect(page.getByTestId('erro-recalcular')).toBeVisible();

    await page.getByLabel('Mês').selectOption('7');
    await page.getByRole('button', { name: 'Calcular DAS' }).click();

    await expect(page.getByRole('heading', { name: 'Resultado do cálculo' })).toBeVisible();
    await expect(page.getByTestId('erro-recalcular')).toHaveCount(0);
  });

  test('BUG (TELA-APUR): DAS aprovado sem confirmação do agente não tem selo de alerta e mostra a FS12', async ({ page }) => {
    await abrirApuracaoSimulada(page, {
      existente: apuracaoDetalhada({
        id: 'apuracao-aprovada-sem-dados', status: 'aprovado', anexo_original: 'V', anexo_efetivo: 'III',
        fator_r: 0.29, folha12: 71328, folha_status: 'sem_dados', bloqueio_folha: null,
        aprovado_por: 'admin@teste.com', aprovado_em: '2026-10-12T18:00:00.000Z',
      }),
    });

    const selo = page.getByTestId('selo-folha');
    await expect(selo).toContainText('Sem confirmação do agente');
    await expect(selo.locator('.bg-rose-100')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('Dados de folha incompletos');
    await expect(page.getByTestId('folha12')).toHaveText('Folha dos 12 meses (FS12): R$ 71.328,00');
  });

  test('BUG (TELA-APUR): folha confirmada não promete "12 meses"', async ({ page }) => {
    await abrirApuracaoSimulada(page, {
      existente: apuracaoDetalhada({
        id: 'apuracao-folha-em-dia', anexo_original: 'V', anexo_efetivo: 'III', fator_r: 0.4, folha12: 96000,
        folha_status: 'verificado', bloqueio_folha: null,
      }),
    });

    await expect(page.getByTestId('selo-folha')).toContainText('Folha em dia');
    await expect(page.locator('body')).not.toContainText('Verificado (12 meses)');
  });

  test('BUG (TELA-APUR): notas com data dd/mm/aaaa, pelo número da NF-e e nunca pelo id interno', async ({ page }) => {
    const chaveNumero123 = `3526${'0'.repeat(21)}000000123${'1'.repeat(10)}`;
    await abrirApuracaoSimulada(page, {
      existente: apuracaoDetalhada({
        id: 'apuracao-notas-tela',
        notas_fiscais: {
          consideradas: [
            { id: 'nfe-1', chave_nfe: chaveNumero123, data_emissao: '2026-08-10', valor_total: 20000, motivo: 'Incluída.' },
            { id: '6f413e6a-bd61-4a0c-9daa-a1d2542b3c3b', chave_nfe: null, data_emissao: '2026-08-11', valor_total: 100, motivo: 'Incluída.' },
          ],
          excluidas: [{
            id: 'nfe-3', chave_nfe: chaveNumero123, data_emissao: '2026-08-06', valor_total: 5000,
            motivo: 'NF-e cancelada em 07/08/2026 — não compõe a receita bruta.',
          }],
        },
      }),
    });

    const notas = page.locator('section', { hasText: 'Notas fiscais auditadas' });
    await expect(notas).toContainText('NF-e nº 123');
    await expect(notas).toContainText('10/08/2026 · Incluída.');
    await expect(notas).toContainText('06/08/2026 · NF-e cancelada em 07/08/2026');
    await expect(notas).toContainText('NF-e sem chave de acesso');
    await expect(notas).not.toContainText('6f413e6a');
    await expect(notas).not.toContainText('2026-08-10');
    await expect(page.locator('body')).not.toContainText('NF-es');
  });

  test('BUG (TELA-APUR): histórico de recálculo não repete "Recálculo"', async ({ page }) => {
    await abrirApuracaoSimulada(page, {
      existente: apuracaoDetalhada({
        id: 'apuracao-historico',
        historico_edicoes: [{
          tipo: 'recalculo', valor_anterior: 1600, valor_novo: 1618.85, motivo: 'Recálculo descartou edição manual anterior',
          editado_em: '2026-10-12T16:06:00.000Z', editado_por: 'admin@teste.com',
        }],
      }),
    });

    const historico = page.locator('section', { hasText: 'Histórico de edições' });
    await expect(historico).toContainText('Recálculo descartou edição manual anterior');
    await expect(historico).not.toContainText('Recálculo —');
  });

  test('BUG (TELA-APUR): DAS aprovado não mostra o botão Aprovar desabilitado', async ({ page }) => {
    await abrirApuracaoSimulada(page, {
      existente: apuracaoDetalhada({
        id: 'apuracao-aprovada', status: 'aprovado', aprovado_por: 'admin@teste.com', aprovado_em: '2026-10-12T18:00:00.000Z',
      }),
    });

    await expect(page.getByText('Aprovado por admin@teste.com')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Aprovar DAS' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Excluir rascunho' })).toHaveCount(0);
  });

  test('BUG (TELA-APUR): falha ao listar clientes tem "Tentar de novo" e não pede para selecionar um cliente', async ({ page }) => {
    let tentativas = 0;
    await page.addInitScript((token) => window.localStorage.setItem('token', token), tokenFrontendDeTeste('admin_efficience'));
    await page.route('**/clientes', (route) => {
      tentativas += 1;
      return tentativas === 1
        ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ erro: 'Erro ao listar clientes' }) })
        : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ id: 'cliente-b', nome: 'Cliente B' }]) });
    });

    await page.goto('/dashboard/fiscal/apuracao');

    const erro = page.getByTestId('erro-clientes');
    await expect(erro).toHaveText(/Não foi possível carregar a lista de clientes\./);
    await expect(erro).not.toContainText('Erro ao listar clientes');
    await expect(page.getByText('Selecione um cliente para calcular o DAS.')).toHaveCount(0);

    await erro.getByRole('button', { name: 'Tentar de novo' }).click();

    await expect(erro).toHaveCount(0);
    await expect(page.locator('main select').first()).toBeEnabled();
    await expect(page.locator('main select').first().locator('option', { hasText: 'Cliente B' })).toHaveCount(1);
  });

  test('BUG (TELA-APUR): enquanto calcula, o corpo da tela diz o que está acontecendo', async ({ page }) => {
    let liberar: () => void = () => {};
    const segurar = new Promise<void>((resolve) => { liberar = resolve; });
    await page.addInitScript((token) => window.localStorage.setItem('token', token), tokenFrontendDeTeste());
    await page.route('**/apuracoes**', async (route) => {
      await segurar;
      return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    });

    await page.goto('/dashboard/fiscal/apuracao');
    await page.getByLabel('Mês').selectOption('8');
    await page.getByLabel('Ano').selectOption('2026');
    await page.getByRole('button', { name: 'Calcular DAS' }).click();

    await expect(page.getByTestId('carregando-apuracao')).toHaveText('Calculando o DAS de Agosto/2026...');
    liberar();
  });

  test('BUG (TELA-APUR): em 375 px os números do resultado ficam em duas colunas', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await abrirApuracaoSimulada(page, { existente: apuracaoDetalhada({ id: 'apuracao-375' }) });

    const resultado = page.locator('section', { hasText: 'Resultado do cálculo' }).first();
    const regime = await resultado.getByText('Regime', { exact: true }).boundingBox();
    const anexo = await resultado.getByText('Anexo efetivo', { exact: true }).boundingBox();
    expect(regime && anexo && Math.abs(regime.y - anexo.y)).toBeLessThan(2);
    const estouro = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(estouro).toBeLessThanOrEqual(0);
  });
});
