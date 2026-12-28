// DOC-PEND (#803). Roda só com o banco descartável: `npm test -- cobranca-documentos` na raiz.
// Nenhum e-mail sai: o nodemailer é trocado. Datas injetadas em 2031 (cobra fevereiro em março).
import test, { mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { criarCenarioBanco, resetarBanco, lerTabela } from "./helpers/banco.js";
import { iniciarApiTeste } from "./helpers/http.js";
import { criarLicenca, cabecalhoLicenca } from "./helpers/licenca-agente.js";
import { PERFIS } from "../src/config/perfis.js";
import { hojeNoBrasil } from "../src/utils/periodo.util.js";

const smtp = { conexao: null, envio: null, enviados: [] };
mock.module("nodemailer", {
  defaultExport: {
    createTransport: () => ({
      verify: async () => { if (smtp.conexao) throw new Error(smtp.conexao); },
      sendMail: async (m) => {
        const erro = smtp.envio?.(m);
        if (erro) throw erro;
        smtp.enviados.push(m);
      },
    }),
  },
});

const ligarSmtp = () => Object.assign(process.env, { SMTP_HOST: "smtp.example.invalid", SMTP_FROM: "f@example.invalid" });

beforeEach(async () => {
  Object.assign(smtp, { conexao: null, envio: null, enviados: [] });
  delete process.env.EMAIL_LIMITE_DIARIO;
  delete process.env.EMAIL_LIMITE_MENSAL;
  ligarSmtp();
  await resetarBanco();
});
afterEach(resetarBanco);

// Meio-dia UTC = 9h em Brasília.
const dia = (d, mes = 3) => new Date(Date.UTC(2031, mes - 1, d, 12));
const FEV = "2031-02";
const PADARIA = { nome: "Padaria Exemplo", documento: "11.444.777/0001-61", email: "padaria@example.invalid", telefone: "(11) 90000-0000" };
const OFICINA = { nome: "Oficina Exemplo", documento: "11222333000181", email: "oficina@example.invalid" };
const EXTRATO = { tipo: "extrato_bancario", descricao: "Extrato bancário", processo: "conciliacao" };
const NOTAS = { tipo: "nf", descricao: "Notas fiscais de entrada", processo: "escrituracao" };

async function montar(t) {
  const cenario = criarCenarioBanco();
  const banco = cenario.banco;
  const escritorio = await cenario.criarCliente({ nome: "Escritório Sintético" });
  const outro = await cenario.criarCliente({ nome: "Outro Escritório" });
  const admin = await cenario.criarUsuario({ clienteId: escritorio.id });
  const funcionario = await cenario.criarUsuario({ clienteId: escritorio.id, perfil: PERFIS.FUNCIONARIO });
  const intruso = await cenario.criarUsuario({ clienteId: outro.id });
  const licenca = await criarLicenca(banco, escritorio.id);
  const licencaDeFora = await criarLicenca(banco, outro.id);
  const api = await iniciarApiTeste();
  t.after(() => api.fechar());
  const servico = await import("../src/services/cobranca-documentos.service.js");

  const chamar = (metodo, rota, corpo, usuario = admin) =>
    api.requisitar(`/cobranca-documentos${rota}`, { usuario, metodo, corpo });
  const criado = async (rota, corpo, usuario) => {
    const r = await chamar("POST", rota, corpo, usuario);
    assert.equal(r.status, 201, JSON.stringify(r.corpo));
    return r.corpo;
  };
  const empresa = async (campos, documentos = [EXTRATO, NOTAS], usuario) => {
    const e = await criado("/empresas", campos, usuario);
    e.documentos = [];
    for (const d of documentos) e.documentos.push(await criado(`/empresas/${e.id}/documentos`, d, usuario));
    return e;
  };
  const rodar = (quando) => servico.executarCobrancas({ agora: quando });
  const registros = (filtros) => lerTabela(banco, "cobrancas_documentos", ["criado_em", "id"], filtros);
  const notificacoes = async () => (await lerTabela(banco, "notificacoes", "criado_em", { cliente_id: escritorio.id }))
    .filter((n) => n.tipo === "documento_pendente");
  const pendencias = async (e, competencia = FEV, usuario) => {
    const r = await chamar("GET", `/pendencias?empresaId=${e.id}&competencia=${competencia}`, undefined, usuario);
    assert.equal(r.status, 200, JSON.stringify(r.corpo));
    return r.corpo.empresas[0];
  };
  const item = async (e, descricao) => (await pendencias(e)).itens.find((i) => i.descricao === descricao);
  const chegou = async (campos, token = licenca) => {
    const r = await api.requisitar("/cobranca-documentos/recebimentos", {
      metodo: "POST", cabecalhos: cabecalhoLicenca(token),
      corpo: { tipo: "extrato_bancario", empresa: "Padaria Exemplo", arquivo: "a.pdf", competencia: FEV, contas: [], ...campos },
    });
    assert.equal(r.status, 200, JSON.stringify(r.corpo));
    return r.corpo.resultado;
  };
  const para = () => smtp.enviados.map((m) => m.to.address).sort();
  return {
    banco, escritorio, outro, admin, funcionario, intruso, licenca, licencaDeFora, api, servico,
    chamar, empresa, rodar, registros, notificacoes, pendencias, item, chegou, para,
  };
}

const T = { timeout: 90_000 };

test("#803: solicitação, lembrete só do que falta e alerta com WhatsApp, sem repetir", T, async (t) => {
  const c = await montar(t);
  const padaria = await c.empresa(PADARIA);
  await c.empresa(OFICINA, [EXTRATO]);

  // 01/03 às 01h UTC ainda é 28/02 em Brasília.
  assert.equal(c.servico.competenciaCobrada(new Date("2031-03-01T01:00:00Z")), "2031-01-01");

  await Promise.all([c.rodar(dia(1)), c.rodar(dia(1))]);
  await c.rodar(dia(1));
  await c.rodar(dia(3));
  assert.deepEqual(c.para(), ["oficina@example.invalid", "padaria@example.invalid"]);
  const primeiro = smtp.enviados.find((m) => m.to.address === "padaria@example.invalid");
  assert.equal(primeiro.subject, "Documentos para o fechamento de fevereiro/2031");
  assert.match(primeiro.text, /- Extrato bancário\n/);
  assert.match(primeiro.text, /- Notas fiscais de entrada\n/);
  assert.match(primeiro.text, /Escritório Sintético/);
  assert.equal(primeiro.replyTo.address, c.admin.email);
  assert.match(primeiro.headers["Resend-Idempotency-Key"], /^cobranca-/);
  assert.equal((await c.item(padaria, "Extrato bancário")).status, "aguardando");

  assert.equal(await c.chegou({}), "recebido");
  smtp.enviados = [];
  await Promise.all([c.rodar(dia(5)), c.rodar(dia(5))]);
  await c.rodar(dia(7));
  assert.deepEqual(c.para(), ["oficina@example.invalid", "padaria@example.invalid"]);
  const lembrete = smtp.enviados.find((m) => m.to.address === "padaria@example.invalid");
  assert.equal(lembrete.subject, "Lembrete: Documentos para o fechamento de fevereiro/2031");
  assert.doesNotMatch(lembrete.text, /Extrato bancário/);
  assert.match(lembrete.text, /- Notas fiscais de entrada\n/);
  assert.equal((await c.item(padaria, "Notas fiscais de entrada")).status, "lembrete_enviado");
  assert.deepEqual(await c.notificacoes(), []);

  smtp.enviados = [];
  await Promise.all([c.rodar(dia(10)), c.rodar(dia(10))]);
  await c.rodar(dia(20));
  assert.equal(smtp.enviados.length, 0);
  const avisos = await c.notificacoes();
  assert.equal(avisos.length, 2);
  const daPadaria = avisos.find((n) => n.mensagem.includes("Padaria"));
  assert.match(daPadaria.mensagem, /Notas fiscais de entrada/);
  assert.doesNotMatch(daPadaria.mensagem, /Extrato/);
  assert.match(avisos.find((n) => n.mensagem.includes("Oficina")).mensagem, /Falta o telefone/);

  const alertas = await c.registros({ etapa: "alerta" });
  assert.equal(alertas.length, 2);
  const link = alertas.find((r) => r.empresa_id === padaria.id);
  assert.deepEqual([link.canal, link.status, link.enviado_em], ["whatsapp", "link_gerado", null]);
  assert.ok(link.link.startsWith("https://wa.me/5511900000000?text="));
  assert.equal(new URL(link.link).searchParams.get("text"),
    "Olá, Padaria Exemplo! Aqui é Escritório Sintético. Para fechar o mês de fevereiro/2031 ainda faltam: " +
    "Notas fiscais de entrada. Pode nos enviar?");
  assert.ok(daPadaria.mensagem.includes(link.link));

  const consulta = await c.pendencias(padaria, FEV, c.funcionario);
  assert.equal(consulta.resumo, "Falta 1 documento para fechar a escrituração de Padaria Exemplo");
  assert.deepEqual(consulta.bloqueados, ["escrituracao"]);
  assert.deepEqual([consulta.ultimo_aviso.etapa, consulta.ultimo_aviso.status], ["alerta", "link_gerado"]);
  const historico = await c.chamar("GET", `/historico?empresaId=${padaria.id}`);
  assert.deepEqual(historico.corpo.map((r) => [r.etapa, r.status]).sort(),
    [["alerta", "link_gerado"], ["lembrete", "enviado"], ["solicitacao", "enviado"]]);
  assert.equal(historico.corpo.find((r) => r.etapa === "solicitacao").destinatario, "padaria@example.invalid");
});

test("#803: parada recupera a etapa do dia, e depois do alerta nada automático vai ao cliente", T, async (t) => {
  const c = await montar(t);
  await c.empresa(PADARIA);
  delete process.env.SMTP_HOST;
  await c.rodar(dia(1));
  assert.equal(smtp.enviados.length, 0);
  let [r] = await c.registros();
  assert.deepEqual([r.status, r.erro], ["pendente", "Envio de e-mail não configurado"]);

  // Voltou no dia 6: só o lembrete; a solicitação fica encerrada como não enviada.
  ligarSmtp();
  await c.rodar(dia(6));
  assert.equal(smtp.enviados.length, 1);
  assert.match(smtp.enviados[0].subject, /^Lembrete:/);
  assert.deepEqual((await c.registros()).map((x) => [x.etapa, x.status]),
    [["solicitacao", "nao_enviado"], ["lembrete", "enviado"]]);

  // Mês seguinte: sem servidor até o dia 12, sai só o alerta.
  smtp.enviados = [];
  delete process.env.SMTP_HOST;
  await c.rodar(dia(3, 4));
  ligarSmtp();
  await c.rodar(dia(12, 4));
  assert.equal(smtp.enviados.length, 0);
  assert.deepEqual((await c.registros({ competencia: "2031-03-01" })).map((x) => [x.etapa, x.status]),
    [["solicitacao", "nao_enviado"], ["alerta", "link_gerado"]]);

  // Outro mês, recuperando no dia 3: sai a solicitação.
  await c.rodar(dia(3, 5));
  assert.equal(smtp.enviados.length, 1);
  assert.equal(smtp.enviados[0].subject, "Documentos para o fechamento de abril/2031");

  // Tudo recebido: nada sai, nem alerta.
  const itens = await lerTabela(c.banco, "pendencias_documentos", "id", { competencia: "2031-04-01" });
  for (const i of itens) {
    assert.equal((await c.chamar("PATCH", `/pendencias/${i.id}`, { status: "recebido" })).status, 200);
  }
  smtp.enviados = [];
  const antes = (await c.notificacoes()).length;
  await c.rodar(dia(6, 5));
  await c.rodar(dia(11, 5));
  assert.equal(smtp.enviados.length, 0);
  assert.equal((await c.notificacoes()).length, antes);
});

test("#803: falha de envio aparece como falha; só repete o que certamente não saiu", T, async (t) => {
  const c = await montar(t);
  const padaria = await c.empresa(PADARIA);
  const estado = async (etapa = "solicitacao") => (await c.registros({ etapa }))[0];

  smtp.conexao = "conexão recusada";
  await c.rodar(dia(1));
  let r = await estado();
  assert.deepEqual([r.status, r.repetir, r.enviado_em, r.reservado_em], ["falha", true, null, null]);
  assert.equal((await c.pendencias(padaria)).ultimo_erro, "Falha no envio; o sistema vai tentar de novo");
  smtp.conexao = null;
  await c.rodar(dia(2));
  await c.rodar(dia(2));
  assert.equal(smtp.enviados.length, 1);
  assert.equal((await estado()).status, "enviado");

  // Destinatário recusado: definitivo.
  smtp.envio = () => Object.assign(new Error("550 no such user"), { responseCode: 550, command: "RCPT TO" });
  await c.rodar(dia(5));
  smtp.envio = null;
  await c.rodar(dia(6));
  r = await estado("lembrete");
  assert.deepEqual([r.status, r.repetir], ["falha", false]);
  assert.match(r.erro, /recusou/);
  assert.equal(smtp.enviados.length, 1);
  // Endereço corrigido: volta a sair.
  await c.chamar("PATCH", `/empresas/${padaria.id}`, { email: "novo@example.invalid" });
  await c.rodar(dia(7));
  assert.equal(smtp.enviados.length, 2);
  assert.equal(smtp.enviados[1].to.address, "novo@example.invalid");

  // Caiu depois de entregar ao servidor: não dá para saber, não repete.
  smtp.envio = () => new Error("timeout");
  await c.rodar(dia(1, 4));
  smtp.envio = null;
  await c.rodar(dia(2, 4));
  r = (await c.registros({ competencia: "2031-03-01" }))[0];
  assert.deepEqual([r.status, r.repetir], ["falha", false]);
  assert.match(r.erro, /Não foi possível saber/);
  assert.equal(smtp.enviados.length, 2);

  // Processo que morreu no meio do envio.
  await c.banco.from("cobrancas_documentos")
    .update({ status: "enviando", erro: null, reservado_em: dia(2, 4).toISOString() }).eq("id", r.id);
  await c.rodar(dia(3, 4));
  r = (await c.registros({ competencia: "2031-03-01" }))[0];
  assert.deepEqual([r.status, r.repetir], ["falha", false]);
  assert.equal(smtp.enviados.length, 2);
});

test("#803: cota diária e mensal seguram o envio sem perder, somando o reajuste", T, async (t) => {
  const c = await montar(t);
  await c.empresa(PADARIA);
  await c.empresa(OFICINA, [EXTRATO]);
  process.env.EMAIL_LIMITE_DIARIO = "1";
  await Promise.all([c.rodar(dia(1)), c.rodar(dia(1))]);
  assert.equal(smtp.enviados.length, 1);
  const segurado = (await c.registros()).find((r) => r.status === "pendente");
  assert.match(segurado.erro, /Limite de envios/);
  await c.rodar(dia(2));
  assert.equal(smtp.enviados.length, 2);
  assert.equal(new Set(c.para()).size, 2);

  // Um e-mail de reajuste (#802) no mesmo dia também ocupa a cota.
  const h = await c.banco.from("honorarios").insert({
    cliente_id: c.outro.id, empresa_nome: "x", documento: "1", valor: 1, data_base: "2031-01-01", indice: "IPCA",
  }).select().single();
  const { error } = await c.banco.from("reajustes_honorarios").insert({
    cliente_id: c.outro.id, honorario_id: h.data.id, data_base: "2031-01-01", valor_antigo: 1, indice: "IPCA",
    percentual: 1, valor_calculado: 1, valor_novo: 1, comunicacao_status: "enviada", envio_iniciado_em: dia(5).toISOString(),
  });
  assert.equal(error, null);
  process.env.EMAIL_LIMITE_DIARIO = "2";
  await c.rodar(dia(5));
  assert.equal(smtp.enviados.length, 3);

  // Mensal: 2 solicitações + 1 lembrete + 1 reajuste já estão em março.
  process.env.EMAIL_LIMITE_DIARIO = "0";
  process.env.EMAIL_LIMITE_MENSAL = "4";
  await c.rodar(dia(6));
  assert.equal(smtp.enviados.length, 3);
  process.env.EMAIL_LIMITE_MENSAL = "0";
  await c.rodar(dia(7));
  assert.equal(smtp.enviados.length, 4);
});

test("#803: empresa sem e-mail não derruba as outras, avisa uma vez e sai quando o e-mail chega", T, async (t) => {
  const c = await montar(t);
  const sem = await c.empresa({ ...PADARIA, email: "" });
  await c.empresa(OFICINA, [EXTRATO]);
  await c.rodar(dia(1));
  await c.rodar(dia(2));
  assert.deepEqual(c.para(), ["oficina@example.invalid"]);
  assert.equal((await c.notificacoes()).length, 1);
  const consulta = await c.pendencias(sem);
  assert.deepEqual([consulta.sem_email, consulta.sem_telefone, consulta.ultimo_erro],
    [true, false, "Empresa sem e-mail válido cadastrado"]);
  assert.equal((await c.chamar("POST", `/empresas/${sem.id}/lembrete`, { competencia: FEV })).status, 422);

  await c.rodar(dia(5));
  assert.equal((await c.notificacoes()).length, 1);
  await c.chamar("PATCH", `/empresas/${sem.id}`, { email: "padaria@example.invalid" });
  smtp.enviados = [];
  await c.rodar(dia(6));
  assert.deepEqual(c.para(), ["padaria@example.invalid"]);
  assert.match(smtp.enviados[0].subject, /^Lembrete:/);
});

test("#803: arquivo do agente só marca recebido quando um único item casa", T, async (t) => {
  const c = await montar(t);
  const contas = [
    { ...EXTRATO, descricao: "Extrato conta A", identificador: "ag 0001 c/c 12345-6" },
    { ...EXTRATO, descricao: "Extrato conta B", identificador: "98765-X" },
  ];
  const padaria = await c.empresa({ ...PADARIA, pasta: "PADARIA EXEMPLO LTDA" }, [...contas, NOTAS]);
  await c.rodar(dia(1));
  const status = async () => Object.fromEntries((await c.pendencias(padaria)).itens.map((i) => [i.descricao, i.status]));
  const na = { empresa: "Padaria_Exemplo Ltda" };
  const nada = { "Extrato conta A": "aguardando", "Extrato conta B": "aguardando", "Notas fiscais de entrada": "aguardando" };

  assert.equal(await c.chegou({ ...na, competencia: "2031-01", contas: ["123456"] }), "confira"); // outro mês
  assert.equal(await c.chegou({ ...na, contas: ["55555-5"], arquivo: "b.pdf" }), "confira"); // outra conta
  assert.equal(await c.chegou({ ...na, arquivo: "c.pdf" }), "confira"); // sem conta
  assert.equal(await c.chegou({ ...na, competencia: null, arquivo: "d.pdf" }), "confira"); // sem mês
  assert.equal(await c.chegou({ ...na, competencia: null, arquivo: "d.pdf" }), "confira"); // reenvio
  assert.equal(await c.chegou({ ...na, tipo: "holerite" }), "ignorado");
  assert.equal(await c.chegou({ empresa: "Empresa Desconhecida" }), "ignorado");
  assert.equal(await c.chegou({ ...na, contas: ["123456"] }, c.licencaDeFora), "ignorado");
  assert.deepEqual(await status(), nada);
  assert.equal((await c.notificacoes()).length, 4);

  const certo = { ...na, contas: ["0012345-6"], arquivo: "extrato.pdf" };
  assert.equal(await c.chegou(certo), "recebido");
  assert.equal(await c.chegou(certo), "ignorado");
  assert.equal(await c.chegou({ ...na, contas: ["98765x"] }), "recebido");
  assert.equal(await c.chegou({ ...na, tipo: "nf" }), "recebido");
  assert.deepEqual(Object.values(await status()), ["recebido", "recebido", "recebido"]);
  assert.equal((await c.item(padaria, "Extrato conta A")).arquivo_nome, "extrato.pdf");
  // Já está tudo recebido (inclusive o mês corrente, aberto pelo relógio real): arquivo sem mês não incomoda.
  await c.banco.from("pendencias_documentos").update({ status: "aprovado" }).eq("empresa_id", padaria.id);
  assert.equal(await c.chegou({ ...na, competencia: null, arquivo: "e.pdf" }), "ignorado");
  assert.equal((await c.notificacoes()).length, 4);

  const semLicenca = await c.api.requisitar("/cobranca-documentos/recebimentos", { metodo: "POST", corpo: {} });
  assert.equal(semLicenca.status, 401);
});

test("#803: lembrete avulso não duplica em clique duplo e respeita os itens escolhidos", T, async (t) => {
  const c = await montar(t);
  const padaria = await c.empresa(PADARIA);
  await c.rodar(dia(1));
  smtp.enviados = [];
  const notas = await c.item(padaria, "Notas fiscais de entrada");
  const pedir = (corpo) => c.chamar("POST", `/empresas/${padaria.id}/lembrete`, { competencia: FEV, ...corpo });

  const [a, b] = await Promise.all([pedir({ itens: [notas.id] }), pedir({ itens: [notas.id] })]);
  assert.deepEqual([a.status, b.status, a.corpo.id === b.corpo.id], [200, 200, true]);
  assert.equal((await pedir({ itens: [notas.id] })).corpo.id, a.corpo.id);
  assert.equal(smtp.enviados.length, 1);
  assert.doesNotMatch(smtp.enviados[0].text, /Extrato/);
  const [registro] = await c.registros({ etapa: "avulso" });
  assert.deepEqual([registro.status, registro.solicitado_por, registro.destinatario, registro.itens[0].id],
    ["enviado", c.admin.id, "padaria@example.invalid", notas.id]);
  assert.equal((await c.item(padaria, "Extrato bancário")).status, "aguardando");

  assert.equal((await pedir({ itens: ["11111111-2222-4333-8444-555555555555"] })).status, 409);
  assert.equal((await pedir({ itens: "x" })).status, 400);

  const config = await c.chamar("PUT", "/config", { email_resposta: "contador@example.invalid", dia_lembrete: 8 });
  assert.deepEqual([config.status, config.corpo.dia_solicitacao, config.corpo.dia_lembrete, config.corpo.dia_alerta],
    [200, 1, 8, 10]);
  assert.equal((await c.chamar("PUT", "/config", { dia_alerta: 8 })).status, 400);
  assert.equal((await c.chamar("PUT", "/config", { dia_alerta: 29 })).status, 400);
  smtp.enviados = [];
  await c.rodar(dia(5));
  assert.equal(smtp.enviados.length, 0);
  await c.rodar(dia(8));
  assert.equal(smtp.enviados[0].replyTo.address, "contador@example.invalid");

  await c.chamar("PUT", "/config", { ativo: false });
  smtp.enviados = [];
  await c.rodar(dia(1, 4));
  assert.equal(smtp.enviados.length, 0);
});

test("#803: escritório suspenso ou inativo não envia nem alerta; reativado, envia uma vez", T, async (t) => {
  const c = await montar(t);
  const padaria = await c.empresa(PADARIA);
  const situacao = (status) => c.banco.from("clientes").update({ status }).eq("id", c.escritorio.id).throwOnError();
  await c.servico.abrirItens(c.escritorio.id, "2031-02-01");
  const notas = await c.item(padaria, "Notas fiscais de entrada");
  await c.banco.from("cobrancas_documentos").insert({
    cliente_id: c.escritorio.id, empresa_id: padaria.id, competencia: "2031-02-01", etapa: "avulso",
    canal: "email", status: "pendente", chave: notas.id, criado_em: dia(1).toISOString(),
  }).throwOnError();

  await situacao("suspenso");
  await c.rodar(dia(1));
  assert.equal(smtp.enviados.length, 0);

  await situacao("ativo");
  await c.rodar(dia(2));
  await c.rodar(dia(2));
  assert.deepEqual(smtp.enviados.map((m) => m.subject.startsWith("Lembrete")).sort(), [false, true]);

  await situacao("inativo");
  await c.rodar(dia(10));
  assert.deepEqual(await c.notificacoes(), []);
});

test("#803: perfis, validação e isolamento entre escritórios (API e RLS)", T, async (t) => {
  const c = await montar(t);
  const padaria = await c.empresa(PADARIA);
  await c.rodar(dia(1));
  const extrato = await c.item(padaria, "Extrato bancário");

  assert.equal((await c.chamar("POST", "/empresas", PADARIA)).status, 409);
  assert.equal((await c.chamar("POST", `/empresas/${padaria.id}/documentos`, EXTRATO)).status, 409);
  for (const ruim of [{ documento: "1" }, { email: "x" }, { telefone: "123" }, { nome: "" }]) {
    assert.equal((await c.chamar("POST", "/empresas", { ...OFICINA, ...ruim })).status, 400, JSON.stringify(ruim));
  }
  for (const ruim of [{ tipo: "boleto" }, { processo: "constructor" }, { descricao: "a\nb" }]) {
    assert.equal((await c.chamar("POST", `/empresas/${padaria.id}/documentos`, { ...EXTRATO, ...ruim })).status, 400);
  }
  assert.equal((await c.chamar("GET", "/pendencias?competencia=2031-13")).status, 400);
  const f = c.funcionario;
  assert.equal((await c.chamar("GET", "/empresas", undefined, f)).corpo.length, 1);
  assert.equal((await c.chamar("POST", `/empresas/${padaria.id}/lembrete`, {}, f)).status, 403);

  const x = c.intruso;
  for (const rota of ["/empresas", "/historico"]) {
    assert.deepEqual((await c.chamar("GET", rota, undefined, x)).corpo, [], rota);
  }
  assert.deepEqual((await c.chamar("GET", `/pendencias?competencia=${FEV}`, undefined, x)).corpo.empresas, []);
  for (const [metodo, rota, corpo] of [
    ["GET", `/empresas?clienteId=${c.escritorio.id}`],
    ["POST", "/empresas", { ...OFICINA, cliente_id: c.escritorio.id }],
    ["PATCH", `/empresas/${padaria.id}`, { nome: "x" }],
    ["GET", `/empresas/${padaria.id}/documentos`],
    ["POST", `/empresas/${padaria.id}/documentos`, NOTAS],
    ["POST", `/empresas/${padaria.id}/lembrete`, {}],
    ["PATCH", `/documentos/${padaria.documentos[0].id}`, { ativo: false }],
    ["GET", `/pendencias?empresaId=${padaria.id}`],
    ["PATCH", `/pendencias/${extrato.id}`, { status: "recebido" }],
    ["GET", `/historico?empresaId=${padaria.id}`],
    ["GET", `/config?clienteId=${c.escritorio.id}`],
    ["PUT", "/config", { cliente_id: c.escritorio.id, ativo: false }],
  ]) {
    assert.equal((await c.chamar(metodo, rota, corpo, x)).status, 404, `${metodo} ${rota}`);
  }

  const { criarDbDoUsuario } = await import("../src/config/db-usuario.js");
  const dbIntruso = criarDbDoUsuario(x);
  const dbFuncionario = criarDbDoUsuario(f);
  for (const tabela of ["empresas_atendidas", "documentos_esperados", "pendencias_documentos", "cobrancas_documentos"]) {
    assert.deepEqual((await dbIntruso.from(tabela).select("id")).data, [], tabela);
    assert.ok((await dbFuncionario.from(tabela).select("id")).data.length, tabela);
    assert.deepEqual((await dbFuncionario.from(tabela).delete().eq("cliente_id", c.escritorio.id).select()).data, []);
  }
  // Ligar registro de um escritório a empresa de outro é recusado pela FK.
  const cruzado = await c.banco.from("documentos_esperados").insert(
    { cliente_id: c.outro.id, empresa_id: padaria.id, tipo: "recibo", descricao: "x", processo: "outro" });
  assert.equal(cruzado.error.code, "23503");
  const avulso = { p_empresa: padaria.id, p_competencia: "2031-02-01", p_chave: extrato.id };
  assert.equal((await dbIntruso.rpc("registrar_lembrete_avulso", avulso)).data, null);
  assert.ok((await dbFuncionario.rpc("registrar_lembrete_avulso", avulso)).error);
  const anonimo = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY, { auth: { persistSession: false } });
  for (const db of [anonimo, dbIntruso]) {
    const r = await db.rpc("registrar_aviso_cobranca", { p_registro: { cliente_id: c.escritorio.id }, p_mensagem: "x" });
    assert.match(r.error.message, /permission denied/);
  }
});

const CONTA = { ...EXTRATO, identificador: "12345-6" };

test("#803: extrato com duas contas não marca o item que exige conta", T, async (t) => {
  const c = await montar(t);
  const padaria = await c.empresa(PADARIA, [CONTA]);
  await c.rodar(dia(1));
  // Extrato da 98765-4 com uma TED para a 12345-6.
  assert.equal(await c.chegou({ contas: ["98765-4", "12345-6"] }), "confira");
  assert.equal((await c.item(padaria, "Extrato bancário")).status, "aguardando");
  // A mesma conta escrita de dois jeitos é uma conta só.
  assert.equal(await c.chegou({ contas: ["12345-6", "0012345-6"], arquivo: "b.pdf" }), "recebido");
});

test("#803: outro arquivo com o mesmo nome volta a avisar; o reenvio não", T, async (t) => {
  const c = await montar(t);
  await c.empresa(PADARIA);
  await c.rodar(dia(1));
  const semMes = { arquivo: "extrato.pdf", competencia: null };
  const avisos = async () => (await c.notificacoes()).length;
  await c.chegou({ ...semMes, sha256: "a".repeat(64) });
  await c.chegou({ ...semMes, sha256: "a".repeat(64) });
  assert.equal(await avisos(), 1);
  await c.chegou({ ...semMes, sha256: "b".repeat(64) });
  assert.equal(await avisos(), 2);

  // Agente antigo, sem o hash: a competência cobrada separa os meses.
  const { receberDocumento } = await import("../src/services/recebimento-documentos.service.js");
  const antigo = { tipo: "extrato_bancario", empresa: "Padaria Exemplo", contas: [], ...semMes };
  for (const quando of [dia(2), dia(3), dia(2, 4)]) {
    await receberDocumento(c.escritorio.id, antigo, { agora: quando });
  }
  assert.equal(await avisos(), 4);

  const ruim = await c.api.requisitar("/cobranca-documentos/recebimentos", {
    metodo: "POST", cabecalhos: cabecalhoLicenca(c.licenca),
    corpo: { tipo: "recibo", empresa: "x", arquivo: "a.pdf", sha256: "123" },
  });
  assert.equal(ruim.status, 400);
});

test("#803: documento adiantado do mês corrente fica recebido e não é cobrado depois", T, async (t) => {
  const c = await montar(t);
  const holerite = { tipo: "holerite", descricao: "Holerites", processo: "folha", identificador: "12345-6" };
  const padaria = await c.empresa(PADARIA, [holerite, NOTAS]);
  const chegou = (campos) => c.chegou({ tipo: "holerite", ...campos });
  // A rota usa o relógio real; o mês corrente e o seguinte saem dele.
  const [ano, mes] = hojeNoBrasil().split("-").map(Number);
  const corrente = `${ano}-${String(mes).padStart(2, "0")}`;
  const futuro = new Date(Date.UTC(ano, mes, 1)).toISOString().slice(0, 7);
  const doMes = async () => (await lerTabela(c.banco, "pendencias_documentos", "id",
    { empresa_id: padaria.id, competencia: `${corrente}-01` })).map((i) => i.status);

  // Nada em aberto: a dúvida sobre um adiantado ainda assim avisa.
  await c.banco.from("pendencias_documentos").update({ status: "aprovado" }).eq("empresa_id", padaria.id);
  assert.equal(await chegou({ competencia: corrente, contas: ["55555-5"], arquivo: "x.pdf" }), "confira");
  assert.equal(await chegou({ competencia: futuro, contas: ["12345-6"] }), "ignorado");
  assert.deepEqual(await doMes(), []);

  assert.equal(await chegou({ competencia: corrente, contas: ["12345-6"] }), "recebido");
  assert.deepEqual(await doMes(), ["recebido"]); // só o item que chegou
  assert.equal(smtp.enviados.length, 0);

  await c.rodar(new Date(Date.UTC(ano, mes, 1, 12)));
  assert.equal(smtp.enviados.length, 1);
  assert.match(smtp.enviados[0].text, /Notas fiscais de entrada/);
  assert.doesNotMatch(smtp.enviados[0].text, /Holerites/);
});

test("#803: extrato e notas do mês que não terminou pedem conferência e seguem cobrados", T, async (t) => {
  const c = await montar(t);
  const padaria = await c.empresa(PADARIA);
  const { receberDocumento } = await import("../src/services/recebimento-documentos.service.js");
  const chega = async (tipo, arquivo) => (await receberDocumento(c.escritorio.id,
    { tipo, empresa: "Padaria Exemplo", arquivo, competencia: "2031-03", contas: [] },
    { agora: dia(20) })).resultado;
  const doMes = async () => (await lerTabela(c.banco, "pendencias_documentos", "id",
    { empresa_id: padaria.id, competencia: "2031-03-01" })).map((i) => i.status);

  assert.equal(await chega("extrato_bancario", "a.pdf"), "confira");
  assert.equal(await chega("nf", "b.pdf"), "confira");
  assert.deepEqual(await doMes(), []);
  // Com o item do mês corrente já aberto, também não marca.
  await c.banco.from("pendencias_documentos").insert(padaria.documentos.map((d) => (
    { cliente_id: c.escritorio.id, empresa_id: padaria.id, documento_id: d.id, competencia: "2031-03-01" })));
  assert.equal(await chega("extrato_bancario", "c.pdf"), "confira");
  assert.equal(await chega("nota_fiscal", "d.pdf"), "confira");
  assert.deepEqual(await doMes(), ["aguardando", "aguardando"]);
  assert.match((await c.notificacoes())[0].mensagem, /o mês ainda não terminou/);

  smtp.enviados = [];
  await c.rodar(dia(1, 4));
  assert.match(smtp.enviados[0].text, /Extrato bancário/);
  assert.match(smtp.enviados[0].text, /Notas fiscais de entrada/);
});

test("#803: recusa por cota no RCPT TO volta a tentar", T, async (t) => {
  const c = await montar(t);
  await c.empresa(PADARIA);
  const resposta = "550 5.4.5 Daily sending quota exceeded";
  smtp.envio = () => Object.assign(new Error(resposta), { response: resposta, responseCode: 550, command: "RCPT TO" });
  await c.rodar(dia(1));
  const [r] = await c.registros();
  assert.deepEqual([r.status, r.repetir, r.reservado_em], ["falha", true, null]);
  smtp.envio = null;
  await c.rodar(dia(2));
  assert.equal(smtp.enviados.length, 1);
});

test("#803: PATCH sem nenhum campo é recusado com 400", T, async (t) => {
  const c = await montar(t);
  const padaria = await c.empresa(PADARIA, [EXTRATO]);
  for (const rota of [`/empresas/${padaria.id}`, `/documentos/${padaria.documentos[0].id}`]) {
    const r = await c.chamar("PATCH", rota, {});
    assert.deepEqual([r.status, r.corpo.erro], [400, "Nenhum campo para atualizar"], rota);
  }
});

test("#803: sem nenhum contador com e-mail não envia, e sai quando ele é cadastrado", T, async (t) => {
  const c = await montar(t);
  const padaria = await c.empresa(PADARIA);
  const perfil = (valor) => c.banco.from("usuarios").update({ perfil: valor }).eq("id", c.admin.id);
  await perfil(PERFIS.FUNCIONARIO);
  await c.rodar(dia(1));
  assert.equal(smtp.enviados.length, 0);
  const [r] = await c.registros();
  assert.deepEqual([r.status, r.repetir, r.erro],
    ["falha", true, "Nenhum e-mail de contador para receber a resposta"]);
  assert.equal((await c.pendencias(padaria, FEV, c.funcionario)).ultimo_erro, r.erro);

  await perfil(PERFIS.ADMIN_CLIENTE);
  await c.rodar(dia(2));
  assert.equal(smtp.enviados.length, 1);
  assert.equal(smtp.enviados[0].replyTo.address, c.admin.email);
});
