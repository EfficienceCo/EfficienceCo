/**
 * LIMPEZA-1 (#823): comportamento que divergia entre cópias da mesma regra.
 * Sem banco: middlewares por HTTP num Express mínimo e controllers com consulta simulada.
 */
import { after, afterEach, before, beforeEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import supabase from "../src/config/database.js";
import { listarProcessos } from "../src/controllers/processos.controller.js";
import { listarNotificacoes } from "../src/controllers/notificacoes.controller.js";
import { listarEventos } from "../src/controllers/eventos.controller.js";
import { proximasObrigacoes } from "../src/controllers/obrigacoes.controller.js";
import {
  aplicarIsolamentoCliente,
  PERFIS,
  pertenceAoCliente,
} from "../src/middlewares/permissao.middleware.js";
import { receberArquivo } from "../src/middlewares/upload.middleware.js";
import { lerPaginacao } from "../src/utils/paginacao.util.js";
import { responderOk, subirMiniApp } from "./helpers/mini-app.js";

const CLIENTE = "11111111-1111-4111-8111-111111111111";
const OUTRO = "22222222-2222-4222-8222-222222222222";
const adminInterno = { perfil: PERFIS.ADMIN_EFFICIENCE };
const contador = { perfil: PERFIS.ADMIN_CLIENTE, cliente_id: CLIENTE };

describe("consultas do admin interno e datas", () => {
  let filtros;
  beforeEach(() => {
    filtros = [];
    mock.method(supabase, "from", (tabela) => {
      const consulta = new Proxy({}, {
        get: (_alvo, metodo) => (metodo === "then"
          ? (resolver) => resolver({ data: [], count: 0, error: null })
          : (...args) => { filtros.push([tabela, metodo, ...args]); return consulta; }),
      });
      return consulta;
    });
  });
  afterEach(() => mock.restoreAll());

  const chamar = async (handler, query, usuario = adminInterno) => {
    const res = {
      status(codigo) { this.statusCode = codigo; return this; },
      json(corpo) { this.body = corpo; return this; },
    };
    await handler({ usuario, query, body: {}, headers: {} }, res);
    return res;
  };

  for (const [nome, handler] of Object.entries({ listarProcessos, listarNotificacoes, listarEventos })) {
    it(`${nome}: clienteId e cliente_id escolhem o mesmo cliente`, async () => {
      for (const campo of ["clienteId", "cliente_id"]) {
        filtros = [];
        assert.equal((await chamar(handler, { [campo]: OUTRO })).statusCode, 200);
        assert.ok(filtros.some(([, m, c, v]) => m === "eq" && c === "cliente_id" && v === OUTRO), campo);
      }
    });

    it(`${nome}: quem não é admin interno continua preso ao próprio cliente`, async () => {
      await chamar(handler, { clienteId: OUTRO, cliente_id: OUTRO }, contador);
      const donos = filtros.filter(([, m, c]) => m === "eq" && c === "cliente_id").map(([, , , v]) => v);
      assert.deepEqual(donos, [CLIENTE]);
    });
  }

  it("listarEventos: limit inválido é 400, sem consultar o banco", async () => {
    for (const limit of ["-1", "0", "abc"]) {
      assert.equal((await chamar(listarEventos, { limit }, contador)).statusCode, 400, limit);
    }
    assert.equal(filtros.length, 0);
  });

  it("proximasObrigacoes: às 22h30 de Brasília ainda inclui o que vence hoje", async () => {
    mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-29T01:30:00Z") });
    try {
      await chamar(proximasObrigacoes, { dias: "7" }, contador);
    } finally {
      mock.timers.reset();
    }
    const faixa = filtros.filter(([, m]) => m === "gte" || m === "lte").map(([, m, , v]) => [m, v]);
    assert.deepEqual(faixa, [["gte", "2026-12-28"], ["lte", "2027-01-04"]]);
  });
});

describe("dono do registro", () => {
  it("registro ausente ou sem dono não é de ninguém; o do outro cliente também não", () => {
    assert.equal(pertenceAoCliente({ usuario: contador }, { cliente_id: CLIENTE }), true);
    assert.equal(pertenceAoCliente({ usuario: contador }, { cliente_id: OUTRO }), false);
    assert.equal(pertenceAoCliente({ usuario: contador }, null), false);
    assert.equal(pertenceAoCliente({ usuario: adminInterno }, null), false);
    assert.equal(pertenceAoCliente({ usuario: adminInterno }, { cliente_id: OUTRO }), true);
    assert.equal(pertenceAoCliente({ usuario: { perfil: PERFIS.FUNCIONARIO } }, {}), false);
  });

  it("a consulta só fica sem filtro para o admin interno", () => {
    const query = { eq: (...args) => args };
    assert.deepEqual(aplicarIsolamentoCliente(query, { usuario: contador }), ["cliente_id", CLIENTE]);
    assert.equal(aplicarIsolamentoCliente(query, { usuario: adminInterno }), query);
  });
});

describe("lerPaginacao", () => {
  it("usa o padrão quando ausente e limita o máximo", () => {
    assert.deepEqual(lerPaginacao({}), { limit: 20, offset: 0 });
    assert.deepEqual(lerPaginacao({ limit: "500", offset: "40" }), { limit: 100, offset: 40 });
  });

  it("recusa negativo, zero no limit e texto", () => {
    for (const query of [{ limit: "-1" }, { limit: "0" }, { limit: "x" }, { offset: "-5" }]) {
      assert.ok(lerPaginacao(query).erro, JSON.stringify(query));
    }
  });
});

describe("receberArquivo", () => {
  let app;
  let baseUrl;
  const opcoes = {
    campo: "arquivo",
    limiteBytes: 10,
    aceitar: (file) => file.originalname.endsWith(".txt"),
    mensagemTipo: "Envie um .txt.",
    mensagemTamanho: "O arquivo passou do limite.",
  };
  before(async () => {
    app = await subirMiniApp((servidor) => {
      servidor.get("/porta", (req, res) => res.json({ porta: req.socket.localPort }));
      servidor.post("/padrao", receberArquivo(opcoes), responderOk);
      servidor.post("/folha", receberArquivo({ ...opcoes, statusTamanho: 400 }), responderOk);
    });
    baseUrl = `http://127.0.0.1:${(await app.requisitar("/porta")).corpo.porta}`;
  });
  after(() => app.fechar());

  const enviar = async (rota, { campo = "arquivo", nome = "a.txt", conteudo = "ok" } = {}) => {
    const corpo = new FormData();
    corpo.append(campo, new Blob([conteudo]), nome);
    const resposta = await fetch(baseUrl + rota, { method: "POST", body: corpo });
    return { status: resposta.status, corpo: await resposta.json() };
  };

  it("arquivo aceito passa", async () => {
    assert.equal((await enviar("/padrao")).status, 200);
  });

  it("acima do limite responde em português: 413 no padrão, 400 na folha", async () => {
    const grande = { conteudo: "x".repeat(50) };
    assert.deepEqual(await enviar("/padrao", grande), { status: 413, corpo: { erro: opcoes.mensagemTamanho } });
    assert.deepEqual(await enviar("/folha", grande), { status: 400, corpo: { erro: opcoes.mensagemTamanho } });
  });

  it("tipo recusado e campo errado são 400 com a mensagem certa", async () => {
    assert.deepEqual(await enviar("/padrao", { nome: "a.exe" }), { status: 400, corpo: { erro: "Envie um .txt." } });
    const campo = await enviar("/padrao", { campo: "outro" });
    assert.equal(campo.status, 400);
    assert.match(campo.corpo.erro, /campo 'arquivo'/);
  });
});
