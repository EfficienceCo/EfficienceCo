// Roda só com o banco descartável: `npm test` na raiz (ou `npm test -- balancete`).
import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { criarCenarioBanco, resetarBanco, lerTabela } from "./helpers/banco.js";
import { iniciarApiTeste } from "./helpers/http.js";
import { comStorageDescartavel } from "./helpers/servicos-externos.js";
import { PERFIS } from "../src/config/perfis.js";
import { CONTAS, LANCAMENTOS, ESPERADO_NOVEMBRO, TOTAIS_NOVEMBRO } from "./fixtures/balancete/conta-manual.js";

beforeEach(resetarBanco);
afterEach(resetarBanco);

async function montar(t) {
  const cenario = criarCenarioBanco();
  const cliente = await cenario.criarCliente();
  const outroCliente = await cenario.criarCliente();
  const usuario = await cenario.criarUsuario({ clienteId: cliente.id, perfil: PERFIS.FUNCIONARIO });
  const admin = await cenario.criarUsuario({ clienteId: cliente.id });
  const intruso = await cenario.criarUsuario({ clienteId: outroCliente.id });
  const api = await iniciarApiTeste();
  t.after(() => api.fechar());
  const chamar = (rota, opcoes = {}) => api.requisitar(rota, { usuario, ...opcoes });
  const post = (rota, corpo, quem = usuario) => api.requisitar(rota, { usuario: quem, metodo: "POST", corpo });

  assert.equal((await post("/plano-contas/padrao", { cliente_id: cliente.id })).status, 201);
  assert.equal((await post("/plano-contas/padrao", { cliente_id: cliente.id })).status, 201);
  const contas = (await chamar("/plano-contas")).corpo;
  assert.equal(contas.length, 318);
  const id = Object.fromEntries(Object.entries(CONTAS).map(([k, codigo]) => [k, contas.find((c) => c.codigo === codigo).id]));
  return { cenario, cliente, outroCliente, usuario, admin, intruso, chamar, post, id };
}

const lancar = ({ post, cliente, id }, [data_lancamento, debito, credito, valor]) =>
  post("/lancamentos-contabeis", {
    cliente_id: cliente.id, data_lancamento, valor, tipo: "debito", descricao: "Sintético #800",
    conta_debito_id: id[debito], conta_credito_id: id[credito],
  });

test("#800: fecha a competência, arquiva o PDF e protege contra alteração silenciosa", { timeout: 60_000 }, (t) => comStorageDescartavel(async () => {
  const c = await montar(t);
  const criados = [];
  for (const linha of LANCAMENTOS) {
    const resposta = await lancar(c, linha);
    assert.equal(resposta.status, 201, JSON.stringify(resposta.corpo));
    criados.push(resposta.corpo);
  }

  const gerado = await c.post("/balancetes", { cliente_id: c.cliente.id, mes: 11, ano: 2026 });
  assert.equal(gerado.status, 201, JSON.stringify(gerado.corpo));
  assert.deepEqual(gerado.corpo.totais, TOTAIS_NOVEMBRO);
  for (const [apelido, esperado] of Object.entries(ESPERADO_NOVEMBRO)) {
    const l = gerado.corpo.linhas.find((linha) => linha.codigo === CONTAS[apelido]);
    assert.deepEqual(
      [l.saldo_anterior, l.debitos, l.creditos, l.saldo_atual, l.variacao_percentual, l.destaque], esperado, apelido,
    );
  }
  const { data: pdf, error } = await c.cenario.banco.storage.from("balancetes").download(gerado.corpo.pdf_path);
  assert.equal(error, null, error?.message);
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), "%PDF-");
  assert.equal((await c.post("/balancetes", { cliente_id: c.cliente.id, mes: 11, ano: 2026 })).status, 409);

  // Competência fechada: não entra, não muda e não sai lançamento até o fim de novembro.
  assert.equal((await lancar(c, ["2026-10-30", "caixa", "banco", 1])).status, 409);
  const rota = `/lancamentos-contabeis/${criados[0].id}`;
  assert.equal((await c.chamar(rota, { metodo: "PATCH", corpo: { valor: 1 } })).status, 409);
  assert.equal((await c.chamar(rota, { metodo: "DELETE" })).status, 409);
  assert.equal((await lancar(c, ["2026-12-01", "caixa", "banco", 1])).status, 201);
  // A conciliação continua podendo marcar o lançamento.
  const marcado = await c.cenario.banco.from("lancamentos_contabeis").update({ conciliado: true }).eq("id", criados[0].id);
  assert.equal(marcado.error, null, marcado.error?.message);

  // Reabrir é explícito, de admin, com motivo, e fica registrado.
  const reabrir = `/balancetes/${gerado.corpo.id}/reabrir`;
  assert.equal((await c.post(reabrir, { motivo: "ajuste" })).status, 403);
  assert.equal((await c.post(reabrir, {}, c.admin)).status, 400);
  const reaberto = await c.post(reabrir, { motivo: "Nota lançada errada" }, c.admin);
  assert.equal(reaberto.status, 200, JSON.stringify(reaberto.corpo));
  assert.equal(reaberto.corpo.reaberto_por, c.admin.id);
  assert.equal((await lancar(c, ["2026-10-30", "caixa", "banco", 1])).status, 201);
  assert.equal((await c.post("/balancetes", { cliente_id: c.cliente.id, mes: 11, ano: 2026 })).status, 201);
  assert.equal((await lerTabela(c.cenario.banco, "balancetes")).length, 2);
}));

test("#800: lançamento sem conta impede o fechamento; conciliado pode ser classificado", { timeout: 60_000 }, (t) => comStorageDescartavel(async () => {
  const c = await montar(t);
  const solto = await c.post("/lancamentos-contabeis", {
    cliente_id: c.cliente.id, data_lancamento: "2026-10-05", valor: 10, tipo: "credito", descricao: "Antigo",
  });
  assert.equal(solto.status, 201);
  const recusado = await c.post("/balancetes", { cliente_id: c.cliente.id, mes: 10, ano: 2026 });
  assert.equal(recusado.status, 422);
  assert.deepEqual(recusado.corpo.lancamentos_sem_conta, [solto.corpo.id]);
  assert.deepEqual(await lerTabela(c.cenario.banco, "balancetes"), []);

  await c.cenario.banco.from("lancamentos_contabeis").update({ conciliado: true }).eq("id", solto.corpo.id);
  const rota = `/lancamentos-contabeis/${solto.corpo.id}`;
  const contas = { conta_debito_id: c.id.banco, conta_credito_id: c.id.receita };
  assert.equal((await c.chamar(rota, { metodo: "PATCH", corpo: { ...contas, valor: 1 } })).status, 409);
  assert.equal((await c.chamar(rota, { metodo: "PATCH", corpo: contas })).status, 200);
  assert.equal((await c.post("/balancetes", { cliente_id: c.cliente.id, mes: 10, ano: 2026 })).status, 201);
}));

test("#800: outro cliente não vê nem usa plano, lançamento ou balancete", { timeout: 60_000 }, (t) => comStorageDescartavel(async () => {
  const c = await montar(t);
  assert.equal((await lancar(c, LANCAMENTOS[0])).status, 201);
  const { corpo: balancete } = await c.post("/balancetes", { cliente_id: c.cliente.id, mes: 10, ano: 2026 });

  const como = { usuario: c.intruso };
  assert.deepEqual((await c.chamar("/plano-contas", como)).corpo, []);
  assert.deepEqual((await c.chamar("/balancetes", como)).corpo, []);
  assert.equal((await c.chamar(`/plano-contas?clienteId=${c.cliente.id}`, como)).status, 404);
  assert.equal((await c.chamar(`/balancetes/${balancete.id}`, como)).status, 404);
  assert.equal((await c.chamar(`/balancetes/${balancete.id}/pdf`, como)).status, 404);
  assert.equal((await c.post("/balancetes", { cliente_id: c.cliente.id, mes: 11, ano: 2026 }, c.intruso)).status, 404);
  const comContaAlheia = await c.post("/lancamentos-contabeis", {
    cliente_id: c.outroCliente.id, data_lancamento: "2026-10-05", valor: 1, tipo: "debito", descricao: "x",
    conta_debito_id: c.id.banco, conta_credito_id: c.id.capital,
  }, c.intruso);
  assert.equal(comContaAlheia.status, 422);
}));
