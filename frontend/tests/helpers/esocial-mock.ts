import { Page } from '@playwright/test';

// Backend mockado via page.route — mesmo padrão de apuracao.spec.ts. A tabela
// `eventos_esocial` / migration 82 pode não estar aplicada no Supabase de dev,
// então o fluxo do wizard (#ES-10) é exercido contra respostas controladas.

export function tokenFrontendDeTeste(dados: Record<string, unknown> = {}) {
  const payload = Buffer.from(
    JSON.stringify({
      sub: 'usuario-playwright',
      id: 'usuario-playwright',
      email: 'contador@teste.local',
      perfil: 'admin_cliente',
      cliente_id: 'cliente-teste',
      exp: Math.floor(Date.now() / 1000) + 3600,
      ...dados,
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

type Opcoes = {
  funcionarios?: any[];
  // Eventos que já existiam antes do teste.
  eventos?: any[];
  // Resposta do POST /transmitir. Pode alterar o evento, como o backend faz.
  transmitir?: (evento: any) => { status: number; body: any } | 'sem-resposta';
  // Resposta de erro para o POST que cria o rascunho.
  erroAoCriar?: { status: number; body: any };
};

// Estado do "banco" mockado, compartilhado entre as rotas.
export function criarBackendMock(opcoes: Opcoes = {}) {
  const eventos: any[] = [...(opcoes.eventos ?? [])];
  const transmissoes: { corpo: string }[] = [];

  return {
    eventos,
    transmissoes,
    async instalar(page: Page) {
      await page.route('**/funcionarios**', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(opcoes.funcionarios ?? []) }),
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
          if (opcoes.erroAoCriar) {
            const { status, body } = opcoes.erroAoCriar;
            await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
            return;
          }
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

        // POST /eventos-esocial/:id/transmitir
        if (metodo === 'POST' && sub === 'transmitir') {
          transmissoes.push({ corpo: req.postDataBuffer()?.toString('latin1') ?? '' });
          const resposta = opcoes.transmitir!(evento);
          if (resposta === 'sem-resposta') {
            await route.abort('connectionreset');
            return;
          }
          await route.fulfill({
            status: resposta.status,
            contentType: 'application/json',
            body: JSON.stringify(resposta.body),
          });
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
