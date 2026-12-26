// Funções da migration 118 no banco real: `npm test -- guias-banco` na raiz.
import test, { beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { criarCenarioBanco, resetarBanco, lerTabela } from "./helpers/banco.js";
import { comStorageDescartavel } from "./helpers/servicos-externos.js";
import { criarDbDoUsuario } from "../src/config/db-usuario.js";
import { PERFIS } from "../src/config/perfis.js";

beforeEach(resetarBanco);
after(resetarBanco);

const CNPJ = "11111111000111";
const OUTRO_CNPJ = "22222222000122";
const USUARIO = "00000000-0000-4000-8000-000000000001";

async function montar() {
  const cenario = criarCenarioBanco();
  const cliente = await cenario.criarCliente();
  const outro = await cenario.criarCliente();
  return { cenario, banco: cenario.banco, cliente, outro };
}

async function apurar(c, mes, valor, campos = {}) {
  const { data, error } = await c.banco.from("apuracoes").insert({
    cliente_id: c.cliente.id, periodo_mes: mes, periodo_ano: 2026, regime: "simples_nacional",
    rbt12_usado: 100000, receita_mes: 10000, aliquota_efetiva: 0.06, valor_calculado: valor,
    status: "aprovado", aprovado_por: "teste@example.invalid", aprovado_em: new Date().toISOString(), ...campos,
  }).select().single();
  assert.equal(error, null, error?.message);
  return data;
}

const dadosDarf = (mes, valor, campos = {}) => ({
  tipo: "darf_irrf", cnpj: CNPJ, nome_contribuinte: "Empresa Sintética", periodo_ano: 2026, periodo_mes: mes,
  codigo_receita: "0561", vencimento: `2027-${String(mes).padStart(2, "0")}-20`, memoria: { origem: "teste" },
  valor, nome_obrigacao: `DARF ${mes}/2026`, ...campos,
});
const dadosDas = (apuracao, campos = {}) => ({
  tipo: "das", cnpj: CNPJ, nome_contribuinte: "Empresa Sintética", codigo_receita: null,
  vencimento: `2027-${String(apuracao.periodo_mes).padStart(2, "0")}-20`, memoria: {},
  apuracao_id: apuracao.id, nome_obrigacao: `DAS ${apuracao.periodo_mes}/2026`, ...campos,
});

const chamadas = (db) => ({
  emitir: (clienteId, guia) => db.rpc("emitir_guia", { p_cliente: clienteId, p_guia: guia, p_usuario: USUARIO }),
  reabrir: (id, motivo = "Receita lançada errada") =>
    db.rpc("reabrir_apuracao", { p_apuracao: id, p_motivo: motivo, p_usuario: "admin@example.invalid" }),
  pagar: (id) => db.rpc("pagar_guia", { p_guia: id, p_comprovante: "c/comprovante.pdf", p_pago_em: "2026-12-10", p_usuario: USUARIO }),
});

async function ok(chamada) {
  const { data, error } = await chamada;
  assert.equal(error, null, error?.message);
  return data;
}
async function falha(chamada, mensagem) {
  const { error } = await chamada;
  assert.equal(error?.message, mensagem);
}

const darf = (c, mes, valor, campos) => ok(chamadas(c.banco).emitir(c.cliente.id, dadosDarf(mes, valor, campos)));
const guias = (c) => lerTabela(c.banco, "guias", "criado_em");
const obrigacoes = (c) => lerTabela(c.banco, "obrigacoes", "data_vencimento");
const vigentes = async (c) => (await guias(c)).filter((g) => g.status !== "substituida")
  .sort((a, b) => a.periodo_mes - b.periodo_mes);
const resumo = (g) => [g.periodo_mes, g.status, g.valor, g.valor_diferido, g.valor_total];

test("DAS: exige apuração aprovada do cliente e lê período e valor do banco; repetir devolve a mesma", async () => {
  const c = await montar();
  const { emitir } = chamadas(c.banco);
  const rascunho = await apurar(c, 1, 500, { status: "rascunho" });
  await falha(emitir(c.cliente.id, dadosDas(rascunho)), "apuracao_nao_aprovada");
  const apuracao = await apurar(c, 2, 500, { valor_editado: 321.45 });
  await falha(emitir(c.outro.id, dadosDas(apuracao)), "apuracao_nao_aprovada");

  const forjado = dadosDas(apuracao, { valor: 1, periodo_mes: 9, periodo_ano: 2030 });
  const guia = await ok(emitir(c.cliente.id, forjado));
  assert.deepEqual(resumo(guia), [2, "pendente", 321.45, 0, 321.45]);
  assert.equal(guia.periodo_ano, 2026);
  assert.equal(guia.criado_por, USUARIO);
  const [obrigacao] = await obrigacoes(c);
  assert.deepEqual(
    [obrigacao.id, obrigacao.nome, obrigacao.tipo, obrigacao.recorrente, obrigacao.status, obrigacao.data_vencimento],
    [guia.obrigacao_id, "DAS 2/2026", "eventual", false, "pendente", "2027-02-20"],
  );

  assert.equal((await ok(emitir(c.cliente.id, forjado))).id, guia.id);
  assert.equal((await guias(c)).length, 1);
  assert.equal((await obrigacoes(c)).length, 1);
});

test("mudança substitui a guia e reaproveita a obrigação; o banco recusa dado inválido", async () => {
  const c = await montar();
  const apuracao = await apurar(c, 3, 200);
  const { emitir } = chamadas(c.banco);
  const primeira = await ok(emitir(c.cliente.id, dadosDas(apuracao)));
  await ok(c.banco.from("obrigacoes").update({ ultimo_marco_alertado: 30 }).eq("id", primeira.obrigacao_id));

  const segunda = await ok(emitir(c.cliente.id, dadosDas(apuracao, { vencimento: "2027-03-22", nome_obrigacao: "DAS novo" })));
  assert.notEqual(segunda.id, primeira.id);
  assert.equal(segunda.obrigacao_id, primeira.obrigacao_id);
  const [antiga] = await guias(c);
  assert.equal(antiga.status, "substituida");
  assert.ok(antiga.substituida_em && antiga.motivo_substituicao);
  const [obrigacao, ...resto] = await obrigacoes(c);
  assert.deepEqual(resto, []);
  assert.deepEqual([obrigacao.nome, obrigacao.data_vencimento, obrigacao.ultimo_marco_alertado], ["DAS novo", "2027-03-22", null]);

  const terceira = await ok(emitir(c.cliente.id, dadosDas(apuracao, { vencimento: "2027-03-22", cnpj: OUTRO_CNPJ })));
  assert.deepEqual((await vigentes(c)).map((g) => [g.id, g.cnpj]), [[terceira.id, OUTRO_CNPJ]]);

  assert.equal((await emitir(c.cliente.id, dadosDarf(4, 50, { cnpj: "123" }))).error?.code, "23514");
  assert.equal((await emitir(c.cliente.id, dadosDarf(13, 50, { vencimento: "2027-01-20" }))).error?.code, "23514");
  await falha(emitir(c.cliente.id, dadosDarf(4, -1)), "valor_invalido");
  const semApuracao = await c.banco.from("guias").insert({
    cliente_id: c.cliente.id, tipo: "das", cnpj: CNPJ, nome_contribuinte: "x", periodo_ano: 2026, periodo_mes: 5,
    valor: 50, vencimento: "2026-06-20", status: "pendente",
  });
  assert.equal(semApuracao.error?.code, "23514");
  assert.equal((await c.banco.from("apuracoes").delete().eq("id", apuracao.id)).error?.code, "23503");
  const bucket = await comStorageDescartavel(() => c.banco.storage.getBucket("guias"));
  assert.equal(bucket.data?.public, false, bucket.error?.message);
  await ok(c.banco.from("processamentos_folha").select("data_pagamento"));
});

test("abaixo de R$ 10,00 é diferido e somado na competência seguinte", async () => {
  const c = await montar();
  const nove = await darf(c, 1, 9.99, { cnpj: "33333333000133" });
  assert.deepEqual(resumo(nove), [1, "diferida", 9.99, 0, 9.99]);
  assert.equal(nove.obrigacao_id, null);
  assert.equal((await darf(c, 1, 10, { cnpj: "44444444000144" })).status, "pendente");

  const seis = await darf(c, 1, 6);
  const doze = await darf(c, 2, 6);
  assert.deepEqual(resumo(doze), [2, "pendente", 6, 6, 12]);
  assert.equal((await guias(c)).find((g) => g.id === seis.id).absorvida_por, doze.id);

  await darf(c, 1, 6, { cnpj: OUTRO_CNPJ });
  assert.deepEqual(resumo(await darf(c, 2, 900, { cnpj: OUTRO_CNPJ })), [2, "pendente", 900, 6, 906]);

  const cnpj = "55555555000155";
  assert.equal((await darf(c, 1, 4, { cnpj })).status, "diferida");
  assert.deepEqual(resumo(await darf(c, 2, 4, { cnpj })), [2, "diferida", 4, 0, 4]);
  assert.deepEqual(resumo(await darf(c, 3, 4, { cnpj })), [3, "pendente", 4, 8, 12]);
  // Uma obrigação por guia pendente: 10,00, 12,00, 906,00 e 12,00.
  assert.equal((await obrigacoes(c)).length, 4);
});

test("com a guia seguinte paga, a diferida não é somada e vira aviso", async () => {
  const c = await montar();
  const { pagar } = chamadas(c.banco);
  const segunda = await darf(c, 2, 900);
  await ok(pagar(segunda.id));
  const atrasada = await darf(c, 1, 6);
  assert.deepEqual([atrasada.status, atrasada.valor_total, atrasada.absorvida_por], ["diferida", 6, null]);
  assert.match(atrasada.aviso, /competência posterior/);
  const terceira = await darf(c, 3, 30);
  assert.deepEqual(resumo(terceira), [3, "pendente", 30, 0, 30]);
  assert.match(terceira.aviso, /01\/2026 \(R\$ 6,00\)/);
  assert.deepEqual((await vigentes(c)).map((g) => [g.valor_total, g.absorvida_por]), [[6, null], [900, null], [30, null]]);
  assert.equal((await obrigacoes(c)).length, 2);

  // Também quando a diferida fica livre depois de já somada.
  const cnpj = OUTRO_CNPJ;
  await darf(c, 1, 6, { cnpj });
  await darf(c, 2, 900, { cnpj });
  await ok(pagar((await darf(c, 3, 100, { cnpj })).id));
  await darf(c, 2, 0, { cnpj });
  const outras = (await vigentes(c)).filter((g) => g.cnpj === cnpj);
  assert.deepEqual(outras.map((g) => [g.periodo_mes, g.valor_total, g.absorvida_por]), [[1, 6, null], [3, 100, null]]);
  assert.match(outras[0].aviso, /competência posterior/);

  // O que já foi somado continua, mesmo que outra competência do meio seja emitida depois.
  const outro = "33333333000133";
  await darf(c, 1, 6, { cnpj: outro });
  const somada = await darf(c, 3, 900, { cnpj: outro });
  await darf(c, 2, 20, { cnpj: outro });
  assert.equal((await darf(c, 3, 900, { cnpj: outro })).id, somada.id);
});

// [mês, status, valor_total, mês da guia que absorveu]; vigentes() já devolve em ordem de mês.
async function quadro(c) {
  const ativas = await vigentes(c);
  const meses = ativas.map((g) => g.periodo_mes);
  assert.equal(new Set(meses).size, meses.length, "duas vigentes na mesma competência");
  return ativas.map((g) => [g.periodo_mes, g.status, g.valor_total,
    g.absorvida_por && ativas.find((a) => a.id === g.absorvida_por).periodo_mes]);
}
async function emitirMeses(c, ...valores) {
  const apuracoes = [];
  for (const [i, valor] of valores.entries()) {
    apuracoes.push(await apurar(c, i + 1, valor));
    await ok(chamadas(c.banco).emitir(c.cliente.id, dadosDas(apuracoes[i])));
  }
  return apuracoes;
}
const reaprovar = (c, apuracao, campos = {}) =>
  ok(c.banco.from("apuracoes").update({ status: "aprovado", ...campos }).eq("id", apuracao.id));

test("diferida emitida de novo ou fora de ordem entra na guia seguinte pendente", async () => {
  const c = await montar();
  const { emitir, reabrir } = chamadas(c.banco);
  const [primeira, segunda] = await emitirMeses(c, 6, 900);
  const obrigacao = (await vigentes(c))[1].obrigacao_id;
  await ok(c.banco.from("obrigacoes").update({ ultimo_marco_alertado: 30 }).eq("id", obrigacao));

  // a) reaberta e reaprovada sem mudança
  await ok(reabrir(primeira.id));
  assert.deepEqual(await quadro(c), [[2, "pendente", 900, null]]);
  await reaprovar(c, primeira);
  const nova = await ok(emitir(c.cliente.id, dadosDas(primeira)));
  assert.deepEqual(await quadro(c), [[1, "diferida", 6, 2], [2, "pendente", 906, null]]);
  assert.equal(nova.absorvida_por, (await vigentes(c))[1].id);
  const lista = await obrigacoes(c);
  assert.deepEqual(lista.map((o) => [o.id, o.ultimo_marco_alertado]), [[obrigacao, 30]]);

  const linhas = (await guias(c)).length;
  await ok(emitir(c.cliente.id, dadosDas(primeira)));
  await ok(emitir(c.cliente.id, dadosDas(segunda)));
  assert.equal((await guias(c)).length, linhas);

  // b) a seguinte foi emitida antes
  const cnpj = OUTRO_CNPJ;
  await darf(c, 2, 900, { cnpj });
  const atrasada = await darf(c, 1, 6, { cnpj });
  const par = (await vigentes(c)).filter((g) => g.cnpj === cnpj);
  assert.deepEqual(par.map((g) => [g.periodo_mes, g.valor_total, g.absorvida_por]), [[1, 6, par[1].id], [2, 906, null]]);
  assert.deepEqual([atrasada.absorvida_por, atrasada.aviso], [par[1].id, null]);
  assert.equal((await obrigacoes(c)).length, 2);
});

test("diferidas fora de ordem se juntam quando o saldo chega a R$ 10,00", async () => {
  const c = await montar();
  await darf(c, 2, 6);
  await darf(c, 1, 6);
  let [janeiro, fevereiro] = await vigentes(c);
  assert.deepEqual([resumo(janeiro), resumo(fevereiro)], [[1, "diferida", 6, 0, 6], [2, "pendente", 6, 6, 12]]);
  assert.equal(janeiro.absorvida_por, fevereiro.id);
  assert.deepEqual((await obrigacoes(c)).map((o) => [o.id, o.nome]),
    [[fevereiro.obrigacao_id, "DARF IRRF 02/2026 - Empresa Sintética"]]);

  // 4,00 + 5,00 não chega; corrigido para 5,00 + 5,00, chega exatamente a 10,00.
  const cnpj = OUTRO_CNPJ;
  await darf(c, 1, 4, { cnpj });
  assert.equal((await darf(c, 2, 5, { cnpj })).status, "diferida");
  await darf(c, 1, 5, { cnpj });
  [janeiro, fevereiro] = (await vigentes(c)).filter((g) => g.cnpj === cnpj);
  assert.deepEqual([resumo(janeiro), resumo(fevereiro)], [[1, "diferida", 5, 0, 5], [2, "pendente", 5, 5, 10]]);

  // Com guia paga entre elas, janeiro não junta com março, e março ainda vai para abril.
  const outro = { cnpj: "33333333000133" };
  await ok(chamadas(c.banco).pagar((await darf(c, 2, 50, outro)).id));
  await darf(c, 1, 6, outro);
  await darf(c, 4, 80, outro);
  assert.equal((await darf(c, 3, 6, outro)).status, "diferida");
  assert.deepEqual((await vigentes(c)).filter((g) => g.cnpj === outro.cnpj).map(resumo),
    [[1, "diferida", 6, 0, 6], [2, "paga", 50, 0, 50], [3, "diferida", 6, 0, 6], [4, "pendente", 80, 6, 86]]);
});

test("guia recalculada avisa que o documento oficial anterior não vale", async () => {
  const c = await montar();
  const guia = await darf(c, 2, 900);
  assert.equal(guia.aviso, null);
  await ok(c.banco.from("guias").update({ documento_oficial_path: "x/oficial.pdf" }).eq("id", guia.id));
  assert.equal((await darf(c, 2, 900)).id, guia.id);
  await darf(c, 1, 6);
  const nova = (await vigentes(c))[1];
  assert.deepEqual([nova.valor_total, nova.documento_oficial_path], [906, null]);
  assert.match(nova.aviso, /documento oficial anexado/);
});

test("competência zerada libera a diferida para a guia seguinte pendente", async () => {
  const c = await montar();
  await darf(c, 1, 6);
  await darf(c, 2, 900);
  await darf(c, 3, 100);
  await darf(c, 2, 0);
  assert.deepEqual(await quadro(c), [[1, "diferida", 6, 3], [3, "pendente", 106, null]]);
  assert.equal((await obrigacoes(c)).length, 1);
});

test("absorvente que vira diferida leva o saldo para a guia seguinte pendente", async () => {
  const c = await montar();
  const { reabrir } = chamadas(c.banco);
  const [primeira] = await emitirMeses(c, 6, 6, 100);
  assert.deepEqual(await quadro(c), [[1, "diferida", 6, 2], [2, "pendente", 12, null], [3, "pendente", 100, null]]);
  await ok(reabrir(primeira.id));
  assert.deepEqual(await quadro(c), [[2, "diferida", 6, 3], [3, "pendente", 106, null]]);
  assert.equal((await obrigacoes(c)).length, 1);
});

test("absorvente reaberta continua sendo a primeira competência do que somava", async () => {
  const c = await montar();
  const { emitir, reabrir } = chamadas(c.banco);
  const [primeira, segunda, terceira] = await emitirMeses(c, 6, 900, 100);
  const idTerceira = (await vigentes(c))[2].id;

  await ok(reabrir(segunda.id));
  // Nem a reemissão das outras leva a diferida para a terceira.
  await ok(emitir(c.cliente.id, dadosDas(primeira)));
  assert.equal((await ok(emitir(c.cliente.id, dadosDas(terceira)))).id, idTerceira);
  assert.deepEqual(await quadro(c), [[1, "diferida", 6, null], [3, "pendente", 100, null]]);
  assert.equal((await obrigacoes(c)).length, 2);

  await reaprovar(c, segunda);
  await ok(emitir(c.cliente.id, dadosDas(segunda)));
  assert.deepEqual(await quadro(c), [[1, "diferida", 6, 2], [2, "pendente", 906, null], [3, "pendente", 100, null]]);
  assert.equal((await obrigacoes(c)).length, 2);

  // Reaprovada sem valor, deixa de ser a primeira possível.
  await ok(reabrir(segunda.id));
  await reaprovar(c, segunda, { valor_editado: 0 });
  await ok(emitir(c.cliente.id, dadosDas(segunda)));
  assert.deepEqual(await quadro(c), [[1, "diferida", 6, 3], [3, "pendente", 106, null]]);
  assert.equal((await obrigacoes(c)).length, 1);
});

test("reabrir a absorvente devolve a diferida à pendente emitida no meio", async () => {
  const c = await montar();
  const { emitir, reabrir } = chamadas(c.banco);
  const [primeira, segunda, terceira] = [await apurar(c, 1, 6), await apurar(c, 2, 20), await apurar(c, 3, 900)];
  for (const apuracao of [primeira, terceira, segunda]) await ok(emitir(c.cliente.id, dadosDas(apuracao)));
  assert.deepEqual(await quadro(c), [[1, "diferida", 6, 3], [2, "pendente", 20, null], [3, "pendente", 906, null]]);
  await ok(reabrir(terceira.id));
  assert.deepEqual(await quadro(c), [[1, "diferida", 6, 2], [2, "pendente", 26, null]]);
});

test("absorvente substituída reabsorve; diferida alterada recalcula a absorvente; paga bloqueia", async () => {
  const c = await montar();
  const { pagar, emitir } = chamadas(c.banco);
  await darf(c, 1, 6);
  const absorvente = await darf(c, 2, 900);

  const reemitida = await darf(c, 2, 500);
  assert.deepEqual(resumo(reemitida), [2, "pendente", 500, 6, 506]);
  assert.equal(reemitida.obrigacao_id, absorvente.obrigacao_id);
  assert.equal((await vigentes(c))[0].absorvida_por, reemitida.id);

  const sete = await darf(c, 1, 7);
  let [primeira, segunda] = await vigentes(c);
  assert.equal(primeira.id, sete.id);
  assert.equal(primeira.absorvida_por, segunda.id);
  assert.deepEqual(resumo(segunda), [2, "pendente", 500, 7, 507]);
  assert.equal(segunda.obrigacao_id, absorvente.obrigacao_id);

  // Passando de R$ 10,00, a primeira paga sozinha e a segunda deixa de somá-la.
  await darf(c, 1, 15);
  [primeira, segunda] = await vigentes(c);
  assert.deepEqual([resumo(primeira), resumo(segunda)], [[1, "pendente", 15, 0, 15], [2, "pendente", 500, 0, 500]]);
  assert.equal(primeira.absorvida_por, null);
  assert.equal((await obrigacoes(c)).length, 2);

  await darf(c, 3, 3);
  const quarta = await darf(c, 4, 100);
  assert.deepEqual(resumo(quarta), [4, "pendente", 100, 3, 103]);
  await ok(pagar(quarta.id));
  await falha(emitir(c.cliente.id, dadosDarf(3, 4)), "guia_paga");
  assert.equal((await darf(c, 3, 3)).status, "diferida");
  assert.deepEqual(resumo((await vigentes(c))[2]), [3, "diferida", 3, 0, 3]);
});

test("valor zero não gera guia, substitui a vigente e apaga a obrigação", async () => {
  const c = await montar();
  assert.equal((await darf(c, 1, 0)).id, null);
  assert.deepEqual(await guias(c), []);
  await darf(c, 1, 6);
  await darf(c, 2, 900);
  assert.equal((await darf(c, 2, 0)).id, null);
  assert.deepEqual((await guias(c)).map((g) => [g.periodo_mes, g.status, g.absorvida_por]),
    [[1, "diferida", null], [2, "substituida", null]]);
  assert.deepEqual(await obrigacoes(c), []);

  // Depois da reabertura a obrigação segue aberta; reemitir zerada a apaga.
  const { emitir, reabrir } = chamadas(c.banco);
  const apuracao = await apurar(c, 5, 80);
  await ok(emitir(c.cliente.id, dadosDas(apuracao, { cnpj: OUTRO_CNPJ })));
  await ok(reabrir(apuracao.id));
  assert.equal((await obrigacoes(c)).length, 1);
  await ok(c.banco.from("apuracoes").update({ status: "aprovado", valor_editado: 0 }).eq("id", apuracao.id));
  assert.equal((await ok(emitir(c.cliente.id, dadosDas(apuracao, { cnpj: OUTRO_CNPJ })))).id, null);
  assert.deepEqual(await obrigacoes(c), []);
});

test("pagamento conclui a obrigação; guia paga não muda e a apuração não reabre", async () => {
  const c = await montar();
  const { emitir, pagar, reabrir } = chamadas(c.banco);
  const apuracao = await apurar(c, 1, 150);
  const guia = await ok(emitir(c.cliente.id, dadosDas(apuracao)));
  const paga = await ok(pagar(guia.id));
  assert.deepEqual([paga.status, paga.comprovante_path, paga.pago_em, paga.paga_por],
    ["paga", "c/comprovante.pdf", "2026-12-10", USUARIO]);
  assert.equal((await obrigacoes(c))[0].status, "concluida");
  await falha(pagar(guia.id), "guia_nao_pendente");
  assert.equal((await ok(emitir(c.cliente.id, dadosDas(apuracao)))).id, guia.id);
  await falha(emitir(c.cliente.id, dadosDas(apuracao, { vencimento: "2027-01-25" })), "guia_paga");
  await falha(reabrir(apuracao.id), "guia_paga");
  assert.equal((await lerTabela(c.banco, "apuracoes"))[0].status, "aprovado");

  const diferida = await darf(c, 2, 5);
  await falha(pagar(diferida.id), "guia_nao_pendente");
});

test("reabrir volta a rascunho, substitui a guia e devolve a mesma obrigação na reemissão", async () => {
  const c = await montar();
  const { emitir, reabrir } = chamadas(c.banco);
  const apuracao = await apurar(c, 1, 100, { valor_editado: 120 });
  const guia = await ok(emitir(c.cliente.id, dadosDas(apuracao)));

  const reaberta = await ok(reabrir(apuracao.id));
  assert.deepEqual([reaberta.status, reaberta.aprovado_por, reaberta.aprovado_em], ["rascunho", null, null]);
  const [registro] = reaberta.historico_edicoes;
  assert.ok(registro.editado_em);
  assert.deepEqual({ ...registro, editado_em: null }, {
    tipo: "reabertura", valor_anterior: 120, valor_novo: 120, motivo: "Receita lançada errada",
    editado_por: "admin@example.invalid", editado_em: null,
  });
  const [antiga] = await guias(c);
  assert.deepEqual([antiga.status, antiga.motivo_substituicao], ["substituida", "Receita lançada errada"]);
  assert.equal((await obrigacoes(c))[0].status, "pendente");
  await falha(reabrir(apuracao.id), "apuracao_nao_aprovada");
  await falha(emitir(c.cliente.id, dadosDas(apuracao)), "apuracao_nao_aprovada");

  await ok(c.banco.from("apuracoes").update({ status: "aprovado" }).eq("id", apuracao.id));
  const nova = await ok(emitir(c.cliente.id, dadosDas(apuracao)));
  assert.notEqual(nova.id, guia.id);
  assert.equal(nova.obrigacao_id, guia.obrigacao_id);
  assert.equal((await obrigacoes(c)).length, 1);
});

test("reabrir diferida absorvida recalcula a absorvente; absorvida por paga bloqueia", async () => {
  const c = await montar();
  const { emitir, reabrir, pagar } = chamadas(c.banco);
  const pequena = await apurar(c, 1, 6);
  const grande = await apurar(c, 2, 900);
  await ok(emitir(c.cliente.id, dadosDas(pequena)));
  const absorvente = await ok(emitir(c.cliente.id, dadosDas(grande)));
  assert.equal(absorvente.valor_total, 906);

  await ok(reabrir(pequena.id));
  let ativas = await vigentes(c);
  assert.deepEqual(ativas.map(resumo), [[2, "pendente", 900, 0, 900]]);
  assert.equal(ativas[0].obrigacao_id, absorvente.obrigacao_id);

  await ok(c.banco.from("apuracoes").update({ status: "aprovado" }).eq("id", pequena.id));
  await ok(emitir(c.cliente.id, dadosDas(pequena)));
  // Volta a somar na de fevereiro, ainda pendente.
  assert.deepEqual((await vigentes(c)).map((g) => g.valor_total), [6, 906]);
  const somada = await ok(emitir(c.cliente.id, dadosDas(grande)));
  assert.equal(somada.valor_total, 906);
  assert.equal((await obrigacoes(c)).length, 1);
  await ok(pagar(somada.id));
  await falha(reabrir(pequena.id), "guia_paga");
  ativas = await vigentes(c);
  assert.deepEqual(ativas.map((g) => g.status), ["diferida", "paga"]);
});

test("emissões simultâneas geram uma guia só", async () => {
  const c = await montar();
  const { emitir } = chamadas(c.banco);
  const apuracao = await apurar(c, 1, 100);
  for (const [dados, esperadas] of [[dadosDas(apuracao), 1], [dadosDarf(2, 50), 2]]) {
    const respostas = await Promise.all(Array.from({ length: 4 }, () => ok(emitir(c.cliente.id, dados))));
    assert.equal(new Set(respostas.map((g) => g.id)).size, 1);
    assert.equal((await guias(c)).length, esperadas);
    assert.equal((await obrigacoes(c)).length, esperadas);
  }
});

test("pagar e substituir ao mesmo tempo deixam estado coerente", async () => {
  const c = await montar();
  const { emitir, pagar } = chamadas(c.banco);
  for (let mes = 1; mes <= 6; mes++) {
    const guia = await darf(c, mes, 100);
    const [pagamento, troca] = await Promise.all([pagar(guia.id), emitir(c.cliente.id, dadosDarf(mes, 200))]);
    const daCompetencia = (await vigentes(c)).filter((g) => g.periodo_mes === mes);
    const obrigacao = (await obrigacoes(c)).filter((o) => o.id === daCompetencia[0].obrigacao_id);
    assert.equal(daCompetencia.length, 1);
    if (pagamento.error) {
      assert.equal(pagamento.error.message, "guia_nao_pendente");
      assert.equal(troca.error, null, troca.error?.message);
      assert.deepEqual([daCompetencia[0].status, daCompetencia[0].valor, obrigacao[0].status], ["pendente", 200, "pendente"]);
    } else {
      assert.equal(troca.error?.message, "guia_paga");
      assert.deepEqual([daCompetencia[0].status, daCompetencia[0].valor, obrigacao[0].status], ["paga", 100, "concluida"]);
    }
  }
});

test("RLS: admin usa o próprio escritório; outro escritório não enxerga; funcionario só lê", async () => {
  const c = await montar();
  const usuario = (cliente, perfil) => c.cenario.criarUsuario({ clienteId: cliente.id, perfil });
  const dbAdmin = criarDbDoUsuario(await usuario(c.cliente, PERFIS.ADMIN_CLIENTE));
  const dbIntruso = criarDbDoUsuario(await usuario(c.outro, PERFIS.ADMIN_CLIENTE));
  const dbFuncionario = criarDbDoUsuario(await usuario(c.cliente, PERFIS.FUNCIONARIO));
  const admin = chamadas(dbAdmin);
  const apuracao = await apurar(c, 2, 900);
  await ok(admin.emitir(c.cliente.id, dadosDarf(1, 6, { cnpj: OUTRO_CNPJ })));
  const guia = await ok(admin.emitir(c.cliente.id, dadosDas(apuracao)));

  const intruso = chamadas(dbIntruso);
  assert.deepEqual(await ok(dbIntruso.from("guias").select("*")), []);
  await falha(intruso.emitir(c.cliente.id, dadosDas(apuracao)), "apuracao_nao_aprovada");
  await falha(intruso.emitir(c.outro.id, dadosDas(apuracao)), "apuracao_nao_aprovada");
  await falha(intruso.reabrir(apuracao.id), "apuracao_nao_aprovada");
  await falha(intruso.pagar(guia.id), "guia_nao_pendente");
  assert.equal((await intruso.emitir(c.cliente.id, dadosDarf(3, 50))).error?.code, "42501");

  const funcionario = chamadas(dbFuncionario);
  assert.equal((await ok(dbFuncionario.from("guias").select("*"))).length, 2);
  for (const chamada of [
    funcionario.emitir(c.cliente.id, dadosDas(apuracao)), funcionario.reabrir(apuracao.id), funcionario.pagar(guia.id),
    dbFuncionario.from("guias").insert({
      cliente_id: c.cliente.id, tipo: "darf_irrf", cnpj: CNPJ, nome_contribuinte: "x", periodo_ano: 2026,
      periodo_mes: 7, valor: 50, vencimento: "2026-08-20", status: "pendente",
    }),
  ]) assert.equal((await chamada).error?.code, "42501");

  const anon = createClient(process.env.TEST_SUPABASE_URL, process.env.TEST_SUPABASE_ANON_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } });
  assert.equal((await chamadas(anon).pagar(guia.id)).error?.code, "42501");

  // Fluxo completo com o token do admin: reabertura recalcula e pagamento conclui a obrigação.
  await ok(admin.reabrir(apuracao.id));
  await ok(dbAdmin.from("apuracoes").update({ status: "aprovado" }).eq("id", apuracao.id));
  const nova = await ok(admin.emitir(c.cliente.id, dadosDas(apuracao)));
  assert.equal(nova.obrigacao_id, guia.obrigacao_id);
  assert.equal((await ok(admin.pagar(nova.id))).status, "paga");
  assert.equal((await obrigacoes(c))[0].status, "concluida");
});
