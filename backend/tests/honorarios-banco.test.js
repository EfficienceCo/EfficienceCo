// REAJ-HON (#802). Roda só com o banco descartável: `npm test -- honorarios` na raiz.
import test, { mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { criarCenarioBanco, resetarBanco, lerTabela } from "./helpers/banco.js";
import { iniciarApiTeste } from "./helpers/http.js";
import { PERFIS } from "../src/config/perfis.js";
import { responderFonte } from "./fixtures/honorarios/series-oficiais.js";

const smtp = { falha: null, enviados: [] };
mock.module("nodemailer", {
  defaultExport: {
    createTransport: () => ({
      verify: async () => { if (smtp.falha) throw new Error(smtp.falha); },
      sendMail: async (m) => smtp.enviados.push(m),
    }),
  },
});

const fontes = { fora: false };
const fetchDoTeste = globalThis.fetch;
globalThis.fetch = async (entrada, opcoes) => {
  const url = String(entrada?.url ?? entrada);
  if (!/servicodados\.ibge\.gov\.br|api\.bcb\.gov\.br/.test(url)) return fetchDoTeste(entrada, opcoes);
  return fontes.fora ? new Response("fora", { status: 503 }) : responderFonte(url);
};

const ligarSmtp = () => Object.assign(process.env, { SMTP_HOST: "smtp.example.invalid", SMTP_FROM: "f@example.invalid" });

beforeEach(async () => {
  Object.assign(smtp, { falha: null, enviados: [] });
  fontes.fora = false;
  ligarSmtp();
  await resetarBanco();
});
afterEach(resetarBanco);

// Vigência esperada, contada à parte: 1º dia do primeiro mês que começa 30 dias ou mais depois de hoje.
function vigenciaEsperada() {
  const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const d = new Date(`${hoje}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 30);
  if (d.getUTCDate() !== 1) d.setUTCMonth(d.getUTCMonth() + 1, 1);
  return d.toISOString().slice(0, 10);
}

const EMPRESA_A = {
  empresa_nome: "Empresa Exemplo A", documento: "11.444.777/0001-61", email: "a@example.invalid",
  valor: 1480, data_base: "2026-12-01", indice: "IPCA", contrato: "CT-001/2025",
};
const EMPRESA_B = {
  empresa_nome: "Empresa Exemplo B", documento: "123.456.789-09", email: "b@example.invalid",
  valor: 890, data_base: "2026-12-01", indice: "INPC",
};

async function montar(t) {
  const cenario = criarCenarioBanco();
  const escritorio = await cenario.criarCliente({ nome: "Escritório Sintético" });
  const outro = await cenario.criarCliente({ nome: "Outro Escritório" });
  const admin = await cenario.criarUsuario({ clienteId: escritorio.id });
  const funcionario = await cenario.criarUsuario({ clienteId: escritorio.id, perfil: PERFIS.FUNCIONARIO });
  const intruso = await cenario.criarUsuario({ clienteId: outro.id });
  const efficience = await cenario.criarUsuario({ clienteId: outro.id, perfil: PERFIS.ADMIN_EFFICIENCE });
  const api = await iniciarApiTeste();
  t.after(() => api.fechar());
  const chamar = (metodo, rota, corpo, usuario = admin) => api.requisitar(rota, { usuario, metodo, corpo });
  const cadastrar = async (campos) => {
    const r = await chamar("POST", "/honorarios", campos);
    assert.equal(r.status, 201, JSON.stringify(r.corpo));
    return r.corpo;
  };
  const calcular = async () => {
    const r = await chamar("POST", "/honorarios/reajustes/calcular", {});
    assert.equal(r.status, 200, JSON.stringify(r.corpo));
    return r.corpo;
  };
  const confirmar = (id) => chamar("POST", `/honorarios/reajustes/${id}/confirmar`, {});
  const banco = cenario.banco;
  const reajustes = () => lerTabela(banco, "reajustes_honorarios");
  const honorarios = () => lerTabela(banco, "honorarios", "empresa_nome");
  return { escritorio, outro, admin, funcionario, intruso, efficience, chamar, cadastrar, calcular, confirmar, banco, reajustes, honorarios };
}

const da = (lista, honorario) => lista.find((r) => r.honorario_id === honorario.id);

test("#802: calcula, respeita edição manual, confirma, comunica e gera o aditivo", { timeout: 60_000 }, async (t) => {
  const c = await montar(t);
  const a = await c.cadastrar(EMPRESA_A);
  const b = await c.cadastrar(EMPRESA_B);
  assert.equal(a.documento, "11444777000161");

  const calculo = await c.calcular();
  assert.deepEqual(calculo.aguardando, []);
  assert.equal(calculo.calculadas, 2);
  const [pa, pb] = [da(calculo.propostas, a), da(calculo.propostas, b)];
  assert.deepEqual(
    [pa.percentual, pa.valor_antigo, pa.valor_novo, pa.periodo_inicio, pa.periodo_fim],
    [4.82, 1480, 1551.34, "2025-12-01", "2026-11-30"],
  );
  assert.deepEqual([pb.percentual, pb.valor_novo], [4.89, 933.52]);

  const editada = await c.chamar("PATCH", `/honorarios/reajustes/${pb.id}`, { valor_novo: 920 });
  assert.equal(editada.status, 200, JSON.stringify(editada.corpo));
  const recalculo = await c.calcular();
  assert.equal(recalculo.propostas.length, 2);
  assert.deepEqual(
    [da(recalculo.propostas, b).valor_novo, da(recalculo.propostas, b).valor_calculado, da(recalculo.propostas, b).editado],
    [920, 933.52, true],
  );
  assert.equal((await c.chamar("GET", `/honorarios/reajustes/${pa.id}/aditivo`)).status, 409);

  const confirmada = await c.confirmar(pa.id);
  assert.equal(confirmada.status, 200, JSON.stringify(confirmada.corpo));
  assert.deepEqual(
    [confirmada.corpo.ja_confirmado, confirmada.corpo.confirmado_por, confirmada.corpo.vigencia, confirmada.corpo.comunicacao_status],
    [false, c.admin.id, vigenciaEsperada(), "enviada"],
  );
  assert.equal(smtp.enviados.length, 1);
  assert.equal(smtp.enviados[0].to.address, "a@example.invalid");
  assert.equal(smtp.enviados[0].attachments[0].content.subarray(0, 5).toString(), "%PDF-");

  const repetida = await c.confirmar(pa.id);
  assert.deepEqual([repetida.status, repetida.corpo.ja_confirmado], [200, true]);
  assert.equal(smtp.enviados.length, 1);
  const [ha] = await c.honorarios();
  assert.deepEqual([ha.valor, ha.data_base], [1551.34, "2027-12-01"]);

  assert.equal((await c.confirmar(pb.id)).status, 200);
  assert.equal((await c.honorarios())[1].valor, 920);
  assert.deepEqual(smtp.enviados[1].attachments, []);
  assert.match((await c.chamar("GET", `/honorarios/reajustes/${pb.id}/aditivo`)).corpo.erro, /contrato/);
  assert.equal((await c.chamar("GET", `/honorarios/reajustes/${pb.id}/aditivo`)).status, 404);

  // Aditivo sai dos dados congelados, mesmo com o cadastro alterado depois.
  await c.chamar("PATCH", `/honorarios/${a.id}`, { contrato: "" });
  const pdf = await c.chamar("GET", `/honorarios/reajustes/${pa.id}/aditivo`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.corpo.subarray(0, 5).toString(), "%PDF-");

  const historico = await c.chamar("GET", `/honorarios/${a.id}/reajustes`, undefined, c.funcionario);
  assert.deepEqual(historico.corpo.map((r) => [r.valor_antigo, r.valor_novo]), [[1480, 1551.34]]);

  // Histórico confirmado é imutável, pela API e pelo banco.
  assert.equal((await c.chamar("PATCH", `/honorarios/reajustes/${pa.id}`, { valor_novo: 1 })).status, 409);
  const direto = await c.banco.from("reajustes_honorarios").update({ valor_novo: 1 }).eq("id", pa.id);
  assert.match(direto.error.message, /reajuste_confirmado/);
  const apagado = await c.banco.from("reajustes_honorarios").delete().eq("id", pa.id);
  assert.match(apagado.error.message, /reajuste_confirmado/);
});

test("#802: confirmação em paralelo e job reajustam e enviam uma única vez", { timeout: 60_000 }, async (t) => {
  const c = await montar(t);
  const a = await c.cadastrar(EMPRESA_A);
  const { propostas } = await c.calcular();
  const { reenviarPendentes } = await import("../src/services/honorarios-comunicacao.service.js");

  const respostas = await Promise.all([1, 2, 3, 4].map(() => c.confirmar(propostas[0].id)));
  assert.deepEqual(respostas.map((r) => r.status), [200, 200, 200, 200]);
  assert.equal(respostas.filter((r) => !r.corpo.ja_confirmado).length, 1);
  await Promise.all([reenviarPendentes(), reenviarPendentes()]);
  assert.equal(smtp.enviados.length, 1);
  const [h] = await c.honorarios();
  assert.deepEqual([h.id, h.valor, h.data_base], [a.id, 1551.34, "2027-12-01"]);
});

test("#802: e-mail pendente é tentado de novo, sem duplicar, e falha visível fora do prazo", { timeout: 60_000 }, async (t) => {
  const c = await montar(t);
  await c.cadastrar(EMPRESA_A);
  await c.cadastrar(EMPRESA_B);
  const { propostas } = await c.calcular();
  const { reenviarPendentes } = await import("../src/services/honorarios-comunicacao.service.js");

  delete process.env.SMTP_HOST;
  const semConfig = await c.confirmar(propostas[0].id);
  assert.equal(semConfig.status, 200);
  assert.deepEqual([semConfig.corpo.comunicacao_status, semConfig.corpo.comunicacao_erro],
    ["pendente", "Envio de e-mail não configurado"]);
  ligarSmtp();
  smtp.falha = "conexão recusada";
  await reenviarPendentes();
  assert.equal((await c.reajustes()).find((r) => r.id === propostas[0].id).comunicacao_status, "pendente");
  smtp.falha = null;
  await Promise.all([reenviarPendentes(), reenviarPendentes()]);
  await reenviarPendentes();
  assert.equal(smtp.enviados.length, 1);
  assert.equal((await c.reajustes()).find((r) => r.id === propostas[0].id).comunicacao_status, "enviada");

  delete process.env.SMTP_HOST;
  await c.confirmar(propostas[1].id);
  ligarSmtp();
  // Um dia depois do limite: faltam menos de 30 dias para a vigência.
  const tarde = new Date(`${vigenciaEsperada()}T15:00:00Z`);
  tarde.setUTCDate(tarde.getUTCDate() - 29);
  await reenviarPendentes({ agora: tarde });
  const atrasado = (await c.reajustes()).find((r) => r.id === propostas[1].id);
  assert.equal(atrasado.comunicacao_status, "falha");
  assert.match(atrasado.comunicacao_erro, /menos de 30 dias/);
  assert.equal(smtp.enviados.length, 1);

  // Envio interrompido no meio não é repetido.
  await c.banco.from("reajustes_honorarios")
    .update({ comunicacao_status: "enviando", envio_iniciado_em: "2026-01-01T00:00:00Z" }).eq("id", propostas[1].id);
  await reenviarPendentes();
  assert.equal((await c.reajustes()).find((r) => r.id === propostas[1].id).comunicacao_status, "falha");
  assert.equal(smtp.enviados.length, 1);
});

test("#802: índice indisponível não gera proposta; fixo e IGP-M; job depois completa", { timeout: 60_000 }, async (t) => {
  const c = await montar(t);
  const ipca = await c.cadastrar(EMPRESA_A);
  const fixo = await c.cadastrar({ ...EMPRESA_B, indice: "FIXO", percentual_fixo: 10, data_base: "2026-12-10" });
  const igpm = await c.cadastrar({ ...EMPRESA_B, documento: "11222333000181", empresa_nome: "Empresa C", indice: "IGPM", valor: 2000 });
  const negativo = await c.cadastrar({
    ...EMPRESA_B, documento: "52998224725", empresa_nome: "Empresa D", indice: "IGPM", data_base: "2026-01-05",
  });
  await c.cadastrar({ ...EMPRESA_B, documento: "11144477735", empresa_nome: "Empresa E futura", data_base: "2099-01-01" });

  fontes.fora = true;
  const semFonte = await c.calcular();
  assert.deepEqual(semFonte.propostas.map((p) => [p.honorario_id, p.valor_novo]), [[fixo.id, 979]]); // 890 x 1,10
  assert.deepEqual(semFonte.aguardando.map((x) => x.honorario_id).sort(), [ipca.id, igpm.id, negativo.id].sort());
  assert.match(semFonte.aguardando[0].motivo, /indisponível/);

  fontes.fora = false;
  const { calcularPropostas } = await import("../src/services/honorarios-calculo.service.js");
  await calcularPropostas(); // o job: todos os escritórios, client de serviço
  const lista = await c.reajustes();
  assert.equal(lista.length, 4);
  assert.deepEqual([da(lista, igpm).percentual, da(lista, igpm).valor_novo], [6.26, 2125.2]); // 2000 x 1,0626
  assert.deepEqual([da(lista, negativo).percentual, da(lista, negativo).valor_novo], [-1.04, 890]);

  // Cadastro alterado depois do cálculo exige recalcular; sem e-mail, nada muda.
  await c.chamar("PATCH", `/honorarios/${ipca.id}`, { valor: 1500 });
  assert.equal((await c.confirmar(da(lista, ipca).id)).status, 409);
  await c.chamar("PATCH", `/honorarios/${fixo.id}`, { email: "" });
  const semEmail = await c.confirmar(da(lista, fixo).id);
  assert.equal(semEmail.status, 422);
  assert.match(semEmail.corpo.erro, /e-mail/);
  assert.equal((await c.honorarios()).find((h) => h.id === fixo.id).valor, 890);
  assert.equal((await c.reajustes()).find((r) => r.id === da(lista, fixo).id).confirmado_em, null);

  // Mudar a data-base descarta a proposta aberta da data anterior.
  await c.chamar("PATCH", `/honorarios/${igpm.id}`, { data_base: "2027-12-01" });
  assert.equal(da(await c.reajustes(), igpm), undefined);
  assert.equal(smtp.enviados.length, 0);
});

test("#802: perfis, validação e isolamento entre escritórios (API e RLS)", { timeout: 60_000 }, async (t) => {
  const c = await montar(t);
  const a = await c.cadastrar(EMPRESA_A);
  const { propostas } = await c.calcular();
  const id = propostas[0].id;

  assert.equal((await c.chamar("POST", "/honorarios", EMPRESA_A)).status, 409);
  for (const ruim of [
    { documento: "123" }, { valor: -1 }, { valor: 10.005 }, { valor: "10" }, { data_base: "2026-02-30" },
    { indice: "SELIC" }, { indice: "FIXO" }, { percentual_fixo: 5 }, { email: "a@b.com\nx" }, { empresa_nome: "a\nb" },
  ]) {
    assert.equal((await c.chamar("POST", "/honorarios", { ...EMPRESA_B, ...ruim })).status, 400, JSON.stringify(ruim));
  }

  const f = c.funcionario;
  assert.equal((await c.chamar("GET", "/honorarios", undefined, f)).corpo.length, 1);
  assert.equal((await c.chamar("GET", "/honorarios/reajustes", undefined, f)).corpo.length, 1);
  assert.equal((await c.chamar("POST", `/honorarios/reajustes/${id}/confirmar`, {}, f)).status, 403);

  const x = c.intruso;
  assert.deepEqual((await c.chamar("GET", "/honorarios", undefined, x)).corpo, []);
  assert.deepEqual((await c.chamar("GET", "/honorarios/reajustes", undefined, x)).corpo, []);
  for (const [metodo, rota, corpo] of [
    ["GET", `/honorarios?clienteId=${c.escritorio.id}`],
    ["POST", "/honorarios", { ...EMPRESA_B, cliente_id: c.escritorio.id }],
    ["POST", "/honorarios/reajustes/calcular", { cliente_id: c.escritorio.id }],
    ["PATCH", `/honorarios/${a.id}`, { valor: 1 }],
    ["GET", `/honorarios/${a.id}/reajustes`],
    ["PATCH", `/honorarios/reajustes/${id}`, { valor_novo: 1 }],
    ["POST", `/honorarios/reajustes/${id}/confirmar`, {}],
    ["GET", `/honorarios/reajustes/${id}/aditivo`],
  ]) {
    assert.equal((await c.chamar(metodo, rota, corpo, x)).status, 404, `${metodo} ${rota}`);
  }
  const daEfficience = await c.chamar("GET", `/honorarios?clienteId=${c.escritorio.id}`, undefined, c.efficience);
  assert.equal(daEfficience.corpo.length, 1);
  assert.equal((await c.chamar("GET", "/honorarios", undefined, c.efficience)).status, 400);

  // RLS direto no banco, com o token de cada usuário.
  const { criarDbDoUsuario } = await import("../src/config/db-usuario.js");
  const dbIntruso = criarDbDoUsuario(x);
  const dbFuncionario = criarDbDoUsuario(f);
  for (const tabela of ["honorarios", "reajustes_honorarios"]) {
    assert.deepEqual((await dbIntruso.from(tabela).select("id")).data, []);
    assert.equal((await dbFuncionario.from(tabela).select("id")).data.length, 1);
  }
  const novo = { cliente_id: c.escritorio.id, empresa_nome: "x", documento: "1", valor: 1, data_base: "2026-01-01", indice: "IPCA" };
  assert.ok((await dbIntruso.from("honorarios").insert(novo)).error);
  assert.ok((await dbFuncionario.from("honorarios").insert(novo)).error);
  assert.deepEqual((await dbFuncionario.from("honorarios").update({ valor: 1 }).eq("id", a.id).select()).data, []);
  for (const db of [dbIntruso, dbFuncionario]) {
    assert.equal((await db.rpc("confirmar_reajuste_honorario", { p_reajuste: id })).data, "nao_encontrado");
  }
  const anonimo = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY, { auth: { persistSession: false } });
  assert.match((await anonimo.rpc("confirmar_reajuste_honorario", { p_reajuste: id })).error.message, /permission denied/);
  assert.equal((await c.honorarios())[0].valor, 1480);
});
