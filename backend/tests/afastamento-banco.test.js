// #799 — atestado → conferência → afastamento → S-2230 → retorno, no banco descartável.
// Roda com `npm test` na raiz (ou `npm test -- afastamento`). Pessoas, documentos e datas fictícios.
import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { criarCenarioBanco, resetarBanco, lerTabela } from "./helpers/banco.js";
import { iniciarApiTeste } from "./helpers/http.js";
import { criarLicenca, cabecalhoLicenca } from "./helpers/licenca-agente.js";
import { comStorageDescartavel } from "./helpers/servicos-externos.js";
import { PERFIS } from "../src/config/perfis.js";
import { varrerRetornosDeAfastamento } from "../src/services/retorno-alertas.service.js";

beforeEach(resetarBanco);
afterEach(resetarBanco);

const VINCULO = { empregador: { tpInsc: 1, nrInsc: "11222333" }, matricula: "FICT-001", tpRegTrab: 1 };
const NOME = "Joana Fictícia da Silva";
const OPCOES = { timeout: 60_000 };
let sequencia = 0;

function formulario(campos = {}, conteudo = `%PDF-1.4 ficticio ${++sequencia}`) {
  const form = new FormData();
  form.append("arquivo", new Blob([conteudo]), "atestado.pdf");
  for (const [campo, valor] of Object.entries(campos)) form.append(campo, String(valor));
  return form;
}

const comCenario = (executar) => (t) => comStorageDescartavel(async () => {
  const cenario = criarCenarioBanco();
  const cliente = await cenario.criarCliente();
  const outroCliente = await cenario.criarCliente();
  const { error } = await cenario.banco.from("clientes").update({ esocial_configurado: true }).eq("id", cliente.id);
  assert.equal(error, null, error?.message);
  const criar = (clienteId, perfil) => cenario.criarUsuario({ clienteId, perfil });
  const usuario = await criar(cliente.id, PERFIS.FUNCIONARIO);
  const admin = await criar(cliente.id, PERFIS.ADMIN_CLIENTE);
  const intruso = await criar(outroCliente.id, PERFIS.ADMIN_CLIENTE);
  const joana = await cenario.criarFuncionario({ clienteId: cliente.id, nome: NOME });
  const token = await criarLicenca(cenario.banco, cliente.id);
  const api = await iniciarApiTeste();
  t.after(() => api.fechar());

  const get = (rota, quem = usuario) => api.requisitar(rota, { usuario: quem });
  const post = (rota, corpo, quem = usuario) => api.requisitar(rota, { usuario: quem, metodo: "POST", corpo });
  const enviar = (campos, conteudo) => api.requisitar("/atestados/agente", {
    metodo: "POST", cabecalhos: cabecalhoLicenca(token), formulario: formulario(campos, conteudo),
  });
  // Recebe e confirma um atestado; devolve a resposta da confirmação.
  const afastar = async (data_inicio, dias, extra = {}) => {
    const { corpo } = await enviar({});
    return post(`/atestados/${corpo.id}/confirmar`, {
      funcionario_id: joana.id, data_inicio, dias, acidente_trabalho: false, ...extra,
    });
  };
  const prazos = (afastamento) => Object.fromEntries(afastamento.pendencias.map((p) => [p.tipo, p.prazo]));
  const moverEvento = async (id, status) => {
    const { error } = await cenario.banco.from("eventos_esocial").update({ status }).eq("id", id);
    assert.equal(error, null, error?.message);
  };
  await executar({
    cenario, token, banco: cenario.banco, cliente, outroCliente, usuario, admin, intruso, joana, api,
    get, post, enviar, afastar, prazos, moverEvento,
  });
});

const ok = (resposta, status = 200) => {
  assert.equal(resposta.status, status, JSON.stringify(resposta.corpo));
  return resposta.corpo;
};

test("#799: o agente registra a leitura como sugestão e nada acontece até a conferência", OPCOES, comCenario(async (c) => {
  const criado = ok(await c.enviar({
    nome: "JOANA FICTICIA DA SILVA", data_inicio: "2026-11-02", dias: "5", empresa_pasta: "Padaria Modelo",
    arquivo_nome: "20261102_atestado_joana_5dias.pdf",
  }), 201);
  assert.deepEqual([criado.status, criado.repetido], ["a_conferir", false]);

  const lido = ok(await c.get(`/atestados/${criado.id}`));
  assert.equal(lido.funcionario_sugerido_id, c.joana.id);
  assert.deepEqual([lido.data_inicio_lida, lido.dias_lidos, lido.empresa_pasta, lido.incertezas], ["2026-11-02", 5, "Padaria Modelo", []]);
  assert.deepEqual([lido.data_inicio, lido.dias, lido.afastamento_id], [null, null, null]);
  assert.equal("arquivo_path" in lido, false);
  assert.deepEqual(await lerTabela(c.banco, "afastamentos"), []);

  // Arquivo privado: só por link temporário, e o link abre o mesmo conteúdo.
  const { url, expira_em_segundos } = ok(await c.get(`/atestados/${criado.id}/arquivo`));
  assert.equal(expira_em_segundos, 300);
  assert.match(await (await fetch(url)).text(), /^%PDF-1\.4 ficticio/);

  // O caminho no storage não identifica a pessoa.
  const [{ arquivo_path }] = await lerTabela(c.banco, "atestados");
  assert.equal(arquivo_path, `clientes/${c.cliente.id}/${criado.id}.pdf`);
}));

test("#799: campo ausente ou impossível fica vazio e marcado; reenvio não duplica; formato é conferido", OPCOES, comCenario(async (c) => {
  const conteudo = "%PDF-1.4 mesmo arquivo";
  const criado = ok(await c.enviar({ nome: "Pessoa Desconhecida", data_inicio: "2026-02-31", dias: "0", incertezas: "empresa,<x>" }, conteudo), 201);
  const lido = ok(await c.get(`/atestados/${criado.id}`));
  assert.deepEqual([lido.data_inicio_lida, lido.dias_lidos, lido.funcionario_sugerido_id], [null, null, null]);
  assert.deepEqual([...lido.incertezas].sort(), ["data_inicio", "dias", "empresa", "funcionario"]);

  const denovo = ok(await c.enviar({}, conteudo));
  assert.deepEqual([denovo.id, denovo.repetido], [criado.id, true]);
  const simultaneos = await Promise.all([1, 2, 3].map(() => c.enviar({}, "%PDF-1.4 simultaneo")));
  assert.equal(new Set(simultaneos.map((r) => r.corpo.id)).size, 1, JSON.stringify(simultaneos.map((r) => r.corpo)));
  assert.equal((await lerTabela(c.banco, "atestados")).length, 2);
  const { data: arquivos } = await c.banco.storage.from("atestados").list(`clientes/${c.cliente.id}`);
  assert.equal(arquivos.length, 2, "envio repetido não deixa arquivo órfão");

  ok(await c.enviar({}, "MZ executavel"), 400);
  ok(await c.enviar({}, `%PDF-${"x".repeat(10 * 1024 * 1024)}`), 400);
  ok(await c.api.requisitar("/atestados/agente", { metodo: "POST", formulario: formulario() }), 401);
}));

test("#799: homônimo ou CPF em dois vínculos ativos não gera sugestão", OPCOES, comCenario(async (c) => {
  const { error } = await c.banco.from("funcionarios").insert({
    cliente_id: c.cliente.id, nome: NOME, cpf: "12345678909", data_admissao: "2026-02-02", categoria: "101", salario: 2000,
  });
  assert.equal(error, null, error?.message);
  for (const campos of [{ nome: NOME }, { cpf: "123.456.789-09" }]) {
    const { id } = ok(await c.enviar({ ...campos, data_inicio: "2026-11-02", dias: 3 }), 201);
    const lido = ok(await c.get(`/atestados/${id}`));
    assert.equal(lido.funcionario_sugerido_id, null);
    assert.ok(lido.incertezas.includes("funcionario"));
  }
}));

test("#799: até 15 dias a empresa paga tudo e não há S-2230", OPCOES, comCenario(async (c) => {
  const a = ok(await c.afastar("2026-11-02", 5));
  assert.deepEqual([a.data_fim, a.retorno, a.dias_empresa, a.dias_inss, a.inicio_inss, a.pendencias],
    ["2026-11-06", "2026-11-07", 5, 0, null, []]);
  assert.equal(ok(await c.afastar("2026-06-01", 15)).dias_inss, 0);
}));

test("#799: 3 + 10 + 3 dias da mesma doença somam 16 e obrigam os três afastamentos", OPCOES, comCenario(async (c) => {
  const a = ok(await c.afastar("2026-10-01", 3));
  const semResposta = ok(await c.afastar("2026-10-10", 10), 422);
  assert.equal(semResposta.codigo, "MESMA_DOENCA_NAO_INFORMADA");
  assert.deepEqual(semResposta.candidatos, [{ id: a.id, data_inicio: "2026-10-01", data_fim: "2026-10-03", dias: 3 }]);
  assert.equal((await lerTabela(c.banco, "afastamentos")).length, 1, "recusa não grava nada");

  const b = ok(await c.afastar("2026-10-10", 10, { anterior_id: a.id }));
  assert.deepEqual(b.pendencias, []);
  const d = ok(await c.afastar("2026-10-26", 3, { anterior_id: b.id }));
  assert.deepEqual([d.dias_anteriores, d.dias_empresa, d.dias_inss, d.inicio_inss], [13, 2, 1, "2026-10-28"]);
  const todos = ok(await c.get(`/afastamentos?funcionarioId=${c.joana.id}`)).reverse();
  assert.deepEqual(todos.map((x) => c.prazos(x)), [
    { s2230_completo: "2026-10-28" },
    { s2230_completo: "2026-10-28" },
    { s2230_completo: "2026-10-28", pericia: "2026-10-28" },
  ]);

  // Os anteriores também geram o próprio S-2230: "N" no primeiro e "S" nos seguintes.
  for (const [x, mesmoMotivo] of [[a, false], [b, true], [d, true]]) {
    ok(await c.post(`/afastamentos/${x.id}/s2230`, { tipo: "completo", vinculo: VINCULO }, c.admin), 201);
    const gerado = (await lerTabela(c.banco, "eventos_esocial", "criado_em")).at(-1).dados_formulario.afastamento;
    assert.deepEqual(gerado, { dataInicio: x.data_inicio, dataFim: x.data_fim, motivo: "03", mesmoMotivo });
  }
}));

test("#799: apontar o mais antigo de uma sequência soma também o do meio", OPCOES, comCenario(async (c) => {
  const a = ok(await c.afastar("2026-10-01", 10));
  const b = ok(await c.afastar("2026-10-20", 5, { anterior_id: a.id }));
  const d = ok(await c.afastar("2026-11-05", 5, { anterior_id: a.id }));
  assert.deepEqual([d.anterior_id, d.dias_anteriores, d.dias_empresa, d.dias_inss], [b.id, 15, 0, 5]);
  assert.equal(c.prazos(d).s2230_completo, "2026-11-05");
}));

test("#799: doença diferente não soma, mesmo dentro de 60 dias", OPCOES, comCenario(async (c) => {
  ok(await c.afastar("2026-10-01", 10));
  const b = ok(await c.afastar("2026-10-20", 10, { anterior_id: null }));
  assert.deepEqual([b.dias_empresa, b.dias_inss, b.pendencias], [10, 0, []]);
}));

test("#799: 20 dias geram S-2230 de início e, no retorno, de término", OPCOES, comCenario(async (c) => {
  const a = ok(await c.afastar("2026-11-02", 20));
  assert.deepEqual([a.dias_empresa, a.dias_inss, a.inicio_inss], [15, 5, "2026-11-17"]);
  assert.equal(c.prazos(a).s2230_inicio, "2026-11-17");
  assert.ok(c.prazos(a).pericia);
  const rota = `/afastamentos/${a.id}/s2230`;

  // Só admin; sem S-2200 aprovado, a API diz o que falta em vez de inventar.
  ok(await c.post(rota, { tipo: "inicio", vinculo: VINCULO }), 403);
  const falta = ok(await c.post(rota, { tipo: "inicio" }, c.admin), 422);
  assert.deepEqual(falta.faltando, ["empregador.tpInsc", "empregador.nrInsc", "matricula"]);

  // Clique duplo: um rascunho só.
  const cliques = await Promise.all([1, 2].map(() => c.post(rota, { tipo: "inicio", vinculo: VINCULO }, c.admin)));
  assert.deepEqual(cliques.map((r) => r.status).sort(), [201, 409], JSON.stringify(cliques.map((r) => r.corpo)));
  const eventos = await lerTabela(c.banco, "eventos_esocial");
  assert.equal(eventos.length, 1);
  assert.equal(eventos[0].tipo_evento, "S-2230");
  assert.deepEqual(eventos[0].dados_formulario.afastamento, { dataInicio: "2026-11-02", motivo: "03", mesmoMotivo: false });

  const retorno = ok(await c.post(`/afastamentos/${a.id}/retorno`, { ultimo_dia: "2026-11-18" }));
  assert.deepEqual([retorno.data_fim, retorno.dias_inss], ["2026-11-18", 2]);
  assert.equal(c.prazos(retorno).s2230_termino, "2026-12-15");
  ok(await c.post(rota, { tipo: "termino", vinculo: VINCULO }, c.admin), 201);
  const fim = (await lerTabela(c.banco, "eventos_esocial")).find((e) => e.id !== eventos[0].id);
  assert.deepEqual(fim.dados_formulario.afastamento, { dataFim: "2026-11-18" });
  ok(await c.post(`/afastamentos/${a.id}/retorno`, { ultimo_dia: "2026-11-18" }), 409);
}));

test("#799: S-2230 usa matrícula e empregador do S-2200 aprovado e volta a poder ser gerado se rejeitado", OPCOES, comCenario(async (c) => {
  const { error } = await c.banco.from("eventos_esocial").insert({
    cliente_id: c.cliente.id, funcionario_id: c.joana.id, tipo_evento: "S-2200", status: "aprovado",
    dados_formulario: { dadosAdmissao: VINCULO },
  });
  assert.equal(error, null, error?.message);
  const a = ok(await c.afastar("2026-11-02", 20));
  const rota = `/afastamentos/${a.id}/s2230`;
  const primeiro = ok(await c.post(rota, { tipo: "inicio" }, c.admin), 201);
  const { data: gravado } = await c.banco.from("eventos_esocial").select("dados_formulario").eq("id", primeiro.id).single();
  assert.equal(gravado.dados_formulario.matricula, "FICT-001");

  ok(await c.post(rota, { tipo: "inicio" }, c.admin), 409);
  await c.moverEvento(primeiro.id, "rejeitado");
  const segundo = ok(await c.post(rota, { tipo: "inicio" }, c.admin), 201);
  assert.notEqual(segundo.id, primeiro.id);
}));

test("#799: prorrogação estende o mesmo afastamento e muda a pendência", OPCOES, comCenario(async (c) => {
  const a = ok(await c.afastar("2026-11-02", 10));
  const b = ok(await c.afastar("2026-11-12", 10, { anterior_id: a.id }));
  assert.deepEqual([b.id, b.data_fim, b.dias, b.dias_inss], [a.id, "2026-11-21", 20, 5]);
  assert.ok(c.prazos(b).s2230_inicio);
  // Volta antes: 15 dias ou menos deixa de ser devido.
  const r = ok(await c.post(`/afastamentos/${a.id}/retorno`, { ultimo_dia: "2026-11-14" }));
  assert.deepEqual([r.dias_inss, r.pendencias], [0, []]);
}));

test("#799: período cruzado, fora de ordem, sem vínculo e acidente são recusados sem gravar", OPCOES, comCenario(async (c) => {
  const a = ok(await c.afastar("2026-11-02", 5));
  ok(await c.afastar("2026-11-04", 5, { anterior_id: null }), 409);
  assert.equal(ok(await c.afastar("2026-10-20", 3), 409).codigo, "FORA_DE_ORDEM");
  ok(await c.afastar("2025-12-01", 3), 422);
  assert.equal(ok(await c.afastar("2026-05-01", 3, { acidente_trabalho: true }), 422).codigo, "ACIDENTE_TRABALHO");
  for (const ruim of [{ dias: 0 }, { dias: "3" }, { data_inicio: "2026-02-31" }, { acidente_trabalho: undefined }, { funcionario_id: "x" }]) {
    ok(await c.afastar("2026-05-01", 3, ruim), 400);
  }
  assert.deepEqual((await lerTabela(c.banco, "afastamentos")).map((x) => x.id), [a.id]);
}));

test("#799: dois confirmam o mesmo atestado ao mesmo tempo e só um vale", OPCOES, comCenario(async (c) => {
  const { id } = ok(await c.enviar({}), 201);
  const corpo = { funcionario_id: c.joana.id, data_inicio: "2026-11-02", dias: 5, acidente_trabalho: false };
  const respostas = await Promise.all([1, 2].map(() => c.post(`/atestados/${id}/confirmar`, corpo)));
  assert.deepEqual(respostas.map((r) => r.status).sort(), [200, 409], JSON.stringify(respostas.map((r) => r.corpo)));
  assert.equal((await lerTabela(c.banco, "afastamentos")).length, 1);
  ok(await c.post(`/atestados/${id}/descartar`, {}), 409);

  const outro = ok(await c.enviar({}), 201);
  const descartado = ok(await c.post(`/atestados/${outro.id}/descartar`, { motivo: "Cópia repetida" }));
  assert.deepEqual([descartado.status, descartado.motivo_descarte, descartado.conferido_por], ["descartado", "Cópia repetida", c.usuario.id]);
  assert.equal(ok(await c.get("/atestados?status=descartado")).total, 1);
}));

test("#799: cancelar devolve o atestado para conferência, apaga rascunho e respeita evento aprovado", OPCOES, comCenario(async (c) => {
  const a = ok(await c.afastar("2026-11-02", 20));
  const evento = ok(await c.post(`/afastamentos/${a.id}/s2230`, { tipo: "inicio", vinculo: VINCULO }, c.admin), 201);
  ok(await c.post(`/afastamentos/${a.id}/cancelar`, {}), 403);
  await c.moverEvento(evento.id, "aprovado");
  ok(await c.post(`/afastamentos/${a.id}/cancelar`, {}, c.admin), 409);
  assert.equal((await lerTabela(c.banco, "afastamentos")).length, 1);
  await c.moverEvento(evento.id, "rascunho");
  ok(await c.post(`/afastamentos/${a.id}/cancelar`, {}, c.admin));
  assert.deepEqual(await lerTabela(c.banco, "afastamentos"), []);
  assert.deepEqual(await lerTabela(c.banco, "afastamento_pendencias"), []);
  assert.deepEqual(await lerTabela(c.banco, "eventos_esocial"), []);
  const [atestado] = await lerTabela(c.banco, "atestados");
  assert.deepEqual([atestado.status, atestado.dias, atestado.conferido_por], ["a_conferir", null, null]);
}));

test("#799: outro escritório recebe 404 em tudo e não vê nada na lista", OPCOES, comCenario(async (c) => {
  const { id } = ok(await c.enviar({}), 201);
  const a = ok(await c.afastar("2026-11-02", 20));
  const corpo = { funcionario_id: c.joana.id, data_inicio: "2026-11-02", dias: 5, acidente_trabalho: false };
  for (const [metodo, rota, dados] of [
    ["GET", `/atestados/${id}`], ["GET", `/atestados/${id}/arquivo`],
    ["POST", `/atestados/${id}/confirmar`, corpo], ["POST", `/atestados/${id}/descartar`, {}],
    ["GET", `/afastamentos/${a.id}`], ["POST", `/afastamentos/${a.id}/retorno`, { ultimo_dia: "2026-11-03" }],
    ["POST", `/afastamentos/${a.id}/pericia/concluir`, {}], ["POST", `/afastamentos/${a.id}/cancelar`, {}],
    ["POST", `/afastamentos/${a.id}/s2230`, { tipo: "inicio", vinculo: VINCULO }],
  ]) {
    const r = await c.api.requisitar(rota, { usuario: c.intruso, metodo, corpo: dados });
    assert.equal(r.status, 404, `${metodo} ${rota}: ${JSON.stringify(r.corpo)}`);
  }
  assert.equal(ok(await c.get(`/atestados?clienteId=${c.cliente.id}`, c.intruso)).total, 0);
  assert.deepEqual(ok(await c.get(`/afastamentos?clienteId=${c.cliente.id}`, c.intruso)), []);

  // Funcionário de outro escritório não entra num atestado deste.
  const alheio = await c.cenario.criarFuncionario({ clienteId: c.outroCliente.id });
  ok(await c.post(`/atestados/${id}/confirmar`, { ...corpo, funcionario_id: alheio.id }), 404);
}));

test("#799: a consulta da folha separa os dias por mês e não altera a folha", OPCOES, comCenario(async (c) => {
  const { data: folha, error } = await c.banco.from("processamentos_folha").insert({
    cliente_id: c.cliente.id, mes_referencia: "2026-11-01", status: "concluido", arquivo_origem_path: "sintetico.xlsx",
  }).select("*").single();
  assert.equal(error, null, error?.message);
  const a = ok(await c.afastar("2026-10-25", 20));
  const nov = ok(await c.get("/afastamentos/folha?mes=11&ano=2026"));
  assert.equal(nov.dias_do_mes, 30);
  assert.deepEqual(nov.afastamentos.map((x) => [x.afastamento_id, x.cpf, x.dias_empresa, x.dias_inss, x.posterior_a_folha]),
    [[a.id, "12345678909", 8, 5, true]]);
  const out = ok(await c.get("/afastamentos/folha?mes=10&ano=2026"));
  assert.deepEqual(out.afastamentos.map((x) => [x.dias_empresa, x.dias_inss, x.posterior_a_folha]), [[7, 0, false]]);
  assert.deepEqual(ok(await c.get("/afastamentos/folha?mes=12&ano=2026")).afastamentos, []);
  ok(await c.get("/afastamentos/folha?mes=13&ano=2026"), 400);
  assert.deepEqual(await lerTabela(c.banco, "processamentos_folha"), [folha]);
}));

test("#799: avisa uma vez no último dia, avisa de novo se prorrogar e não cita saúde", OPCOES, comCenario(async (c) => {
  const a = ok(await c.afastar("2026-11-02", 5)); // até 06/11
  const varrer = (dia, extra) => varrerRetornosDeAfastamento({ agora: new Date(`${dia}T06:20:00Z`), ...extra });
  const mensagens = async () => (await lerTabela(c.banco, "notificacoes", "criado_em")).map((n) => n.mensagem);

  assert.deepEqual(await varrer("2026-11-05"), { alertados: 0, erros: 0 });
  // Falha ao avisar devolve o claim: a próxima varredura tenta de novo.
  assert.deepEqual(await varrer("2026-11-06", { criarNotificacao: async () => ({ message: "x" }) }), { alertados: 0, erros: 1 });
  const juntas = await Promise.all([varrer("2026-11-06"), varrer("2026-11-06")]);
  assert.equal(juntas[0].alertados + juntas[1].alertados, 1);
  assert.deepEqual(await varrer("2026-11-07"), { alertados: 0, erros: 0 });
  assert.deepEqual(await mensagens(), [`${NOME} volta ao trabalho amanhã (07/11/2026): confirmar ou prorrogar.`]);
  assert.equal((await lerTabela(c.banco, "notificacoes"))[0].tipo, "retorno_afastamento");

  ok(await c.afastar("2026-11-07", 3, { anterior_id: a.id })); // até 09/11
  assert.equal((await varrer("2026-11-10")).alertados, 1, "servidor parado na véspera avisa depois");
  assert.match((await mensagens())[1], /tinha retorno previsto|volta ao trabalho hoje/);
  ok(await c.post(`/afastamentos/${a.id}/retorno`, { ultimo_dia: "2026-11-09" }));
  ok(await c.afastar("2026-02-02", 3));
  assert.equal((await varrer("2026-11-11")).alertados, 0, "retorno confirmado e afastamento antigo não avisam");
}));

test("#799: perícia concluída não reabre; categoria sem a regra dos 15 dias só avisa", OPCOES, comCenario(async (c) => {
  const a = ok(await c.afastar("2026-11-02", 20));
  const feita = ok(await c.post(`/afastamentos/${a.id}/pericia/concluir`));
  assert.equal(feita.pendencias.find((p) => p.tipo === "pericia").status, "concluida");
  ok(await c.post(`/afastamentos/${a.id}/pericia/concluir`), 409);
  const maior = ok(await c.afastar("2026-11-22", 5, { anterior_id: a.id }));
  assert.equal(maior.pendencias.find((p) => p.tipo === "pericia").status, "concluida");

  const { error } = await c.banco.from("funcionarios").update({ categoria: "721" }).eq("id", c.joana.id);
  assert.equal(error, null, error?.message);
  const lido = ok(await c.get(`/afastamentos/${a.id}`));
  assert.deepEqual([lido.regra_15_dias, "dias_inss" in lido], [false, false]);
  assert.match(lido.aviso, /721/);
}));

// PDF mínimo com texto de verdade, para o agente ler sem OCR.
function pdfComTexto(linhas) {
  const texto = linhas.map((l) => `(${l.replace(/[()\\]/g, "\\$&")}) Tj T*`).join(" ");
  const fluxo = `BT /F1 11 Tf 14 TL 40 780 Td ${texto} ET`;
  const objetos = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${Buffer.byteLength(fluxo, "latin1")} >>\nstream\n${fluxo}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ];
  let pdf = "%PDF-1.4\n";
  const posicoes = objetos.map((objeto, i) => {
    const posicao = pdf.length;
    pdf += `${i + 1} 0 obj\n${objeto}\nendobj\n`;
    return `${String(posicao).padStart(10, "0")} 00000 n \n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 6\n0000000000 65535 f \n${posicoes.join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, "latin1");
}

test("#799 ponta a ponta: o agente real lê o PDF da pasta, registra, arquiva e a conferência gera o S-2230", { timeout: 120_000 }, comCenario(async (c) => {
  const raiz = fileURLToPath(new URL("../../", import.meta.url));
  const python = path.join(raiz, ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "atestado-799-"));
  try {
    const entrada = path.join(pasta, "ENTRADA");
    const base = path.join(pasta, "ATIVO");
    fs.mkdirSync(entrada);
    fs.mkdirSync(path.join(base, "Padaria Modelo"), { recursive: true });
    for (const [arquivo, dias, inicio] of [["curto", "5 (cinco)", "02/06/2026"], ["longo", "20 (vinte)", "02/11/2026"]]) {
      fs.writeFileSync(path.join(entrada, `padaria modelo ${arquivo}.pdf`), pdfComTexto([
        "ATESTADO MÉDICO", `Atesto que a paciente ${NOME}, CPF 123.456.789-09,`,
        `necessita de ${dias} dias de afastamento a partir de ${inicio}.`, "CID: Z99.9",
        "Dr. Médico Inventado - CRM 00000/SP",
      ]));
    }
    const regra = { ativa: true, acao: "organizar_arquivo", condicao: {}, pasta_origem: entrada, pasta_destino: base };
    const { stdout } = await promisify(execFile)(python, ["-c", `
import json, sys
from automacoes.monitorar_pasta import _varredura_inicial
regra = json.loads(sys.argv[1])
_varredura_inicial([regra], regra["pasta_origem"])
_varredura_inicial([{**regra, "pasta_origem": regra["pasta_destino"]}], regra["pasta_destino"])  # não reprocessa
`, JSON.stringify(regra)], {
      cwd: path.join(raiz, "agente", "worker"),
      env: { ...process.env, API_URL: c.api.baseUrl, LICENSE_TOKEN: c.token, NO_PROXY: "127.0.0.1", PYTHONIOENCODING: "utf-8" },
    });
    assert.doesNotMatch(stdout, /joana|z99/i);
    assert.deepEqual(fs.readdirSync(entrada), []);
    assert.deepEqual(fs.readdirSync(path.join(base, "Padaria Modelo", "Atestados")).sort(), [
      "20260602_atestado_joana_ficticia_da_silva_5dias.pdf", "20261102_atestado_joana_ficticia_da_silva_20dias.pdf",
    ]);

    const { data: recebidos, total } = ok(await c.get("/atestados?status=a_conferir"));
    assert.equal(total, 2, stdout);
    const confirmados = [];
    for (const lido of recebidos.sort((x, y) => x.dias_lidos - y.dias_lidos)) {
      assert.deepEqual([lido.incertezas, lido.funcionario_sugerido_id, lido.empresa_pasta], [[], c.joana.id, "Padaria Modelo"]);
      confirmados.push(ok(await c.post(`/atestados/${lido.id}/confirmar`, {
        funcionario_id: lido.funcionario_sugerido_id, data_inicio: lido.data_inicio_lida, dias: lido.dias_lidos, acidente_trabalho: false,
      })));
    }
    const [curto, longo] = confirmados;
    assert.deepEqual([curto.dias_empresa, curto.dias_inss, curto.pendencias], [5, 0, []]);
    assert.deepEqual([longo.dias_empresa, longo.dias_inss, longo.inicio_inss], [15, 5, "2026-11-17"]);
    const evento = ok(await c.post(`/afastamentos/${longo.id}/s2230`, { tipo: "inicio", vinculo: VINCULO }, c.admin), 201);
    ok(await c.api.requisitar(`/eventos-esocial/${evento.id}/aprovar`, { usuario: c.admin, metodo: "PATCH", corpo: {} }));
    const xml = ok(await c.get(`/eventos-esocial/${evento.id}/xml`, c.admin));
    assert.match(String(xml), /<dtIniAfast>2026-11-02<\/dtIniAfast>\s*<codMotAfast>03<\/codMotAfast>/);

    const banco = JSON.stringify(await Promise.all(["atestados", "afastamentos", "eventos", "notificacoes"].map((t) => lerTabela(c.banco, t))));
    assert.doesNotMatch(banco, /Z99/i, "CID não é gravado");
    assert.doesNotMatch(JSON.stringify(await lerTabela(c.banco, "eventos")), /joana/i);
  } finally {
    fs.rmSync(pasta, { recursive: true, force: true });
  }
}));
