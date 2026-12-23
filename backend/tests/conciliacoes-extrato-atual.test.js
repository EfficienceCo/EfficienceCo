import { describe, it, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import supabase from "../src/config/database.js";
import { PERFIS } from "../src/config/perfis.js";
import { buscarExtratoAtual } from "../src/controllers/conciliacoes.controller.js";

const CLIENTE_A = "11111111-1111-1111-1111-111111111111";
const EXTRATO_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

// ---------------------------------------------------------------------------
// Mock de supabase
// ---------------------------------------------------------------------------

const originalFrom = supabase.from;
const filas = new Map();
// Registra os pares (coluna, valor) de cada .eq() encadeado, por tabela — usado
// pra provar que a consulta de conciliações do extrato NÃO filtra por status
// (regressão: filtrar só 'em_andamento' deixava conciliação já concluída
// passar batido e o extrato reaparecer depois do F5).
const chamadasEq = new Map();
function chave(t, m) { return `${t}:${m}`; }
function queue(tabela, metodo, resultado) {
  const k = chave(tabela, metodo);
  if (!filas.has(k)) filas.set(k, []);
  filas.get(k).push(resultado);
}

supabase.from = function (tabela) {
  const consumir = (metodo, fallback) => {
    const k = chave(tabela, metodo);
    const fila = filas.get(k);
    if (!fila || fila.length === 0) return fallback;
    return fila.shift();
  };
  const builder = {
    select() { return builder; },
    eq(coluna, valor) {
      if (!chamadasEq.has(tabela)) chamadasEq.set(tabela, []);
      chamadasEq.get(tabela).push([coluna, valor]);
      return builder;
    },
    order() { return builder; },
    range() { return builder; },
    limit() { return Promise.resolve(consumir("limit", { data: [], error: null })); },
    maybeSingle() { return Promise.resolve(consumir("maybeSingle", { data: null, error: null })); },
    then(resolve, reject) {
      return Promise.resolve(consumir("await", { data: [], error: null })).then(resolve, reject);
    },
  };
  return builder;
};

after(() => {
  supabase.from = originalFrom;
});

beforeEach(() => {
  filas.clear();
  chamadasEq.clear();
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function criarResposta() {
  return {
    statusCode: null,
    body: null,
    status(codigo) { this.statusCode = codigo; return this; },
    json(payload) { this.body = payload; return this; },
  };
}

function reqBase(overrides = {}) {
  return {
    usuario: { perfil: PERFIS.ADMIN_CLIENTE, cliente_id: CLIENTE_A },
    query: { mes: "8", ano: "2026" },
    ...overrides,
  };
}

function queueExtratoEncontrado(overrides = {}) {
  queue("extratos_bancarios", "limit", {
    data: [
      {
        id: EXTRATO_ID,
        banco: "Itaú",
        conta: "1234",
        criado_em: "2026-08-05T12:00:00.000Z",
        ...overrides,
      },
    ],
    error: null,
  });
}

// ---------------------------------------------------------------------------
// GET /conciliacoes/extrato
// ---------------------------------------------------------------------------

describe("GET /conciliacoes/extrato", () => {
  it("200 com extrato: null quando não há extrato processado no período", async () => {
    queue("extratos_bancarios", "limit", { data: [], error: null });

    const res = criarResposta();
    await buscarExtratoAtual(reqBase(), res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { extrato: null });
  });

  it("extrato livre volta com conciliacao: null e a contagem de transações", async () => {
    queueExtratoEncontrado();
    queue("conciliacoes", "limit", { data: [], error: null });
    queue("transacoes_extrato", "await", { data: [{ id: "t1" }, { id: "t2" }], error: null });

    const res = criarResposta();
    await buscarExtratoAtual(reqBase(), res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, {
      extrato: {
        extrato_id: EXTRATO_ID,
        banco: "Itaú",
        banco_nome: "Itaú",
        conta: "1234",
        total_transacoes: 2,
        enviado_em: "2026-08-05T12:00:00.000Z",
        conciliacao: null,
      },
    });
  });

  // FRONT-CONC-3 (#772): a tela mostrava "Banco 0237". O código segue em `banco` e o nome
  // vem em `banco_nome`, pela mesma tabela do PDF.
  it("devolve o nome do banco ao lado do código (#772)", async () => {
    queueExtratoEncontrado({ banco: "0237", conta: "7654" });
    queue("conciliacoes", "limit", { data: [], error: null });
    queue("transacoes_extrato", "await", { data: [], error: null });

    const res = criarResposta();
    await buscarExtratoAtual(reqBase(), res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.extrato.banco, "0237");
    assert.equal(res.body.extrato.banco_nome, "Bradesco");
    assert.equal(res.body.extrato.conta, "7654");
  });

  // FRONT-CONC-1 (#770): antes vinha { extrato: null } e a tela dizia "Nenhum extrato
  // enviado para este período" ao lado da sessão concluída.
  for (const status of ["concluida", "em_andamento"]) {
    it(`extrato já conciliado (${status}) volta com a conciliação, não como null (#770)`, async () => {
      queueExtratoEncontrado();
      queue("conciliacoes", "limit", {
        data: [{ id: "cccccccc-cccc-cccc-cccc-cccccccccccc", status, criado_em: "2026-08-06T10:00:00.000Z" }],
        error: null,
      });
      queue("transacoes_extrato", "await", { data: [{ id: "t1" }], error: null });

      const res = criarResposta();
      await buscarExtratoAtual(reqBase(), res);
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.extrato.extrato_id, EXTRATO_ID);
      assert.equal(res.body.extrato.total_transacoes, 1);
      assert.deepEqual(res.body.extrato.conciliacao, {
        id: "cccccccc-cccc-cccc-cccc-cccccccccccc",
        status,
        criado_em: "2026-08-06T10:00:00.000Z",
      });
    });
  }

  it("a busca da conciliação do extrato não filtra por status nem sai do cliente", async () => {
    queueExtratoEncontrado();
    queue("conciliacoes", "limit", { data: [], error: null });

    await buscarExtratoAtual(reqBase(), criarResposta());
    assert.deepEqual(chamadasEq.get("conciliacoes"), [["extrato_id", EXTRATO_ID]]);
    assert.ok(
      chamadasEq.get("extratos_bancarios").some(([coluna, valor]) => coluna === "cliente_id" && valor === CLIENTE_A),
      "extrato filtrado pelo cliente do token",
    );
  });

  it("500 quando falha a busca do extrato", async () => {
    queue("extratos_bancarios", "limit", { data: null, error: { message: "falha" } });

    const res = criarResposta();
    await buscarExtratoAtual(reqBase(), res);
    assert.equal(res.statusCode, 500);
  });

  it("500 quando falha a verificação de conciliação existente", async () => {
    queueExtratoEncontrado();
    queue("conciliacoes", "limit", { data: null, error: { message: "falha" } });

    const res = criarResposta();
    await buscarExtratoAtual(reqBase(), res);
    assert.equal(res.statusCode, 500);
  });

  it("500 quando falha a contagem de transações do extrato", async () => {
    queueExtratoEncontrado();
    queue("conciliacoes", "limit", { data: [], error: null });
    queue("transacoes_extrato", "await", { data: null, error: { message: "falha" } });

    const res = criarResposta();
    await buscarExtratoAtual(reqBase(), res);
    assert.equal(res.statusCode, 500);
  });
});
