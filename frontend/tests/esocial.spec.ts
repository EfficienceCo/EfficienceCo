import { test, expect, Page } from '@playwright/test';

// Backend mockado via page.route — mesmo padrão de apuracao.spec.ts. A tabela
// `eventos_esocial` / migration 82 pode não estar aplicada no Supabase de dev,
// então o fluxo do wizard (#ES-10) é exercido contra respostas controladas.

function tokenFrontendDeTeste() {
  const payload = Buffer.from(
    JSON.stringify({
      sub: 'usuario-playwright',
      id: 'usuario-playwright',
      email: 'contador@teste.local',
      perfil: 'admin_cliente',
      cliente_id: 'cliente-teste',
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  ).toString('base64url');

  return `e30.${payload}.assinatura`;
}

const XML_FALSO = `<?xml version="1.0" encoding="UTF-8"?>
<eSocial xmlns="http://www.esocial.gov.br/schema/evt/evtAdmissao/v_S_01_03_00">
  <evtAdmissao Id="ID1123456780001992026020100000000001">
    <ideEvento><indRetif>1</indRetif><tpAmb>2</tpAmb></ideEvento>
    <trabalhador><cpfTrab>52998224725</cpfTrab><nmTrab>MARIA DE TESTE</nmTrab></trabalhador>
  </evtAdmissao>
</eSocial>`;

// Estado do "banco" mockado, compartilhado entre as rotas.
function criarBackendMock() {
  const eventos: any[] = [];

  return {
    eventos,
    async instalar(page: Page) {
      // ES-5 ainda não existe — devolve lista vazia em vez de deixar vazar pro backend.
      await page.route('**/funcionarios**', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
      );
      await page.route('**/eventos-esocial**', async (route) => {
        const req = route.request();
        const url = new URL(req.url());
        const metodo = req.method();
        const partes = url.pathname.split('/').filter(Boolean); // ['eventos-esocial', ':id', 'xml'?]
        const id = partes[1];
        const sub = partes[2];

        // POST /eventos-esocial — cria o rascunho + XML
        if (metodo === 'POST' && partes.length === 1) {
          const corpo = req.postDataJSON();
          const evento = {
            id: `evt-${eventos.length + 1}`,
            cliente_id: 'cliente-teste',
            funcionario_id: corpo.funcionarioId ?? null,
            tipo_evento: corpo.tipoEvento,
            status: 'rascunho',
            xml_gerado: XML_FALSO,
            dados_formulario: corpo.dadosFormulario,
            aprovado_por: null,
            aprovado_em: null,
            criado_em: new Date().toISOString(),
          };
          eventos.push(evento);
          await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(evento) });
          return;
        }

        // GET /eventos-esocial — histórico
        if (metodo === 'GET' && partes.length === 1) {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ data: [...eventos].reverse(), total: eventos.length, limit: 20, offset: 0 }),
          });
          return;
        }

        const evento = eventos.find((e) => e.id === id);

        // GET /eventos-esocial/:id/xml — download (só se aprovado)
        if (metodo === 'GET' && sub === 'xml') {
          if (!evento || evento.status === 'rascunho') {
            await route.fulfill({
              status: 409,
              contentType: 'application/json',
              body: JSON.stringify({ erro: 'Evento em rascunho', codigo: 'EVENTO_NAO_APROVADO' }),
            });
            return;
          }
          await route.fulfill({
            status: 200,
            headers: {
              'content-type': 'application/xml; charset=utf-8',
              'content-disposition': `attachment; filename="${evento.tipo_evento}-${evento.id}.xml"`,
            },
            body: evento.xml_gerado,
          });
          return;
        }

        // PATCH /eventos-esocial/:id/aprovar
        if (metodo === 'PATCH' && sub === 'aprovar') {
          if (evento) {
            evento.status = 'aprovado';
            evento.aprovado_por = 'contador@teste.local';
            evento.aprovado_em = new Date().toISOString();
          }
          await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(evento) });
          return;
        }

        // GET /eventos-esocial/:id — detalhe
        if (metodo === 'GET' && partes.length === 2) {
          await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(evento ?? {}) });
          return;
        }

        await route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
      });
    },
  };
}

const grupo = (page: Page, nome: string) => page.getByRole('group', { name: nome });

async function preencherFormularioS2200(page: Page) {
  const g = (nome: string) => grupo(page, nome);

  // Os <label> obrigatórios têm o texto "Campo *" (o "*" é aria-hidden mas
  // continua no textContent), então casamos por substring/regex, com o escopo
  // do fieldset (role=group) evitando ambiguidade.
  const trab = g('Trabalhador');
  await trab.getByLabel('CPF').fill('52998224725');
  await trab.getByLabel('Nome completo').fill('MARIA DE TESTE');
  await trab.getByLabel('Sexo').selectOption('F');
  await trab.getByLabel('Raça/cor').selectOption('1');
  await trab.getByLabel('Grau de instrução').selectOption('07');
  await trab.getByLabel('Data de nascimento').fill('15/03/1992');
  await expect(trab.getByLabel(/Naturalidade/)).toHaveCount(0);

  const end = g('Endereço');
  await end.getByLabel(/^Logradouro/).fill('Avenida Paulista');
  await end.getByLabel(/^Número/).fill('1000');
  await end.getByLabel('CEP').fill('01310100');
  await end.getByLabel(/^Código do munic/).fill('3550308');
  await end.getByLabel(/^UF/).selectOption('SP');

  const vinc = g('Vínculo');
  await vinc.getByLabel('Empregador — número de inscrição').fill('12345678000199');
  await vinc.getByLabel('Matrícula').fill('MAT-001');
  await vinc.getByLabel('Categoria do trabalhador').selectOption('101');
  await vinc.getByLabel('Data de admissão').fill('02/02/2026');

  const clt = g('Regime CLT (infoCeletista)');
  await clt.getByLabel('Indicativo de admissão').selectOption('1');
  await clt.getByLabel('CNPJ do sindicato da categoria').fill('12345678000195');
  await clt.getByLabel('Regime de jornada').selectOption('1');
  await clt.getByLabel('Natureza da atividade').selectOption('1');

  const cargo = g('Cargo');
  await cargo.getByLabel('Nome do cargo').fill('Analista');
  await cargo.getByLabel('CBO do cargo').fill('252105');

  await g('Remuneração').getByLabel(/^Salário fixo/).fill('3500,00');

  await g('Local de trabalho').getByLabel(/^Número de inscrição/).fill('12345678000199');

  const hor = g('Horário contratual');
  await hor.getByLabel('Quantidade de horas semanais').fill('44');
  await hor.getByLabel('Tipo de jornada').selectOption('3');
  await hor.getByLabel('Descrição da jornada').fill('Segunda a sexta, 08h às 17h');
}

async function preencherFormularioS2200Estatutario(page: Page) {
  const g = (nome: string) => grupo(page, nome);

  const trab = g('Trabalhador');
  await trab.getByLabel('CPF').fill('52998224725');
  await trab.getByLabel('Nome completo').fill('JOÃO SERVIDOR DE TESTE');
  await trab.getByLabel('Sexo').selectOption('M');
  await trab.getByLabel('Raça/cor').selectOption('1');
  await trab.getByLabel('Grau de instrução').selectOption('07');
  await trab.getByLabel('Data de nascimento').fill('15/03/1985');

  const end = g('Endereço');
  await end.getByLabel(/^Logradouro/).fill('Avenida Paulista');
  await end.getByLabel(/^Número/).fill('1000');
  await end.getByLabel('CEP').fill('01310100');
  await end.getByLabel(/^Código do munic/).fill('3550308');
  await end.getByLabel(/^UF/).selectOption('SP');

  const vinc = g('Vínculo');
  await vinc.getByLabel('Empregador — número de inscrição').fill('12345678000199');
  await vinc.getByLabel('Matrícula').fill('MAT-EST-001');
  // 301 — Servidor público titular de cargo efetivo (categoria estatutária)
  await vinc.getByLabel('Categoria do trabalhador').selectOption('301');
  await vinc.getByLabel('Data de admissão').fill('02/02/2026');

  const est = g('Regime estatutário (infoEstatutario)');
  await est.getByLabel('Tipo de provimento').selectOption('4');
  await est.getByLabel('Data de exercício').fill('02/02/2026');
  // tpRegPrev permanece '1' (RGPS, valor padrão do form) — os campos de RPPS
  // (indTetoRGPS e demais) são exclusivos de tpRegPrev=2 e nem aparecem aqui;
  // o backend (montarInfoEstatutario) rejeita esses campos fora do RPPS.

  const cargo = g('Cargo');
  await cargo.getByLabel('Nome do cargo').fill('Analista Judiciário');
  await cargo.getByLabel('CBO do cargo').fill('252105');

  await g('Local de trabalho').getByLabel(/^Número de inscrição/).fill('12345678000199');

  const hor = g('Horário contratual');
  await hor.getByLabel('Quantidade de horas semanais').fill('40');
  await hor.getByLabel('Tipo de jornada').selectOption('2');
  await hor.getByLabel('Descrição da jornada').fill('Segunda a sexta, 08h às 17h');
}

test.describe('eSocial — wizard /dashboard/dp/esocial (issue #379)', () => {
  test.beforeEach(async ({ page }) => {
    const token = tokenFrontendDeTeste();
    await page.addInitScript((valor) => window.localStorage.setItem('token', valor), token);
    const backend = criarBackendMock();
    await backend.instalar(page);
    (page as any)._backend = backend;
    await page.goto('/dashboard/dp/esocial');
  });

  test('passo 1: lista os 12 eventos por grupo; só o S-2200 permite avançar', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'eSocial' })).toBeVisible();
    await expect(page.getByText('Grupo 2 — Eventos não periódicos')).toBeVisible();
    await expect(page.getByText('Grupo 3 — Saúde e Segurança do Trabalho (SST)')).toBeVisible();
    await expect(page.getByText('Grupo 4 — Eventos periódicos')).toBeVisible();

    // Todos os 12 são selecionáveis; escolher um sem gerador bloqueia "Avançar".
    await page.getByRole('button', { name: /^S-2230/ }).click();
    await expect(page.getByText(/O gerador de XML de S-2230 ainda não está disponível/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Avançar para o formulário' })).toBeDisabled();

    await page.getByRole('button', { name: /^S-2200/ }).click();
    await expect(page.getByRole('button', { name: 'Avançar para o formulário' })).toBeEnabled();
  });

  test('fluxo completo: selecionar evento → preencher → revisar XML → aprovar → baixar', async ({ page }) => {
    await page.getByRole('button', { name: 'Avançar para o formulário' }).click();

    await expect(page.getByText('Formulário — S-2200 (Admissão)')).toBeVisible();

    // Revisar com o formulário vazio: lista as pendências e não sai do passo 2.
    await page.getByRole('button', { name: 'Revisar' }).click();
    await expect(page.getByText(/pendência\(s\) antes de revisar/)).toBeVisible();
    await expect(page.getByText('Revisão do evento')).toHaveCount(0);

    await preencherFormularioS2200(page);

    await page.getByRole('button', { name: 'Revisar' }).click();

    // Passo 3 — revisão
    await expect(page.getByText('Revisão do evento')).toBeVisible();
    await expect(page.getByText('Responsabilidade pelo conteúdo')).toBeVisible();
    await expect(page.getByText('<evtAdmissao', { exact: false })).toBeVisible();

    // não dá pra pular a revisão: sem aprovar, não existe botão de download
    await expect(page.getByRole('button', { name: 'Baixar XML' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Aprovar' }).click();

    await expect(page.getByText('Aprovado', { exact: true })).toBeVisible();
    const baixar = page.getByRole('button', { name: 'Baixar XML' });
    await expect(baixar).toBeVisible();

    const downloadPromise = page.waitForEvent('download');
    await baixar.click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^S-2200-.*\.xml$/);
  });

  test('histórico é atualizado após aprovar um evento', async ({ page }) => {
    await page.getByRole('button', { name: 'Avançar para o formulário' }).click();
    await preencherFormularioS2200(page);
    await page.getByRole('button', { name: 'Revisar' }).click();
    await page.getByRole('button', { name: 'Aprovar' }).click();
    await expect(page.getByText('Aprovado', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Novo evento' }).click();

    const historico = page.getByRole('table');
    await expect(historico.getByText('S-2200').first()).toBeVisible();
    await expect(historico.getByText('Aprovado', { exact: true })).toBeVisible();
  });

  test('a revisão não pode ser pulada mesmo para quem só quer o XML', async ({ page }) => {
    await page.getByRole('button', { name: 'Avançar para o formulário' }).click();
    await preencherFormularioS2200(page);
    await page.getByRole('button', { name: 'Revisar' }).click();

    // Só há o botão Aprovar; o aviso de responsabilidade está visível e destacado.
    await expect(page.getByRole('button', { name: 'Aprovar' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Baixar XML' })).toHaveCount(0);
    await expect(page.getByText('A revisão e a aprovação humana são obrigatórias', { exact: false })).toBeVisible();
  });

  test('validação em tempo real barra salário ambíguo e data de nascimento inválida', async ({ page }) => {
    await page.getByRole('button', { name: 'Avançar para o formulário' }).click();
    await preencherFormularioS2200(page);

    // "2.500" é ambíguo (2500 ou 2,5?) — o gerador rejeitaria; o wizard barra antes.
    await grupo(page, 'Remuneração').getByLabel(/^Salário fixo/).fill('2.500');
    await grupo(page, 'Trabalhador').getByLabel('Data de nascimento').fill('31/02/1990');

    await page.getByRole('button', { name: 'Revisar' }).click();
    const pendencias = page.getByText(/pendência\(s\) antes de revisar/).locator('..');
    await expect(pendencias).toContainText('salário fixo');
    await expect(pendencias).toContainText('Data de nascimento');
    await expect(page.getByText('Revisão do evento')).toHaveCount(0);
  });

  test('voltar tipo de contrato pra indeterminado esconde e limpa os campos de prazo determinado (BUG-ESOCIAL-03)', async ({ page }) => {
    await page.getByRole('button', { name: 'Avançar para o formulário' }).click();
    await preencherFormularioS2200(page);

    const duracao = grupo(page, 'Duração do contrato');
    await duracao.getByLabel('Tipo de contrato').selectOption('2');
    await duracao.getByLabel('Data de término').fill('02/02/2027');
    await duracao.getByLabel('Cláusula assecuratória').selectOption('S');
    await duracao.getByLabel(/Objeto determinante/).fill('Substituição de empregada afastada');

    // volta pra prazo indeterminado
    await duracao.getByLabel('Tipo de contrato').selectOption('1');

    // os campos de prazo determinado somem da tela
    await expect(duracao.getByLabel('Data de término')).toHaveCount(0);
    await expect(duracao.getByLabel('Cláusula assecuratória')).toHaveCount(0);
    await expect(duracao.getByLabel(/Objeto determinante/)).toHaveCount(0);

    await page.getByRole('button', { name: 'Revisar' }).click();
    await expect(page.getByText('Revisão do evento')).toBeVisible();

    // ... e não sujam o payload enviado pro backend
    const evento = (page as any)._backend.eventos[0];
    expect(evento.dados_formulario.dadosAdmissao.duracao).toEqual({ tpContr: '1' });
  });

  test('categoria estatutária (301) esconde remuneração/duração e admite sem esses campos (BUG-ESOCIAL-07)', async ({ page }) => {
    await page.getByRole('button', { name: 'Avançar para o formulário' }).click();

    await preencherFormularioS2200Estatutario(page);

    // remuneracao/duracao só existem para o regime celetista — o backend
    // (montarInfoContrato) rejeita esses grupos quando tpRegTrab=2 (estatutário),
    // então o wizard nem deve exibir os campos pra categoria estatutária.
    await expect(page.getByRole('group', { name: 'Remuneração' })).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Duração do contrato' })).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Regime CLT (infoCeletista)' })).toHaveCount(0);

    // tpRegPrev permanece '1' (RGPS) — os campos exclusivos do RPPS (o backend
    // rejeita esses campos fora de tpRegPrev=2) nem devem aparecer na tela.
    const est = grupo(page, 'Regime estatutário (infoEstatutario)');
    await expect(est.getByLabel(/Indicador de teto do RGPS/)).toHaveCount(0);
    await expect(est.getByLabel('Tipo de plano de RP')).toHaveCount(0);
    await expect(est.getByLabel('Indicador de abono permanência')).toHaveCount(0);

    await page.getByRole('button', { name: 'Revisar' }).click();

    // Sem remuneração/duração preenchidas, o formulário estatutário ainda assim
    // fica válido e chega até a revisão — sem pendências bloqueando o botão.
    await expect(page.getByText(/pendência\(s\) antes de revisar/)).toHaveCount(0);
    await expect(page.getByText('Revisão do evento')).toBeVisible();

    // ...e o payload enviado ao backend não carrega remuneracao/duracao nem
    // os campos de RPPS (que o gerador rejeitaria para tpRegPrev=1).
    const evento = (page as any)._backend.eventos[0];
    expect(evento.dados_formulario.dadosAdmissao.tpRegTrab).toBe('2');
    expect(evento.dados_formulario.dadosAdmissao.remuneracao).toBeUndefined();
    expect(evento.dados_formulario.dadosAdmissao.duracao).toBeUndefined();
    expect(evento.dados_formulario.dadosAdmissao.estatutario.indTetoRGPS).toBeUndefined();
    expect(evento.dados_formulario.dadosAdmissao.estatutario.tpPlanRP).toBeUndefined();
    expect(evento.dados_formulario.dadosAdmissao.estatutario.indAbonoPerm).toBeUndefined();
  });

  test('categoria estatutária com RPPS (tpRegPrev=2) exige e envia o indicador de teto do RGPS (BUG-ESOCIAL-07)', async ({ page }) => {
    await page.getByRole('button', { name: 'Avançar para o formulário' }).click();

    await preencherFormularioS2200Estatutario(page);
    await grupo(page, 'Vínculo').getByLabel('Regime previdenciário').selectOption('2');

    const est = grupo(page, 'Regime estatutário (infoEstatutario)');

    // Sem o indicador de teto do RGPS preenchido, o RPPS barra o avanço —
    // espelhando a exigência do backend (montarInfoEstatutario) para tpRegPrev=2.
    await page.getByRole('button', { name: 'Revisar' }).click();
    await expect(page.getByText(/pendência\(s\) antes de revisar/).locator('..')).toContainText('teto do RGPS');

    await est.getByLabel(/Indicador de teto do RGPS/).selectOption('S');
    await page.getByRole('button', { name: 'Revisar' }).click();
    await expect(page.getByText('Revisão do evento')).toBeVisible();

    const evento = (page as any)._backend.eventos[0];
    expect(evento.dados_formulario.dadosAdmissao.tpRegPrev).toBe('2');
    expect(evento.dados_formulario.dadosAdmissao.estatutario.indTetoRGPS).toBe('S');
  });

  test('categoria 111 (contrato intermitente) não exige horas semanais nem trabalho noturno', async ({ page }) => {
    await page.getByRole('button', { name: 'Avançar para o formulário' }).click();
    await preencherFormularioS2200(page);

    await grupo(page, 'Vínculo').getByLabel('Categoria do trabalhador').selectOption('111');

    const hor = grupo(page, 'Horário contratual');
    await hor.getByLabel('Quantidade de horas semanais').fill('');
    await hor.getByLabel('Trabalho noturno').selectOption('');

    // Espelha montarHorContratual em esocial-xml.util.js: para codCateg=111
    // esses dois campos não são obrigatórios, então o asterisco some do rótulo.
    await expect(hor.getByText('Quantidade de horas semanais *', { exact: true })).toHaveCount(0);
    await expect(hor.getByText('Trabalho noturno *', { exact: true })).toHaveCount(0);

    await page.getByRole('button', { name: 'Revisar' }).click();
    await expect(page.getByText('Revisão do evento')).toBeVisible();
    await expect(page.getByText(/pendência\(s\) antes de revisar/)).toHaveCount(0);
  });

  test('reabre um evento aprovado a partir do histórico com XML e download', async ({ page }) => {
    await page.getByRole('button', { name: 'Avançar para o formulário' }).click();
    await preencherFormularioS2200(page);
    await page.getByRole('button', { name: 'Revisar' }).click();
    await page.getByRole('button', { name: 'Aprovar' }).click();
    await expect(page.getByText('Aprovado', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Novo evento' }).click();

    // Volta ao passo 1 e reabre a linha do histórico (GET /eventos-esocial/:id).
    await page.getByRole('table').getByRole('button', { name: 'Abrir' }).first().click();

    await expect(page.getByText('Revisão do evento')).toBeVisible();
    await expect(page.getByText('Responsabilidade pelo conteúdo')).toBeVisible();
    await expect(page.getByText('<evtAdmissao', { exact: false })).toBeVisible();
    // Já aprovado: mostra download, não o botão Aprovar.
    await expect(page.getByRole('button', { name: 'Baixar XML' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Aprovar' })).toHaveCount(0);
  });
});
