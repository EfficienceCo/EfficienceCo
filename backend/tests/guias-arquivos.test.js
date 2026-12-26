// #801: falha ambígua do banco não pode apagar arquivo que talvez esteja gravado. Sem banco.
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import supabase from "../src/config/database.js";
import { pagarGuiaComComprovante } from "../src/services/guias.service.js";
import { anexarDocumentoOficial } from "../src/controllers/guias.controller.js";

const guia = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", cliente_id: "11111111-1111-4111-8111-111111111111",
  status: "pendente", documento_oficial_path: "antigo.pdf",
};
const arquivo = { mimetype: "application/pdf", buffer: Buffer.from("%PDF-1.4") };

// Erros montados pelo próprio supabase-js, a partir do que o fetch faz.
const banco = (fetch) => createClient("http://banco.invalid", "chave", { global: { fetch } });
const AMBIGUAS = {
  "conexão caiu": async () => { throw new TypeError("fetch failed"); },
  "gateway sem código": async () => new Response("Bad Gateway", { status: 502 }),
  "PostgREST perdeu o banco": async () => Response.json({ code: "PGRST001", message: "x" }, { status: 503 }),
};
const recusa = async () => Response.json({ code: "P0001", message: "guia_nao_pendente" }, { status: 400 });

let enviados;
let removidos;
let atual;
supabase.storage = {
  from: () => ({
    upload: async (caminho) => { enviados.push(caminho); return { error: null }; },
    remove: async (caminhos) => { removidos.push(...caminhos); return { error: null }; },
  }),
};
supabase.rpc = (...args) => atual.rpc(...args);
supabase.from = (tabela) => ({
  select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: guia, error: null }) }) }),
  update: (dados) => atual.from(tabela).update(dados),
});

beforeEach(() => { enviados = []; removidos = []; });

async function anexar() {
  const res = { status(c) { this.codigo = c; return this; }, json(corpo) { this.corpo = corpo; return this; } };
  await anexarDocumentoOficial({
    file: arquivo, body: { valor: "1.00", numero: "1" }, params: { id: guia.id },
    usuario: { perfil: "admin_cliente", cliente_id: guia.cliente_id },
  }, res);
  return res;
}

for (const [caso, fetch] of Object.entries(AMBIGUAS)) {
  test(`pagar: ${caso}, o comprovante fica`, async () => {
    atual = banco(fetch);
    assert.equal((await pagarGuiaComComprovante(guia, arquivo, null, "u")).status, 500);
    assert.equal(enviados.length, 1);
    assert.deepEqual(removidos, []);
  });

  test(`documento oficial: ${caso}, ficam o novo e o antigo`, async () => {
    atual = banco(fetch);
    assert.equal((await anexar()).codigo, 500);
    assert.equal(enviados.length, 1);
    assert.deepEqual(removidos, []);
  });
}

test("pagar: recusa do banco remove o comprovante enviado", async () => {
  atual = banco(recusa);
  assert.equal((await pagarGuiaComComprovante(guia, arquivo, null, "u")).status, 409);
  assert.deepEqual(removidos, enviados);
});

test("documento oficial: recusa do banco remove só o novo", async () => {
  atual = banco(recusa);
  assert.equal((await anexar()).codigo, 500);
  assert.deepEqual(removidos, enviados);
});
