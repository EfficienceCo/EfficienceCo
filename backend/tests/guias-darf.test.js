// DARF de IRRF da folha (#801) com HTTP e banco reais. Roda só com o banco descartável:
// `npm test -- guias-darf` na raiz. Vencimentos (dia 20 do mês seguinte ao pagamento, ANTECIPADO
// se não útil), conferidos no calendário de 2026: 20/08 é quinta; 20/09 é domingo (18/09, sexta);
// 20/10 é terça; 20/11 é sexta e feriado nacional (19/11, quinta); 20/12 é domingo (18/12, sexta).
import test, { beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import ExcelJS from "exceljs";
import { criarCenarioBanco, resetarBanco, lerTabela } from "./helpers/banco.js";
import { iniciarApiTeste } from "./helpers/http.js";
import { comStorageDescartavel } from "./helpers/servicos-externos.js";
import { COLUNAS_FOLHA, COLUNA_CNPJ } from "../src/services/folha.service.js";
import { PERFIS } from "../src/config/perfis.js";

beforeEach(resetarBanco);
after(resetarBanco);

const CNPJ = "11222333000181";
const CNPJ_B = "11444777000161";
const CNPJ_OUTRO = "22333444000181";
const A = { empresa: "Padaria Modelo Ltda", cnpj: CNPJ };
const B = { empresa: "Mercearia Exemplo Ltda", cnpj: CNPJ_B };
const PDF = Buffer.from("%PDF-1.4\n% comprovante sintetico\n");

const cenarioDe = (nome, fn) => test(nome, { timeout: 90_000 }, (t) => comStorageDescartavel(() => fn(t)));

async function ok(consulta) {
  const { data, error } = await consulta;
  assert.equal(error, null, error?.message);
  return data;
}

async function montar(t) {
  const cenario = criarCenarioBanco();
  const banco = cenario.banco;
  const criarCliente = async (nome, cnpj) => {
    const cliente = await cenario.criarCliente({ nome });
    await ok(banco.from("clientes").update({ cnpj }).eq("id", cliente.id));
    return cliente;
  };
  const cliente = await criarCliente("Padaria Modelo Ltda", CNPJ);
  const outro = await criarCliente("Oficina Exemplo Ltda", CNPJ_OUTRO);
  await ok(banco.from("licencas").insert(
    [cliente, outro].map((c) => ({ cliente_id: c.id, token: randomUUID(), ativa: true, validade: null })),
  ));
  // O bucket das folhas é criado fora das migrations; pode sobrar de outro cenário.
  await banco.storage.createBucket("folhas-pagamento", { public: false });
  const usuario = (dono, perfil) => cenario.criarUsuario({ clienteId: dono.id, perfil });
  const admin = await usuario(cliente, PERFIS.ADMIN_CLIENTE);
  const funcionario = await usuario(cliente, PERFIS.FUNCIONARIO);
  const intruso = await usuario(outro, PERFIS.ADMIN_CLIENTE);
  const equipe = await usuario(outro, PERFIS.ADMIN_EFFICIENCE);
  const api = await iniciarApiTeste();
  t.after(() => api.fechar());
  const chamar = (rota, metodo = "GET", { quem = admin, corpo, formulario } = {}) =>
    api.requisitar(rota, { usuario: quem, metodo, corpo, formulario });

  // Folha gravada direto, para os valores de IRRF serem escritos à mão. `linhas`: [{ empresa, cnpj, ir }].
  async function folha(mes, linhas, { status = "concluido", data = null, dono = cliente } = {}) {
    const processamento = await ok(banco.from("processamentos_folha").insert({
      cliente_id: dono.id, mes_referencia: `${mes}-01`, status, data_pagamento: data,
      arquivo_origem_path: `clientes/${dono.id}/sintetica.xlsx`,
    }).select().single());
    await ok(banco.from("folha_calculos").insert(linhas.map(({ empresa, cnpj = null, ir }, i) => ({
      processamento_id: processamento.id, empresa, cnpj_empresa: cnpj, funcionario: `Pessoa Ficticia ${i}`,
      cpf: "12345678909", cargo: "Cargo", salario_bruto: 1000, dias_trabalhados: 30, valor_horas_extras: 0,
      valor_faltas: 0, desconto_vt: 0, base_calculo: 1000, inss: 0, fgts: 0, ir, liquido: 1000,
    }))));
    return processamento;
  }
  const pagamento = (p, data, quem = admin) =>
    chamar(`/folha/${p.id}/pagamento`, "PATCH", { quem, corpo: { data_pagamento: data } });
  const informar = async (p, data) => {
    const resposta = await pagamento(p, data);
    assert.equal(resposta.status, 200, JSON.stringify(resposta.corpo));
    return resposta.corpo;
  };
  // Conclusão real da folha (finalizarGeracaoSaida), de forma síncrona.
  const concluir = async (p, quem = funcionario) => {
    const resposta = await chamar(`/folha/${p.id}/gerar-saida`, "POST", { quem });
    assert.equal(resposta.status, 200, JSON.stringify(resposta.corpo));
  };
  const listar = async (filtro = "", quem = admin) => {
    const resposta = await chamar(`/guias${filtro}`, "GET", { quem });
    assert.equal(resposta.status, 200, JSON.stringify(resposta.corpo));
    return resposta.corpo;
  };
  const pagar = async (guia) => {
    const formulario = new FormData();
    formulario.append("comprovante", new Blob([PDF], { type: "application/pdf" }), "c.pdf");
    const resposta = await chamar(`/guias/${guia.id}/pagar`, "PATCH", { formulario });
    assert.equal(resposta.status, 200, JSON.stringify(resposta.corpo));
  };
  const processamento = (id) => ok(banco.from("processamentos_folha").select("*").eq("id", id).single());
  const eventosDeGuia = async () => (await lerTabela(banco, "eventos", "criado_em"))
    .filter((e) => e.descricao.startsWith("Guia"));
  return {
    banco, cliente, outro, admin, funcionario, intruso, equipe, chamar, folha, pagamento, informar, concluir,
    listar, pagar, processamento, eventosDeGuia,
  };
}

const resumo = (g) => [g.cnpj, g.periodo_mes, g.status, g.valor, g.vencimento];
const resumos = (guias) => guias.map(resumo).sort();
const pendencias = (lista) => lista.sem_guia.map((s) => [s.empresa, s.periodo_mes, s.valor]);

cenarioDe("#801 DARF: duas empresas e duas folhas pagas no mesmo mês somam por CNPJ; setembro pago em outubro", async (t) => {
  const c = await montar(t);
  const agosto = await c.folha("2026-08", [{ ...A, ir: 0.1 }, { ...A, ir: 0.2 }, { ...B, ir: 50 }]);
  const setembro = await c.folha("2026-09", [{ ...A, ir: 100.25 }]);

  let lista = await c.listar();
  assert.deepEqual(pendencias(lista).sort(), [[B.empresa, 8, 50], [A.empresa, 8, 0.3], [A.empresa, 9, 100.25]].sort());
  assert.ok(lista.sem_guia.every((s) => s.tipo === "darf_irrf" && /Falta a data/.test(s.motivo)));

  // Só agosto informado, pago em setembro: 20/09 é domingo, antecipa para sexta 18/09.
  const primeira = await c.informar(agosto, "2026-09-04");
  assert.deepEqual(resumos(primeira.guias), [
    [CNPJ, 9, "diferida", 0.3, "2026-10-20"], [CNPJ_B, 9, "pendente", 50, "2026-10-20"],
  ]);
  assert.deepEqual(primeira.pendencias, []);
  assert.equal(primeira.processamento.data_pagamento, "2026-09-04");

  // Salário de setembro pago em outubro: período 10, vence em novembro; 20/11 (sexta) é feriado: 19/11.
  const segunda = await c.informar(setembro, "2026-10-05");
  const outubro = segunda.guias.find((g) => g.periodo_mes === 10);
  assert.deepEqual(resumo(outubro), [CNPJ, 10, "pendente", 100.25, "2026-11-19"]);
  assert.equal(outubro.valor_diferido, 0.3);
  assert.deepEqual(
    [outubro.tipo, outubro.codigo_receita, outubro.periodo_ano, outubro.nome_contribuinte],
    ["darf_irrf", "0561", 2026, A.empresa],
  );

  // Agosto também pago em outubro: as duas folhas somam na mesma guia e setembro fica sem nada.
  const juntas = await c.informar(agosto, "2026-10-07");
  assert.deepEqual(resumos(juntas.guias), [
    [CNPJ, 10, "pendente", 100.55, "2026-11-19"], [CNPJ_B, 10, "pendente", 50, "2026-11-19"],
  ]);
  const vigente = juntas.guias.find((g) => g.cnpj === CNPJ);
  assert.deepEqual(vigente.memoria.folhas, [
    { mes_referencia: "2026-08-01", data_pagamento: "2026-10-07", valor: 0.3 },
    { mes_referencia: "2026-09-01", data_pagamento: "2026-10-05", valor: 100.25 },
  ]);
  lista = await c.listar();
  assert.deepEqual(resumos(lista.guias), resumos(juntas.guias));
  assert.deepEqual(lista.sem_guia, []);
  assert.equal((await c.chamar(`/guias/${vigente.id}/pdf`)).status, 200);

  const eventos = await c.eventosDeGuia();
  await c.informar(agosto, "2026-10-07"); // repetir não cria guia nem evento
  assert.equal((await c.eventosDeGuia()).length, eventos.length);
  assert.ok(eventos.some((e) => e.descricao === "Guia de conferência do DARF de IRRF 10/2026 gerada" && e.sucesso));
  assert.deepEqual((await c.listar()).guias.map((g) => g.id).sort(), juntas.guias.map((g) => g.id).sort());

  // Mesmo mês e valor, outro dia: a guia fica e a memória (PDF) acompanha a data.
  const outroDia = await c.informar(agosto, "2026-10-09");
  assert.equal(outroDia.guias.find((g) => g.cnpj === CNPJ).id, vigente.id);
  assert.equal(outroDia.guias.find((g) => g.cnpj === CNPJ).memoria.folhas[0].data_pagamento, "2026-10-09");
});

cenarioDe("#801 DARF: validação da data, estado da folha, troca de mês e null", async (t) => {
  const c = await montar(t);
  const setembro = await c.folha("2026-09", [{ ...A, ir: 200 }]);
  for (const data of [undefined, "", "2026-08-31", "2027-09-02", "2026-09-31", "05/10/2026", 20261005]) {
    assert.equal((await c.pagamento(setembro, data)).status, 400, String(data));
  }
  for (const status of ["pendente", "processando", "erro"]) {
    const naoConcluida = await c.folha("2026-09", [{ ...A, ir: 999 }], { status });
    assert.equal((await c.pagamento(naoConcluida, "2026-10-05")).status, 409, status);
  }
  assert.equal((await c.pagamento(setembro, "2026-10-05", c.funcionario)).status, 403);
  assert.equal((await c.processamento(setembro.id)).data_pagamento, null);

  await c.informar(setembro, "2027-09-01"); // 12 meses depois ainda vale
  await c.informar(setembro, "2026-09-01");
  // Processamento com erro (mais recente) não conta nem derruba a guia.
  assert.deepEqual(resumos((await c.listar()).guias), [[CNPJ, 9, "pendente", 200, "2026-10-20"]]);
  const trocada = await c.informar(setembro, "2026-11-01"); // 20/12 é domingo: 18/12
  assert.deepEqual(resumos(trocada.guias), [[CNPJ, 11, "pendente", 200, "2026-12-18"]]);
  assert.deepEqual(resumos((await c.listar()).guias), [[CNPJ, 11, "pendente", 200, "2026-12-18"]]);
  assert.equal((await c.listar("?status=substituida")).guias.length, 2);

  const retirada = await c.informar(setembro, null);
  assert.deepEqual(retirada.guias, []);
  const lista = await c.listar();
  assert.deepEqual(lista.guias, []);
  assert.deepEqual(pendencias(lista), [[A.empresa, 9, 200]]);
  assert.ok((await lerTabela(c.banco, "obrigacoes")).length === 0);
  // Refazer os PDFs de folha já concluída não devolve a data retirada.
  await c.concluir(setembro);
  assert.equal((await c.processamento(setembro.id)).data_pagamento, null);
});

cenarioDe("#801 DARF: reenvio substitui, planilha só da empresa B preserva a A e a data é herdada", async (t) => {
  const c = await montar(t);
  const completa = await c.folha("2026-07", [{ ...A, ir: 300 }, { ...B, ir: 80 }]);
  await c.informar(completa, "2026-07-31");
  assert.deepEqual(resumos((await c.listar()).guias), [
    [CNPJ, 7, "pendente", 300, "2026-08-20"], [CNPJ_B, 7, "pendente", 80, "2026-08-20"],
  ]);

  const reenvio = await c.folha("2026-07", [{ ...A, ir: 310 }], { status: "calculado" });
  await c.concluir(reenvio);
  assert.equal((await c.processamento(reenvio.id)).data_pagamento, "2026-07-31");
  const soB = await c.folha("2026-07", [{ ...B, ir: 95 }], { status: "calculado" });
  await c.concluir(soB);
  assert.deepEqual(resumos((await c.listar()).guias), [
    [CNPJ, 7, "pendente", 310, "2026-08-20"], [CNPJ_B, 7, "pendente", 95, "2026-08-20"],
  ]);

  // Cada empresa herda a data da própria folha, e não a da planilha mais nova do mês.
  await c.informar(soB, "2026-08-03");
  const outraA = await c.folha("2026-07", [{ ...A, ir: 320 }], { status: "calculado" });
  await c.concluir(outraA);
  assert.equal((await c.processamento(outraA.id)).data_pagamento, "2026-07-31");

  // Empresa nova no mês não herda a data de outra: vira pendência até informarem a dela.
  const nova = await c.folha("2026-07", [{ empresa: "Loja Nova Ltda", cnpj: CNPJ_OUTRO, ir: 60 }], { status: "calculado" });
  await c.concluir(nova);
  assert.equal((await c.processamento(nova.id)).data_pagamento, null);
  assert.deepEqual(pendencias(await c.listar()), [["Loja Nova Ltda", 7, 60]]);
  await c.banco.from("folha_relatorios").delete().eq("processamento_id", nova.id);
  await ok(c.banco.from("folha_calculos").delete().eq("processamento_id", nova.id));

  // Folha da A enviada por engano: null devolve a anterior e a pendência diz o que há.
  await c.informar(outraA, null);
  const lista = await c.listar();
  assert.deepEqual(resumos(lista.guias), [
    [CNPJ, 7, "pendente", 310, "2026-08-20"], [CNPJ_B, 8, "pendente", 95, "2026-09-18"],
  ]);
  assert.deepEqual(pendencias(lista), [[A.empresa, 7, 320]]);
  assert.match(lista.sem_guia[0].motivo, /usa a anterior/);

  // Empresa que deixa de ter IRRF: a guia vigente sai.
  const zerada = await c.folha("2026-07", [{ ...A, ir: 0 }], { status: "calculado" });
  await c.concluir(zerada);
  const final = await c.listar();
  assert.deepEqual(resumos(final.guias), [[CNPJ_B, 8, "pendente", 95, "2026-09-18"]]);
  assert.deepEqual(final.sem_guia, []);
});

cenarioDe("#801 DARF: planilha com empresas pagas em dias diferentes não herda data nem repete DARF pago", async (t) => {
  const c = await montar(t);
  const soA = await c.folha("2026-07", [{ ...A, ir: 300 }]);
  await c.informar(soA, "2026-08-05");
  const soB = await c.folha("2026-07", [{ ...B, ir: 80 }]);
  await c.informar(soB, "2026-07-31");
  await c.pagar((await c.listar("?ano=2026&mes=8")).guias[0]);

  const juntas = await c.folha("2026-07", [{ ...A, ir: 300 }, { ...B, ir: 80 }], { status: "calculado" });
  await c.concluir(juntas);
  assert.equal((await c.processamento(juntas.id)).data_pagamento, null);
  const lista = await c.listar();
  assert.deepEqual(resumos(lista.guias), [
    [CNPJ, 8, "paga", 300, "2026-09-18"], [CNPJ_B, 7, "pendente", 80, "2026-08-20"],
  ]);
  assert.ok(lista.guias.every((g) => g.aviso === null));
  assert.deepEqual(pendencias(lista).sort(), [[A.empresa, 7, 300], [B.empresa, 7, 80]].sort());
  // À mão, a data que repetiria o DARF pago é recusada.
  assert.equal((await c.pagamento(juntas, "2026-07-31")).status, 409);
});

cenarioDe("#801 DARF: cliente renomeado não derruba a guia nem o prazo da folha sem cnpj_empresa", async (t) => {
  const c = await montar(t);
  const julho = await c.folha("2026-07", [{ empresa: A.empresa, ir: 300 }]);
  await c.informar(julho, "2026-07-31");
  await ok(c.banco.from("clientes").update({ nome: "Padaria Renomeada Ltda" }).eq("id", c.cliente.id));
  const soB = await c.folha("2026-07", [{ ...B, ir: 80 }]);
  await c.informar(soB, "2026-07-31");
  const lista = await c.listar();
  assert.deepEqual(resumos(lista.guias), [
    [CNPJ, 7, "pendente", 300, "2026-08-20"], [CNPJ_B, 7, "pendente", 80, "2026-08-20"],
  ]);
  assert.deepEqual(pendencias(lista), [[A.empresa, 7, 300]]);
  assert.match(lista.sem_guia[0].motivo, /CNPJ/);
  assert.equal((await lerTabela(c.banco, "obrigacoes")).length, 2);

  // Outra folha paga no mesmo mês, com CNPJ: a soma parcial não reduz a guia já emitida.
  const junho = await c.folha("2026-06", [{ ...A, ir: 200 }]);
  await c.informar(junho, "2026-07-03");
  assert.deepEqual(resumos((await c.listar()).guias), resumos(lista.guias));
  await c.informar(junho, null);

  // Retirar a folha de propósito continua cancelando a guia.
  await c.informar(julho, null);
  assert.deepEqual(resumos((await c.listar()).guias), [[CNPJ_B, 7, "pendente", 80, "2026-08-20"]]);
});

cenarioDe("#801 DARF: guia paga bloqueia a mudança de data e o reprocessamento só avisa, uma vez", async (t) => {
  const c = await montar(t);
  const julho = await c.folha("2026-07", [{ ...A, ir: 6 }]);
  const agosto = await c.folha("2026-08", [{ ...A, ir: 400 }]);
  await c.informar(julho, "2026-07-31");
  await c.informar(agosto, "2026-08-31");
  const guia = (await c.listar("?mes=8&ano=2026")).guias[0];
  assert.deepEqual([guia.valor, guia.valor_diferido, guia.vencimento], [400, 6, "2026-09-18"]);
  await c.pagar(guia);

  // A paga (agosto) e a diferida já somada nela (julho) não mudam.
  for (const [p, data] of [[agosto, "2026-09-01"], [agosto, null], [julho, null], [julho, "2026-08-02"]]) {
    const resposta = await c.pagamento(p, data);
    assert.equal(resposta.status, 409, `${p.mes_referencia} ${data}`);
    assert.match(resposta.corpo.erro, /retificação/);
  }
  assert.equal((await c.processamento(agosto.id)).data_pagamento, "2026-08-31");
  assert.equal((await c.processamento(julho.id)).data_pagamento, "2026-07-31");
  await c.informar(agosto, "2026-08-28"); // mesmo mês: nada da guia paga muda

  const reenvio = await c.folha("2026-08", [{ ...A, ir: 1450.5 }], { status: "calculado" });
  await c.concluir(reenvio);
  await c.concluir(reenvio);
  const [paga] = (await c.listar("?mes=8&ano=2026")).guias;
  assert.deepEqual([paga.id, paga.status, paga.valor], [guia.id, "paga", 400]);
  assert.equal(paga.aviso, "Folha reprocessada depois do pagamento: IRRF atual de 08/2026 é R$ 1.450,50.");
  assert.deepEqual((await c.listar("?tipo=darf_irrf")).sem_guia, []);

  const terceiro = await c.folha("2026-08", [{ ...A, ir: 401 }], { status: "calculado" });
  await c.concluir(terceiro);
  assert.equal(
    (await c.listar("?mes=8&ano=2026")).guias[0].aviso,
    "Folha reprocessada depois do pagamento: IRRF atual de 08/2026 é R$ 401,00.",
  );
});

cenarioDe("#801 DARF: empresa sem CNPJ, diferido, filtros e mais de 1000 linhas", async (t) => {
  const c = await montar(t);
  const grande = await c.folha("2026-06", [
    ...Array.from({ length: 1100 }, () => ({ ...A, ir: 1.01 })),
    { empresa: "Loja Sem Cadastro", ir: 70 }, { empresa: "Outra Sem Imposto", ir: 0 },
  ]);
  const resposta = await c.informar(grande, "2026-06-30");
  assert.deepEqual(resumos(resposta.guias), [[CNPJ, 6, "pendente", 1111, "2026-07-20"]]);
  assert.deepEqual(resposta.pendencias.map((p) => [p.empresa, p.periodo_mes, p.valor]), [["Loja Sem Cadastro", 6, 70]]);
  let lista = await c.listar();
  assert.deepEqual(pendencias(lista), [["Loja Sem Cadastro", 6, 70]]);
  assert.match(lista.sem_guia[0].motivo, /CNPJ/);
  assert.equal((await c.listar("?tipo=darf_irrf&ano=2026&mes=6")).sem_guia.length, 1);
  assert.deepEqual((await c.listar("?tipo=das")).sem_guia, []);
  assert.deepEqual((await c.listar("?ano=2026&mes=7")).sem_guia, []);

  // Sem cnpj_empresa, o nome do cliente liga ao CNPJ do cadastro. Abaixo de R$ 10,00 fica diferido.
  const pequena = await c.folha("2026-07", [{ empresa: A.empresa, ir: 9.99 }]);
  const diferida = await c.informar(pequena, "2026-07-15");
  assert.deepEqual(resumos(diferida.guias), [[CNPJ, 7, "diferida", 9.99, "2026-08-20"]]);
  const agosto = await c.folha("2026-08", [{ ...A, ir: 25 }]);
  const somada = await c.informar(agosto, "2026-08-14");
  assert.deepEqual([somada.guias[0].valor, somada.guias[0].valor_diferido, somada.guias[0].valor_total], [25, 9.99, 34.99]);

  // Guia que não saiu aparece como pendência, e informar a data de novo a emite.
  await ok(c.banco.from("guias").delete().eq("cliente_id", c.cliente.id).eq("periodo_mes", 6));
  lista = await c.listar("?ano=2026&mes=6&tipo=darf_irrf");
  assert.deepEqual(pendencias(lista), [["Loja Sem Cadastro", 6, 70], [A.empresa, 6, 1111]]);
  assert.match(lista.sem_guia[1].motivo, /ainda não emitida/);
  await c.informar(grande, "2026-06-30");
  assert.equal((await c.listar("?ano=2026&mes=6")).sem_guia.length, 1);
});

cenarioDe("#801 DARF: outro escritório recebe 404 e não entra na soma", async (t) => {
  const c = await montar(t);
  const minha = await c.folha("2026-09", [{ ...A, ir: 150 }]);
  const alheia = await c.folha("2026-09", [{ empresa: "Oficina Exemplo Ltda", cnpj: CNPJ_OUTRO, ir: 75 }], {
    dono: c.outro, data: "2026-09-10",
  });
  const negada = await c.pagamento(minha, "2026-10-05", c.intruso);
  const inexistente = await c.pagamento({ id: randomUUID() }, "2026-10-05", c.intruso);
  assert.equal(negada.status, 404);
  assert.deepEqual(negada.corpo, inexistente.corpo);
  assert.equal((await c.processamento(minha.id)).data_pagamento, null);
  assert.equal((await c.pagamento(alheia, "2026-09-11", c.admin)).status, 404);

  // A equipe Efficience enxerga os dois, e cada guia fica no seu cliente.
  assert.equal((await c.pagamento(minha, "2026-10-05", c.equipe)).status, 200);
  const todas = await lerTabela(c.banco, "guias", "criado_em");
  assert.deepEqual(todas.map((g) => [g.cliente_id, g.cnpj, g.valor]), [[c.cliente.id, CNPJ, 150]]);
  assert.deepEqual(pendencias(await c.listar("", c.intruso)), [["Oficina Exemplo Ltda", 9, 75]]);
});

async function planilha(linhas) {
  const pasta = new ExcelJS.Workbook();
  const aba = pasta.addWorksheet("Folha");
  aba.columns = [...COLUNAS_FOLHA, COLUNA_CNPJ];
  for (const linha of linhas) {
    aba.addRow({
      funcionario: "Pessoa Ficticia", cpf: "12345678909", cargo: "Cargo", dias_trabalhados: 30, horas_extras: 0,
      faltas: 0, adiantamento: 0, num_dependentes: 0, vale_transporte: "nao", ...linha,
    });
  }
  return Buffer.from(await pasta.xlsx.writeBuffer());
}

async function aguardar(condicao) {
  const limite = Date.now() + 40_000;
  for (;;) {
    const achado = await condicao();
    if (achado) return achado;
    assert.ok(Date.now() < limite, "tempo esgotado esperando o pipeline");
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

cenarioDe("#801 DARF: upload de funcionário recalcula a guia só com as folhas do próprio escritório", async (t) => {
  const c = await montar(t);
  // Outro escritório com folha paga no mesmo mês: o recálculo roda com a identidade de serviço.
  await c.folha("2026-09", [{ empresa: "Oficina Exemplo Ltda", cnpj: CNPJ_OUTRO, ir: 75 }], {
    dono: c.outro, data: "2026-10-02",
  });
  const anterior = await c.folha("2026-09", [{ ...A, ir: 100 }]);
  await c.informar(anterior, "2026-10-05");

  const formulario = new FormData();
  const tipo = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  // Bruto 8.000,00 em 2026: INSS 921,51; base 7.078,49; IRRF 27,5% - 908,73 = 1.037,85.
  const arquivo = await planilha([{ empresa: A.empresa, cnpj_empresa: CNPJ, salario_bruto: 8000 }]);
  formulario.append("planilha", new Blob([arquivo], { type: tipo }), "folha.xlsx");
  formulario.append("mes_referencia", "2026-09");
  const envio = await c.chamar("/folha/upload", "POST", { quem: c.funcionario, formulario });
  assert.equal(envio.status, 201, JSON.stringify(envio.corpo));

  const guia = await aguardar(async () => (await c.listar()).guias.find((g) => g.valor !== 100));
  assert.deepEqual(resumo(guia), [CNPJ, 10, "pendente", 1037.85, "2026-11-19"]);
  assert.equal((await c.processamento(envio.corpo.processamento_id)).data_pagamento, "2026-10-05");
  const darf = (await lerTabela(c.banco, "guias", "criado_em", { cliente_id: c.cliente.id }))
    .filter((g) => g.status !== "substituida");
  assert.deepEqual(darf.map(resumo), [resumo(guia)]);
  assert.equal((await c.pagamento({ id: envio.corpo.processamento_id }, "2026-10-06", c.funcionario)).status, 403);
  // O evento da guia é gravado com a identidade de serviço, apesar de o envio ser do funcionário.
  await aguardar(async () => (await c.eventosDeGuia()).length === 2);
});

cenarioDe("#801 DARF: falha no DARF não derruba a conclusão da folha", async (t) => {
  const c = await montar(t);
  // Data de 2019 gravada direto: a herança a copia e o banco recusa a guia (periodo_ano >= 2020).
  await c.folha("2026-09", [{ ...A, ir: 100 }], { data: "2019-01-05" });
  const nova = await c.folha("2026-09", [{ ...A, ir: 120 }], { status: "calculado" });
  await c.concluir(nova);
  const gravada = await c.processamento(nova.id);
  assert.deepEqual([gravada.status, gravada.saida_status, gravada.data_pagamento], ["concluido", "ok", "2019-01-05"]);
  const lista = await c.listar();
  assert.deepEqual(lista.guias, []);
  assert.deepEqual(pendencias(lista), [[A.empresa, 1, 120]]);
});
