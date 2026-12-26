// API das guias (#801) com banco real. Roda só com o banco descartável: `npm test -- guias-api` na raiz.
// Vencimentos, conferidos no calendário de 2026: 20/07 é segunda e 20/10 é terça; 20/09 é domingo (21/09);
// 20/11 é sexta e feriado nacional (segunda 23/11); 20/12 é domingo (21/12).
import test, { beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { inflateSync } from "node:zlib";
import { criarCenarioBanco, resetarBanco, lerTabela } from "./helpers/banco.js";
import { iniciarApiTeste } from "./helpers/http.js";
import { comStorageDescartavel } from "./helpers/servicos-externos.js";
import { PERFIS } from "../src/config/perfis.js";
import { varrearAlertasObrigacoes } from "../src/services/obrigacoes-alertas.service.js";

beforeEach(resetarBanco);
after(resetarBanco);

const CNPJ = "11222333000181";
const OUTRO_CNPJ = "11444777000161";
const TERCEIRO_CNPJ = "22333444000181";
const PDF = Buffer.from("%PDF-1.4\n% comprovante sintetico\n");

const cenarioDe = (nome, fn) => test(nome, { timeout: 90_000 }, (t) => comStorageDescartavel(() => fn(t)));

async function montar(t) {
  const cenario = criarCenarioBanco();
  const banco = cenario.banco;
  const criarCliente = async (nome, cnpj) => {
    const cliente = await cenario.criarCliente({ nome });
    await ok(banco.from("clientes").update({ cnpj, regime_tributario: "simples_nacional" }).eq("id", cliente.id));
    return cliente;
  };
  const cliente = await criarCliente("Padaria Modelo Ltda", CNPJ);
  const outro = await criarCliente("Oficina Exemplo Ltda", OUTRO_CNPJ);
  const usuario = (dono, perfil) => cenario.criarUsuario({ clienteId: dono.id, perfil });
  const admin = await usuario(cliente, PERFIS.ADMIN_CLIENTE);
  const funcionario = await usuario(cliente, PERFIS.FUNCIONARIO);
  const intruso = await usuario(outro, PERFIS.ADMIN_CLIENTE);
  const equipe = await usuario(outro, PERFIS.ADMIN_EFFICIENCE);
  const api = await iniciarApiTeste();
  t.after(() => api.fechar());

  const chamar = (rota, metodo = "GET", { quem = admin, corpo, formulario } = {}) =>
    api.requisitar(rota, { usuario: quem, metodo, corpo, formulario });

  const apurar = async (mes, valor, campos = {}) => (await ok(banco.from("apuracoes").insert({
    cliente_id: cliente.id, periodo_mes: mes, periodo_ano: 2026, regime: "simples_nacional", anexo: "III",
    rbt12_usado: 120000, receita_mes: 10000, aliquota_efetiva: 0.06, valor_calculado: valor, status: "rascunho",
    ...campos,
  }).select().single()));
  const aprovada = (mes, valor, campos) => apurar(mes, valor, {
    status: "aprovado", aprovado_por: "teste@example.invalid", aprovado_em: new Date().toISOString(), ...campos,
  });
  const aprovar = async (apuracao) => {
    const resposta = await chamar(`/apuracoes/${apuracao.id}/aprovar`, "PATCH");
    assert.equal(resposta.status, 200, JSON.stringify(resposta.corpo));
    assert.equal(resposta.corpo.status, "aprovado");
    return resposta.corpo;
  };
  const listar = async (filtro = "") => (await chamar(`/guias${filtro}`)).corpo;
  // A aprovação não devolve a guia: ela é buscada pela listagem.
  const guiaDe = async (apuracaoId) => (await listar()).guias.find((g) => g.apuracao_id === apuracaoId);
  const emitir = async (apuracao) => {
    await aprovar(apuracao);
    return guiaDe(apuracao.id);
  };
  const emitida = async (mes, valor, campos) => emitir(await apurar(mes, valor, campos));
  const reabrir = (apuracaoId, corpo = { motivo: "Receita lançada errada" }, quem = admin) =>
    chamar(`/apuracoes/${apuracaoId}/reabrir`, "POST", { corpo, quem });
  const pagar = (guiaId, opcoes = {}) =>
    chamar(`/guias/${guiaId}/pagar`, "PATCH", { quem: opcoes.quem, formulario: formulario("comprovante", opcoes) });
  const anexar = (guiaId, campos, opcoes = {}) =>
    chamar(`/guias/${guiaId}/documento-oficial`, "PUT", {
      quem: opcoes.quem, formulario: formulario("documento", { ...opcoes, campos }),
    });
  const arquivos = async (guiaId) => {
    const lista = await ok(banco.storage.from("guias").list(`clientes/${cliente.id}/${guiaId}`));
    return lista.map((a) => a.name);
  };
  const tabela = (nome) => lerTabela(banco, nome, "criado_em");
  return {
    banco, cliente, outro, admin, funcionario, intruso, equipe, chamar, apurar, aprovada, aprovar, emitida, emitir, guiaDe,
    listar, reabrir, pagar, anexar, arquivos, tabela,
  };
}

async function ok(consulta) {
  const { data, error } = await consulta;
  assert.equal(error, null, error?.message);
  return data;
}

function formulario(campo, { bytes = PDF, tipo = "application/pdf", semArquivo = false, campos = {} } = {}) {
  const dados = new FormData();
  if (!semArquivo) dados.append(campo, new Blob([bytes], { type: tipo }), "arquivo");
  for (const [nome, valor] of Object.entries(campos)) dados.append(nome, valor);
  return dados;
}

// Texto desenhado num PDF do pdfkit: strings hexadecimais dentro de cada operador TJ.
function textoDoPdf(pdf) {
  const linhas = [];
  for (let inicio = pdf.indexOf("stream\n"); inicio !== -1; inicio = pdf.indexOf("stream\n", inicio + 1)) {
    const fim = pdf.indexOf("endstream", inicio);
    let conteudo;
    try { conteudo = inflateSync(pdf.subarray(inicio + 7, fim)).toString("latin1"); } catch { continue; }
    for (const [, array] of conteudo.matchAll(/\[(.*?)\] TJ/g)) {
      linhas.push([...array.matchAll(/<([0-9a-f]*)>/g)].map(([, hex]) => Buffer.from(hex, "hex").toString("latin1")).join(""));
    }
  }
  return linhas.join("\n").replaceAll("\u00a0", " ");
}

const resumo = (g) => [g.periodo_mes, g.status, g.valor, g.valor_diferido, g.valor_total, g.vencimento];

cenarioDe("#801: aprovar emite o DAS com valor, vencimento, obrigação e evento; repetir não duplica", async (t) => {
  const c = await montar(t);
  const agosto = await c.apurar(8, 1234.56);
  const resposta = await c.aprovar(agosto);
  // A resposta da aprovação continua sendo só a linha da apuração.
  assert.deepEqual(resposta, (await c.tabela("apuracoes"))[0]);
  const corpo = { guia: await c.guiaDe(agosto.id) };
  assert.deepEqual(resumo(corpo.guia), [8, "pendente", 1234.56, 0, 1234.56, "2026-09-21"]);
  assert.deepEqual(
    [corpo.guia.tipo, corpo.guia.cnpj, corpo.guia.nome_contribuinte, corpo.guia.apuracao_id, corpo.guia.criado_por],
    ["das", CNPJ, "Padaria Modelo Ltda", agosto.id, c.admin.id],
  );
  assert.deepEqual(corpo.guia.memoria, {
    receita_mes: 10000, rbt12: 120000, anexo: "III", aliquota_efetiva: 0.06, folha12: null, fator_r: null,
  });

  const editada = await c.emitida(9, 800, { valor_editado: 321.45 });
  assert.deepEqual(resumo(editada), [9, "pendente", 321.45, 0, 321.45, "2026-10-20"]);
  assert.equal((await c.emitida(6, 100)).vencimento, "2026-07-20");
  assert.equal((await c.emitida(10, 100)).vencimento, "2026-11-23");
  assert.equal((await c.emitida(11, 100)).vencimento, "2026-12-21");

  assert.equal((await c.chamar(`/apuracoes/${agosto.id}/aprovar`, "PATCH")).status, 409);
  const repetida = await c.chamar(`/apuracoes/${agosto.id}/guia`, "POST");
  assert.equal(repetida.status, 200, JSON.stringify(repetida.corpo));
  assert.equal(repetida.corpo.guia.id, corpo.guia.id);

  const eventos = await c.tabela("eventos");
  assert.equal(eventos.length, 5);
  assert.ok(eventos.every((e) => e.sucesso && e.cliente_id === c.cliente.id));
  assert.equal(eventos[0].descricao, "Guia de conferência do DAS 08/2026 gerada");
  assert.equal((await c.tabela("obrigacoes")).length, 5);

  const { guias, sem_guia } = await c.listar();
  assert.deepEqual(guias.map((g) => g.vencimento), ["2026-07-20", "2026-09-21", "2026-10-20", "2026-11-23", "2026-12-21"]);
  assert.deepEqual(sem_guia, []);
  assert.deepEqual((await c.listar("?ano=2026&mes=8")).guias.map((g) => g.id), [corpo.guia.id]);
  assert.deepEqual((await c.listar("?tipo=darf_irrf")).guias, []);
  assert.deepEqual((await c.listar("?ano=2025")).guias, []);
  assert.equal((await c.listar("?status=pendente")).guias.length, 5); // inclui vencidas
  for (const filtro of ["mes=8", "ano=abc", "ano=2026&mes=13", "status=atrasada", "tipo=dctf", "clienteId=x"]) {
    const quem = filtro.startsWith("clienteId") ? c.equipe : c.admin;
    assert.equal((await c.chamar(`/guias?${filtro}`, "GET", { quem })).status, 400, filtro);
  }

  const pdf = await c.chamar(`/guias/${corpo.guia.id}/pdf`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get("content-disposition"), 'attachment; filename="conferencia_das_2026_08.pdf"');
  const texto = textoDoPdf(pdf.corpo);
  for (const trecho of ["NÃO USE PARA PAGAR", "11.222.333/0001-81", "R$ 1.234,56", "21/09/2026"]) {
    assert.ok(texto.includes(trecho), `${trecho}\n${texto}`);
  }
  assert.equal((await c.chamar("/guias/nao-uuid/pdf")).status, 400);
});

cenarioDe("#801: falha na emissão não desfaz a aprovação e a guia sai depois pela rota", async (t) => {
  const c = await montar(t);
  // Valor negativo faz a função do banco recusar: é a falha inesperada.
  const quebrada = await c.apurar(5, -1);
  await c.aprovar(quebrada);
  assert.deepEqual(await c.tabela("guias"), []);
  const gravada = (await c.tabela("apuracoes")).find((a) => a.id === quebrada.id);
  assert.equal(gravada.status, "aprovado");
  assert.equal((await c.chamar(`/apuracoes/${quebrada.id}/guia`, "POST")).status, 500);
  await ok(c.banco.from("apuracoes").delete().eq("id", quebrada.id));

  await ok(c.banco.from("clientes").update({ cnpj: null }).eq("id", c.cliente.id));
  const semCnpj = await c.apurar(8, 999, { valor_editado: 500 });
  await c.aprovar(semCnpj);
  await c.aprovar(await c.apurar(7, 0));
  let lista = await c.listar();
  assert.deepEqual(lista.guias, []);
  assert.deepEqual(lista.sem_guia.map((s) => [s.periodo_mes, s.valor]), [[7, 0], [8, 500]]);
  assert.match(lista.sem_guia[0].motivo, /zero/);
  assert.match(lista.sem_guia[1].motivo, /CNPJ/);
  assert.deepEqual((await c.listar("?tipo=darf_irrf")).sem_guia, []);
  assert.equal((await c.listar("?tipo=das")).sem_guia.length, 2);
  assert.deepEqual((await c.listar("?ano=2026&mes=8")).sem_guia.map((s) => s.apuracao_id), [semCnpj.id]);
  const recusada = await c.chamar(`/apuracoes/${semCnpj.id}/guia`, "POST");
  assert.equal(recusada.status, 422);
  assert.match(recusada.corpo.erro, /CNPJ/);

  await ok(c.banco.from("clientes").update({ cnpj: "11222333000100" }).eq("id", c.cliente.id)); // DV errado
  assert.equal((await c.chamar(`/apuracoes/${semCnpj.id}/guia`, "POST")).status, 422);
  await ok(c.banco.from("clientes").update({ cnpj: CNPJ }).eq("id", c.cliente.id));
  lista = await c.listar();
  assert.match(lista.sem_guia[1].motivo, /ainda não emitida/);
  const emitida = await c.chamar(`/apuracoes/${semCnpj.id}/guia`, "POST");
  assert.equal(emitida.status, 200, JSON.stringify(emitida.corpo));
  assert.deepEqual(resumo(emitida.corpo.guia), [8, "pendente", 500, 0, 500, "2026-09-21"]);
  assert.equal((await c.tabela("eventos")).length, 1);

  const presumido = await c.aprovada(6, 500, { regime: "lucro_presumido" });
  const fora = await c.chamar(`/apuracoes/${presumido.id}/guia`, "POST");
  assert.equal(fora.status, 422);
  assert.match(fora.corpo.erro, /Simples/);
  const rascunho = await c.apurar(4, 500);
  assert.equal((await c.chamar(`/apuracoes/${rascunho.id}/guia`, "POST")).status, 409);
  assert.equal((await c.chamar(`/apuracoes/${randomUUID()}/guia`, "POST")).status, 404);
});

cenarioDe("#801: valor abaixo de R$ 10,00 é somado, listado no PDF e bloqueia a reabertura depois de pago", async (t) => {
  const c = await montar(t);
  const julho = await c.apurar(7, 6);
  assert.equal((await c.emitir(julho)).status, "diferida");
  const agosto = await c.apurar(8, 900);
  const guia = await c.emitir(agosto);
  assert.deepEqual(resumo(guia), [8, "pendente", 900, 6, 906, "2026-09-21"]);

  const texto = textoDoPdf((await c.chamar(`/guias/${guia.id}/pdf`)).corpo);
  for (const trecho of ["VALORES DIFERIDOS", "Julho/2026", "R$ 6,00", "R$ 906,00", "DAS Avulso"]) {
    assert.ok(texto.includes(trecho), `${trecho}\n${texto}`);
  }

  assert.equal((await c.pagar(guia.id)).status, 200);
  for (const apuracao of [julho, agosto]) {
    const resposta = await c.reabrir(apuracao.id);
    assert.equal(resposta.status, 409);
    assert.match(resposta.corpo.erro, /retificação/);
  }
  assert.ok((await c.tabela("apuracoes")).every((a) => a.status === "aprovado"));
  // Guia paga com dado diferente não é substituída.
  await ok(c.banco.from("clientes").update({ cnpj: TERCEIRO_CNPJ }).eq("id", c.cliente.id));
  assert.equal((await c.chamar(`/apuracoes/${agosto.id}/guia`, "POST")).status, 409);
});

cenarioDe("#801: competência anterior pequena aprovada depois recalcula a guia e deixa o documento oficial para trás", async (t) => {
  const c = await montar(t);
  const agosto = await c.emitida(8, 900);
  const anexada = await c.anexar(agosto.id, { valor: "900.00", numero: "DOC-SINTETICO-2" });
  assert.equal(anexada.status, 200, JSON.stringify(anexada.corpo));
  const arquivoOficial = await c.arquivos(agosto.id);
  assert.equal(arquivoOficial.length, 1);

  await c.aprovar(await c.apurar(7, 6));

  const [vigente] = (await c.listar("?ano=2026&mes=8")).guias;
  assert.notEqual(vigente.id, agosto.id);
  assert.deepEqual(resumo(vigente), [8, "pendente", 900, 6, 906, "2026-09-21"]);
  assert.equal(vigente.documento_oficial_path, null);
  assert.match(vigente.aviso, /documento oficial/);
  assert.equal(vigente.obrigacao_id, agosto.obrigacao_id);
  assert.equal((await c.tabela("obrigacoes")).length, 1);
  assert.equal((await c.chamar(`/guias/${vigente.id}/documento-oficial`)).status, 404);
  assert.deepEqual(await c.arquivos(agosto.id), arquivoOficial);
  assert.deepEqual((await c.chamar(`/guias/${agosto.id}/documento-oficial`)).corpo, PDF);
});

cenarioDe("#801: o alerta de vencimento das obrigações cobre a guia pendente e para depois de paga", async (t) => {
  const c = await montar(t);
  await c.aprovar(await c.apurar(8, 500)); // vence 21/09/2026
  const [guia] = (await c.listar()).guias;
  const alertar = async (dia) => {
    const avisos = [];
    await varrearAlertasObrigacoes({
      supabase: c.banco, hoje: new Date(`${dia}T12:00:00-03:00`),
      criarNotificacao: async (...dados) => { avisos.push(JSON.stringify(dados)); },
    });
    return avisos;
  };
  const avisos = await alertar("2026-09-14"); // 7 dias antes
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /DAS 08\/2026/);
  assert.equal((await c.pagar(guia.id)).status, 200);
  assert.deepEqual(await alertar("2026-09-18"), []); // 3 dias antes, já paga
});

cenarioDe("#801: CNPJ corrigido no cadastro leva o diferido junto, somado ou não", async (t) => {
  const c = await montar(t);
  const trocarCnpj = (cnpj) => ok(c.banco.from("clientes").update({ cnpj }).eq("id", c.cliente.id));
  await c.aprovar(await c.apurar(5, 3));
  await c.aprovar(await c.apurar(6, 4));
  await trocarCnpj(TERCEIRO_CNPJ);
  const julho = await c.apurar(7, 900);
  await c.aprovar(julho);
  const situacao = async () => (await c.listar()).guias
    .map((g) => [g.cnpj, g.periodo_mes, g.status, g.valor_total]).sort((a, b) => a[1] - b[1]);
  const esperado = (cnpj) => [[cnpj, 5, "diferida", 3], [cnpj, 6, "diferida", 4], [cnpj, 7, "pendente", 907]];
  assert.deepEqual(await situacao(), esperado(TERCEIRO_CNPJ));

  // Já somado: reemitir a guia no CNPJ certo não perde os 7,00.
  await trocarCnpj(CNPJ);
  assert.equal((await c.chamar(`/apuracoes/${julho.id}/guia`, "POST")).status, 200);
  assert.deepEqual(await situacao(), esperado(CNPJ));
  assert.equal((await c.tabela("obrigacoes")).length, 1);
});

cenarioDe("#801: caminho de arquivo de outro escritório gravado na guia não é baixado", async (t) => {
  const c = await montar(t);
  await c.aprovar(await c.apurar(8, 500));
  const [guia] = (await c.listar()).guias;
  const alheio = `clientes/${c.outro.id}/${randomUUID()}/comprovante_${randomUUID()}.pdf`;
  await ok(c.banco.storage.from("guias").upload(alheio, PDF, { contentType: "application/pdf", upsert: true }));
  const desvio = `clientes/${c.cliente.id}/../${alheio.slice("clientes/".length)}`;
  for (const caminho of [alheio, desvio, desvio.replace("..", "%2e%2e")]) {
    await ok(c.banco.from("guias").update({ documento_oficial_path: caminho, comprovante_path: caminho }).eq("id", guia.id));
    for (const rota of ["documento-oficial", "comprovante"]) {
      assert.equal((await c.chamar(`/guias/${guia.id}/${rota}`)).status, 404, `${rota} ${caminho}`);
    }
  }
});

cenarioDe("#801: reabrir, corrigir e aprovar de novo deixa uma guia vigente; a obrigação fica travada no meio", async (t) => {
  const c = await montar(t);
  const agosto = await c.apurar(8, 500);
  const primeira = await c.emitir(agosto);
  await c.aprovada(9, 100);

  assert.equal((await c.reabrir(agosto.id, { motivo: "x" }, c.funcionario)).status, 403);
  assert.equal((await c.reabrir(agosto.id, {})).status, 400);
  assert.equal((await c.reabrir(agosto.id, { motivo: "a".repeat(501) })).status, 400);
  const reaberta = await c.reabrir(agosto.id);
  assert.equal(reaberta.status, 200, JSON.stringify(reaberta.corpo));
  assert.equal(reaberta.corpo.apuracao.status, "rascunho");
  assert.equal(reaberta.corpo.apuracao.historico_edicoes[0].editado_por, c.admin.email);
  assert.deepEqual(reaberta.corpo.competencias_a_revisar.map((a) => [a.periodo_ano, a.periodo_mes]), [[2026, 9]]);
  assert.equal((await c.reabrir(agosto.id)).status, 409);

  assert.deepEqual((await c.listar("?ano=2026&mes=8")).guias, []);
  assert.deepEqual((await c.listar("?status=substituida")).guias.map((g) => g.id), [primeira.id]);
  const excluir = await c.chamar(`/apuracoes/${agosto.id}`, "DELETE");
  assert.equal(excluir.status, 409);
  assert.match(excluir.corpo.erro, /histórico de guia/);
  const pdf = await c.chamar(`/guias/${primeira.id}/pdf`);
  assert.ok(textoDoPdf(pdf.corpo).includes("GUIA SUBSTITUÍDA"));

  const rota = `/obrigacoes/${primeira.obrigacao_id}`;
  assert.equal((await c.chamar(`${rota}/concluir`, "PATCH", { formulario: formulario("comprovante") })).status, 409);
  assert.equal((await c.chamar(rota, "PATCH", { corpo: { nome: "outro" } })).status, 409);
  assert.equal((await c.chamar(rota, "DELETE")).status, 409);
  const [obrigacao] = await c.tabela("obrigacoes");
  assert.deepEqual([obrigacao.id, obrigacao.status], [primeira.obrigacao_id, "pendente"]);

  const editada = await c.chamar(`/apuracoes/${agosto.id}`, "PATCH", { corpo: { valor_editado: 650.1, motivo: "Ajuste" } });
  assert.equal(editada.status, 200, JSON.stringify(editada.corpo));
  const nova = await c.emitir(agosto);
  assert.deepEqual(resumo(nova), [8, "pendente", 650.1, 0, 650.1, "2026-09-21"]);
  assert.equal(nova.obrigacao_id, primeira.obrigacao_id);
  assert.deepEqual((await c.listar("?ano=2026&mes=8")).guias.map((g) => g.id), [nova.id]);
  assert.equal((await c.tabela("obrigacoes")).length, 1);
});

cenarioDe("#801: obrigação que sobrou de reabertura com valor zero e sem CNPJ diz o que fazer", async (t) => {
  const c = await montar(t);
  const agosto = await c.apurar(8, 80);
  await c.aprovar(agosto);
  assert.equal((await c.reabrir(agosto.id)).status, 200);
  await c.chamar(`/apuracoes/${agosto.id}`, "PATCH", { corpo: { valor_editado: 0, motivo: "Sem receita" } });
  await ok(c.banco.from("clientes").update({ cnpj: null }).eq("id", c.cliente.id));
  await c.aprovar(agosto);
  assert.match((await c.listar()).sem_guia[0].motivo, /obrigação.*informe o CNPJ/);

  await ok(c.banco.from("clientes").update({ cnpj: CNPJ }).eq("id", c.cliente.id));
  assert.equal((await c.chamar(`/apuracoes/${agosto.id}/guia`, "POST")).status, 200);
  assert.deepEqual(await c.tabela("obrigacoes"), []);
  assert.doesNotMatch((await c.listar()).sem_guia[0].motivo, /obrigação/);
});

cenarioDe("#801: competências a revisar são só as aprovadas dos 12 meses seguintes; rascunho sem guia se exclui", async (t) => {
  const c = await montar(t);
  const base = await c.aprovada(7, 100, { periodo_ano: 2025 });
  await c.aprovada(6, 100, { periodo_ano: 2025 });
  await c.apurar(5, 100);
  await c.aprovada(8, 100, { periodo_ano: 2025 });
  await c.aprovada(7, 100);
  await c.aprovada(8, 100);
  const resposta = await c.reabrir(base.id);
  assert.equal(resposta.status, 200, JSON.stringify(resposta.corpo));
  assert.deepEqual(resposta.corpo.competencias_a_revisar.map((a) => [a.periodo_ano, a.periodo_mes]), [[2025, 8], [2026, 7]]);
  assert.equal((await c.chamar(`/apuracoes/${base.id}`, "DELETE")).status, 204);
});

cenarioDe("#801: documento oficial e pagamento, sem comprovante órfão nem sobrescrito", async (t) => {
  const c = await montar(t);
  const diferida = await c.emitida(7, 6);
  const guia = await c.emitida(8, 900); // total 906
  const oficial = { valor: "906.00", numero: "DOC-SINTETICO-1" };

  assert.equal((await c.chamar(`/guias/${guia.id}/documento-oficial`)).status, 404);
  assert.equal((await c.chamar(`/guias/${guia.id}/comprovante`)).status, 404);
  assert.equal((await c.anexar(guia.id, oficial, { tipo: "image/png" })).status, 400);
  assert.equal((await c.anexar(guia.id, oficial, { semArquivo: true })).status, 400);
  assert.equal((await c.anexar(guia.id, { numero: "1" })).status, 400);
  assert.equal((await c.anexar(guia.id, { valor: "906.00" })).status, 400);
  assert.equal((await c.anexar(diferida.id, oficial)).status, 409);
  assert.equal((await c.anexar(guia.id, oficial, { quem: c.funcionario })).status, 403);

  const divergente = await c.anexar(guia.id, { ...oficial, valor: "905.99" });
  assert.equal(divergente.status, 200, JSON.stringify(divergente.corpo));
  assert.ok(divergente.corpo.aviso_divergencia);
  const igual = await c.anexar(guia.id, oficial);
  assert.equal(igual.corpo.aviso_divergencia, null);
  assert.deepEqual([igual.corpo.documento_oficial_valor, igual.corpo.documento_oficial_numero], [906, "DOC-SINTETICO-1"]);
  assert.equal((await c.arquivos(guia.id)).length, 1);
  const baixado = await c.chamar(`/guias/${guia.id}/documento-oficial`, "GET", { quem: c.funcionario });
  assert.equal(baixado.status, 200);
  assert.deepEqual(baixado.corpo, PDF);

  assert.equal((await c.pagar(guia.id, { quem: c.funcionario })).status, 403);
  assert.equal((await c.pagar(guia.id, { semArquivo: true })).status, 400);
  assert.equal((await c.pagar(guia.id, { tipo: "text/plain" })).status, 400);
  for (const pago_em of ["2999-01-01", "2026-02-30", "10/12/2026"]) {
    assert.equal((await c.pagar(guia.id, { campos: { pago_em } })).status, 400, pago_em);
  }
  assert.equal((await c.pagar(diferida.id)).status, 409);
  // A função recusa depois do upload (usuário não é UUID): o arquivo enviado sai.
  assert.equal((await c.pagar(guia.id, { quem: { ...c.admin, id: "nao-e-uuid" } })).status, 500);
  assert.equal((await c.arquivos(guia.id)).length, 1);

  const simultaneos = await Promise.all([1, 2].map(() => c.pagar(guia.id, { campos: { pago_em: "2026-09-18" } })));
  assert.deepEqual(simultaneos.map((r) => r.status).sort(), [200, 409]);
  const paga = simultaneos.find((r) => r.status === 200).corpo;
  assert.deepEqual([paga.status, paga.pago_em, paga.paga_por], ["paga", "2026-09-18", c.admin.id]);
  assert.equal((await c.pagar(guia.id)).status, 409);
  assert.equal((await c.arquivos(guia.id)).length, 2); // oficial e um comprovante
  const comprovante = await c.chamar(`/guias/${guia.id}/comprovante`, "GET", { quem: c.funcionario });
  assert.deepEqual(comprovante.corpo, PDF);
  assert.equal((await c.tabela("obrigacoes")).find((o) => o.id === guia.obrigacao_id).status, "concluida");
  const descricoes = (await c.tabela("eventos")).map((e) => e.descricao);
  assert.deepEqual(descricoes.filter((d) => d.startsWith("Pagamento")), ["Pagamento da guia de DAS 08/2026 registrado"]);
});

cenarioDe("#801: obrigação da guia paga pelo mesmo caminho; obrigação comum segue como antes", async (t) => {
  const c = await montar(t);
  const guia = await c.emitida(8, 500);
  const rota = `/obrigacoes/${guia.obrigacao_id}`;
  assert.equal((await c.chamar(rota, "PATCH", { corpo: { data_vencimento: "2027-01-01" } })).status, 409);
  assert.equal((await c.chamar(rota, "DELETE")).status, 409);
  const concluida = await c.chamar(`${rota}/concluir`, "PATCH", { formulario: formulario("comprovante") });
  assert.equal(concluida.status, 200, JSON.stringify(concluida.corpo));
  assert.deepEqual([concluida.corpo.status, concluida.corpo.comprovante_path], ["concluida", null]);
  const [paga] = (await c.listar()).guias;
  assert.equal(paga.status, "paga");
  assert.ok(paga.comprovante_path.startsWith(`clientes/${c.cliente.id}/${guia.id}/`));
  assert.equal((await c.chamar(rota, "DELETE")).status, 409);

  // O bucket das obrigações comuns é criado fora das migrations.
  await c.banco.storage.createBucket("comprovantes", { public: true });
  const comum = await c.chamar("/obrigacoes", "POST", {
    corpo: { nome: "Alvará", tipo: "eventual", data_vencimento: "2027-03-01" },
  });
  assert.equal(comum.status, 201);
  const rotaComum = `/obrigacoes/${comum.corpo.id}`;
  assert.equal((await c.chamar(rotaComum, "PATCH", { corpo: { nome: "Alvará 2027" } })).status, 200);
  const feita = await c.chamar(`${rotaComum}/concluir`, "PATCH", { formulario: formulario("comprovante") });
  assert.equal(feita.status, 200, JSON.stringify(feita.corpo));
  assert.match(feita.corpo.comprovante_path, /\/object\/public\/comprovantes\//);
  assert.equal((await c.chamar(rotaComum, "DELETE")).status, 204);
});

cenarioDe("#801: outro escritório não lê, não escreve nem baixa; a equipe Efficience enxerga", async (t) => {
  const c = await montar(t);
  const agosto = await c.apurar(8, 500);
  const guia = await c.emitir(agosto);
  assert.equal((await c.anexar(guia.id, { valor: "500.00", numero: "1" })).status, 200);
  const outra = await c.emitida(9, 500);
  assert.equal((await c.pagar(outra.id)).status, 200);
  const doOutro = await c.apurar(8, 700, { cliente_id: c.outro.id });
  const dele = await c.chamar(`/apuracoes/${doOutro.id}/aprovar`, "PATCH", { quem: c.intruso });
  assert.equal(dele.status, 200, JSON.stringify(dele.corpo));
  const [guiaDele] = (await c.chamar("/guias", "GET", { quem: c.intruso })).corpo.guias;
  const antes = await c.tabela("guias");

  const como = { quem: c.intruso };
  const rotas = [
    ["GET", (id) => `/guias/${id}/pdf`, guia.id],
    ["GET", (id) => `/guias/${id}/documento-oficial`, guia.id],
    ["GET", (id) => `/guias/${id}/comprovante`, outra.id],
    ["POST", (id) => `/apuracoes/${id}/guia`, agosto.id],
  ];
  for (const [metodo, rota, id] of rotas) {
    const alheia = await c.chamar(rota(id), metodo, como);
    const inexistente = await c.chamar(rota(randomUUID()), metodo, como);
    assert.equal(alheia.status, 404, `${metodo} ${rota(":id")}`);
    assert.deepEqual(alheia.corpo, inexistente.corpo);
  }
  assert.equal((await c.reabrir(agosto.id, { motivo: "x" }, c.intruso)).status, 404);
  assert.equal((await c.pagar(guia.id, como)).status, 404);
  assert.equal((await c.anexar(guia.id, { valor: "1.00", numero: "2" }, como)).status, 404);
  assert.equal((await c.chamar(`/guias?clienteId=${c.cliente.id}`, "GET", como)).status, 404);
  const propria = (await c.chamar("/guias", "GET", como)).corpo;
  assert.deepEqual([propria.guias.map((g) => g.id), propria.sem_guia], [[guiaDele.id], []]);
  const obrigacao = `/obrigacoes/${guia.obrigacao_id}`;
  const comArquivo = { ...como, formulario: formulario("comprovante") };
  assert.equal((await c.chamar(`${obrigacao}/concluir`, "PATCH", comArquivo)).status, 404);
  assert.equal((await c.chamar(obrigacao, "PATCH", { ...como, corpo: { nome: "x" } })).status, 404);
  assert.equal((await c.chamar(obrigacao, "DELETE", como)).status, 404);
  assert.deepEqual(await c.tabela("guias"), antes);

  const leitura = { quem: c.funcionario };
  assert.equal((await c.chamar("/guias", "GET", leitura)).corpo.guias.length, 2);
  assert.equal((await c.chamar(`/guias/${guia.id}/pdf`, "GET", leitura)).status, 200);
  assert.equal((await c.chamar(`/apuracoes/${agosto.id}/guia`, "POST", leitura)).status, 403);

  const equipe = { quem: c.equipe };
  assert.equal((await c.chamar(`/guias?clienteId=${c.cliente.id}`, "GET", equipe)).corpo.guias.length, 2);
  assert.equal((await c.chamar(`/guias/${guia.id}/pdf`, "GET", equipe)).status, 200);
  assert.equal((await c.chamar(`/apuracoes/${agosto.id}/guia`, "POST", equipe)).status, 200);
});
