import supabase from "../config/database.js";
import { contextoDb, servicoDb } from "../config/db-usuario.js";
import {
  gerarTemplateFolha,
  validarColunasPlanilha,
  lerLinhasPlanilha,
  calcularFolhaLinhas,
  resolverTabelaFolha,
  TabelaFolhaAusenteError,
  gerarHoleritePDF,
  gerarRelatorioFechamentoPDF,
  calcularTotaisEmpresa,
  resolverCnpjsEmpresas,
} from "../services/folha.service.js";
import {
  montarListaArquivos,
  arquivosParaResposta,
  resolverArquivoDownload,
  calcularTotaisProcessamento,
  statusPublicoProcessamento,
  totalArquivosEsperados,
  registrarEventoConclusaoFolha,
  sanitizarNomeArquivo,
  sufixoEmpresa,
} from "../services/folha-status.service.js";
import { avancarChecklistFolha, MARCOS_FOLHA } from "../services/folha-checklist.service.js";
import { marcarVigentes } from "../services/folha-listagem.service.js";
import { resolverClienteId } from "../middlewares/permissao.middleware.js";
import { PERFIS } from "../config/perfis.js";
import { atualizarApuracoesAposFolha } from "./apuracoes.controller.js";
import { atualizarDarfAposFolha } from "../services/guias-darf.service.js";

const REGEX_MES_REFERENCIA = /^\d{4}-(0[1-9]|1[0-2])(-\d{2})?$/;

// Isolamento multi-tenant (#441 / BUG-FOLHA-05): a query já filtra por cliente_id para
// não-admin e o handler responde 404 — nunca 403 — quando o processamento é de outro
// tenant. 403 revelava a existência de UUIDs de outros clientes (enumeração). Mesmo
// padrão de funcionarios.controller.js ("404 indistinguível de inexistente").
function ehAdminEfficience(req) {
  return req.usuario?.perfil === PERFIS.ADMIN_EFFICIENCE;
}

function processamentoPertenceAoCliente(req, processamento) {
  return ehAdminEfficience(req) || processamento.cliente_id === resolverClienteId(req);
}

function aplicarIsolamentoCliente(query, req) {
  if (ehAdminEfficience(req)) {
    return query;
  }
  return query.eq("cliente_id", resolverClienteId(req));
}

export async function baixarTemplate(req, res) {
  console.log("[folha.controller] Gerando template de folha de pagamento");

  try {
    const buffer = await gerarTemplateFolha();

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader(
      "Content-Disposition",
      "attachment; filename=modelo_folha_pagamento.xlsx",
    );

    return res.status(200).send(buffer);
  } catch (err) {
    console.error("[folha.controller] Erro ao gerar template:", err.message);
    return res.status(500).json({ erro: "Erro ao gerar template da folha" });
  }
}

// Mensagem legível quando a competência não tem tabela fiscal cadastrada; null quando tem.
function verificarTabelaCompetencia(mesReferencia) {
  try {
    resolverTabelaFolha(mesReferencia);
    return null;
  } catch (err) {
    if (err instanceof TabelaFolhaAusenteError) return err.message;
    throw err;
  }
}

async function processarUploadFolha(req, res, clienteId, { origem, enviadoPor }) {
  if (!req.file) {
    return res.status(400).json({ erro: "Planilha é obrigatória" });
  }

  if (!clienteId) {
    return res.status(400).json({ erro: "cliente_id é obrigatório" });
  }

  const mesReferenciaBruto = req.body.mes_referencia?.trim();

  if (!mesReferenciaBruto || !REGEX_MES_REFERENCIA.test(mesReferenciaBruto)) {
    return res.status(400).json({ erro: "mes_referencia é obrigatório no formato YYYY-MM" });
  }

  const mesReferencia = `${mesReferenciaBruto.slice(0, 7)}-01`;

  try {
    // Competência sem tabela INSS/IRRF é recusada aqui, antes do storage e do insert
    // (#744): sem tabela não há folha possível, e o 400 faz o agente local mover o
    // arquivo para rejeitados com o aviso do Windows.
    const erroTabela = verificarTabelaCompetencia(mesReferencia);
    if (erroTabela) {
      return res.status(400).json({ erro: erroTabela });
    }

    const { valido, faltando, motivo } = await validarColunasPlanilha(req.file.buffer);

    if (!valido) {
      // `motivo` só existe quando o problema não é coluna faltando (arquivo inválido, planilha vazia).
      return res.status(400).json({
        erro: motivo || "Planilha com colunas obrigatórias faltando",
        faltando,
      });
    }

    const nomeArquivo = sanitizarNomeArquivo(req.file.originalname);
    const caminhoStorage = `clientes/${clienteId}/${mesReferencia}/${Date.now()}_${nomeArquivo}`;

    const { error: erroUpload } = await supabase.storage
      .from("folhas-pagamento")
      .upload(caminhoStorage, req.file.buffer, {
        contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        upsert: false,
      });

    if (erroUpload) {
      console.error("[folha.controller] Erro ao salvar planilha no storage:", erroUpload.message);
      return res.status(500).json({ erro: "Erro ao salvar planilha" });
    }

    const { data, error: erroInsert } = await supabase
      .from("processamentos_folha")
      .insert({
        cliente_id: clienteId,
        mes_referencia: mesReferencia,
        status: "pendente",
        arquivo_origem_path: caminhoStorage,
        origem,
        enviado_por: enviadoPor,
      })
      .select("id")
      .single();

    if (erroInsert) {
      console.error("[folha.controller] Erro ao criar processamento:", erroInsert.message);

      const { error: erroRemove } = await supabase.storage
        .from("folhas-pagamento")
        .remove([caminhoStorage]);
      if (erroRemove) {
        console.error("[folha.controller] Falha ao remover planilha órfã:", erroRemove.message);
      }

      return res.status(500).json({ erro: "Erro ao registrar processamento da folha" });
    }

    // DAS-3: a folha nova vale para a apuração desde que é gravada. Enquanto
    // não conclui (pendente, processando ou erro), o DAS do mês não fica
    // "verificado", nem se o pipeline não chegar a pegar a linha.
    await sincronizarApuracoes({ cliente_id: clienteId, mes_referencia: mesReferencia });

    // FOLHA-8 (#748): upload aceito conclui "Planilha da folha recebida" e cria o processo
    // do mês se faltar. Antes do pipeline, para o processo já existir nos marcos seguintes.
    // Nunca lança; falha vai para o log e o próximo marco recupera (catch-up).
    await avancarChecklistFolha(data.id, MARCOS_FOLHA.RECEBIDA);

    // BK-FOLHA-AUTO-PIPELINE: dispara cálculo + geração de saída em background — não
    // espera o pipeline terminar pra responder o upload (a tela de status já faz
    // polling a cada 5s). Erros do pipeline em si ficam registrados no próprio
    // processamento (status "erro" + motivo_erro), não precisam propagar pra cá.
    dispararPipelineAutomatico(data.id).catch((err) => {
      console.error(
        "[folha.controller] Falha inesperada ao disparar pipeline automático:",
        err.message,
      );
    });

    return res.status(201).json({ processamento_id: data.id });
  } catch (err) {
    console.error("[folha.controller] Erro inesperado no upload da folha:", err.message);
    return res.status(500).json({ erro: "Erro ao processar upload da folha" });
  }
}

// Upload via web/dashboard — JWT + perfil.
export async function uploadFolha(req, res) {
  const clienteId = resolverClienteId(req);
  return processarUploadFolha(req, res, clienteId, {
    origem: "web",
    enviadoPor: req.usuario?.id ?? null,
  });
}

// Upload via agente local — x-licenca-token.
export async function uploadFolhaAgente(req, res) {
  // Token já validado por exigirLicencaAgente (antes do multer).
  return processarUploadFolha(req, res, req.licenca.cliente_id, { origem: "agente", enviadoPor: null });
}

// Lê a planilha salva em BK-FOLHA-UPLOAD, calcula INSS/FGTS/IR/líquido por funcionário
// e persiste um registro por funcionário vinculado ao processamento.
export async function calcularFolha(req, res) {
  const { processamento_id: processamentoId } = req.params;

  let queryBusca = supabase
    .from("processamentos_folha")
    .select("id, cliente_id, status, arquivo_origem_path, mes_referencia")
    .eq("id", processamentoId);
  queryBusca = aplicarIsolamentoCliente(queryBusca, req);

  const { data: processamento, error: erroBusca } = await queryBusca.maybeSingle();

  if (erroBusca) {
    console.error("[folha.controller] Erro ao buscar processamento:", erroBusca.message);
    return res.status(500).json({ erro: "Erro ao buscar processamento" });
  }

  // Isolamento multi-tenant: 404 nunca 403
  if (!processamento || !processamentoPertenceAoCliente(req, processamento)) {
    return res.status(404).json({ erro: "Processamento não encontrado" });
  }

  // Reivindica o processamento de forma atômica: o UPDATE só afeta a linha se o status
  // ainda for pendente/erro no momento exato da escrita. Evita a corrida entre duas
  // chamadas simultâneas — sem isso, ambas podiam ler "pendente" antes de qualquer uma
  // escrever "processando" e o cálculo rodava em duplicidade.
  const { data: reivindicado, error: erroReivindicar } = await supabase
    .from("processamentos_folha")
    .update({ status: "processando" })
    .eq("id", processamentoId)
    .in("status", ["pendente", "erro"])
    .select("id");

  if (erroReivindicar) {
    console.error("[folha.controller] Erro ao reivindicar processamento:", erroReivindicar.message);
    return res.status(500).json({ erro: "Erro ao iniciar cálculo da folha" });
  }

  if (!reivindicado || reivindicado.length === 0) {
    return res.status(409).json({ erro: "Processamento já está em andamento ou já foi concluído" });
  }

  try {
    const { data: arquivo, error: erroDownload } = await supabase.storage
      .from("folhas-pagamento")
      .download(processamento.arquivo_origem_path);

    if (erroDownload) {
      console.error("[folha.controller] Erro ao baixar planilha do storage:", erroDownload.message);
      await marcarErro(processamentoId, "Erro ao ler planilha salva");
      return res.status(500).json({ erro: "Erro ao ler planilha da folha" });
    }

    const buffer = Buffer.from(await arquivo.arrayBuffer());
    const { linhas, erros } = await lerLinhasPlanilha(buffer);

    if (erros.length > 0) {
      console.error("[folha.controller] Planilha com linhas inválidas:", JSON.stringify(erros));
      // Erro sem linha (planilha vazia) já é a mensagem completa; senão fica a contagem e o
      // detalhe por linha vai para erros_planilha, que o GET /folha/:id devolve ao contador.
      const motivoUnico = erros.length === 1 && erros[0].linha === null ? erros[0].motivos[0] : null;
      await marcarErro(
        processamentoId,
        motivoUnico || `Planilha com ${erros.length} linha(s) inválida(s)`,
        erros,
      );
      return res.status(422).json({ erro: "Planilha com linhas inválidas", detalhes: erros });
    }

    // mes_referencia do processamento seleciona a tabela fiscal (INSS/IRRF) da
    // competência — recálculo de folha antiga usa a tabela da época (#437).
    const resultado = calcularFolhaLinhas(linhas, processamento.mes_referencia);

    // Líquido negativo (#744): o processamento inteiro é recusado, nenhuma linha gravada.
    if (resultado.erros.length > 0) {
      console.error("[folha.controller] Linhas com líquido negativo:", JSON.stringify(resultado.erros));
      await marcarErro(processamentoId, `Planilha com ${resultado.erros.length} linha(s) inválida(s)`);
      return res.status(422).json({ erro: "Planilha com linhas inválidas", detalhes: resultado.erros });
    }

    const calculos = resultado.calculos.map((calculo) => ({
      processamento_id: processamentoId,
      ...calculo,
    }));

    const { error: erroInsert } = await supabase.from("folha_calculos").insert(calculos);

    if (erroInsert) {
      console.error("[folha.controller] Erro ao salvar cálculos:", erroInsert.message);
      await marcarErro(processamentoId, "Erro ao salvar cálculos da folha");
      return res.status(500).json({ erro: "Erro ao salvar cálculos da folha" });
    }

    const { error: erroConcluir } = await supabase
      .from("processamentos_folha")
      .update({ status: "calculado", erros_planilha: null })
      .eq("id", processamentoId);

    // O checklist registra a conclusão do cálculo após gravar o status. Os PDFs ainda estão pendentes.
    if (!erroConcluir) {
      await avancarChecklistFolha(processamentoId, MARCOS_FOLHA.CALCULADA);
    }

    const totais = calculos.reduce(
      (acc, calculo) => ({
        bruto: acc.bruto + calculo.salario_bruto,
        inss: acc.inss + calculo.inss,
        fgts: acc.fgts + calculo.fgts,
        ir: acc.ir + calculo.ir,
        liquido: acc.liquido + calculo.liquido,
      }),
      { bruto: 0, inss: 0, fgts: 0, ir: 0, liquido: 0 },
    );

    return res.status(200).json({
      processamento_id: processamentoId,
      funcionarios: calculos.length,
      totais,
    });
  } catch (err) {
    // Processamento que já estava pendente com competência sem tabela (gravado antes
    // da recusa no upload, #744): mensagem legível no lugar do erro genérico.
    if (err instanceof TabelaFolhaAusenteError) {
      await marcarErro(processamentoId, err.message);
      return res.status(422).json({ erro: err.message });
    }
    console.error("[folha.controller] Erro inesperado ao calcular folha:", err.message);
    await marcarErro(processamentoId, "Erro inesperado ao calcular folha");
    return res.status(500).json({ erro: "Erro ao calcular folha" });
  }
}

function formatarMesReferencia(mesReferencia) {
  const [ano, mes] = mesReferencia.split("-");
  return `${mes}/${ano}`;
}

// Gera holerite por funcionário + relatório de fechamento por empresa a partir dos
// cálculos já persistidos (BK-FOLHA-CALC). Idempotente por item: só gera o que ainda
// não existe (holerite_path nulo / linha ausente em folha_relatorios) — uma tentativa
// anterior parcialmente falha (ex: caiu no meio do loop de funcionários) é retomada sem
// duplicar upload, em vez de bloquear a chamada inteira.
async function gerarSaidaFolhaCore(req, res) {
  const { processamento_id: processamentoId } = req.params;

  let queryBusca = supabase
    .from("processamentos_folha")
    .select("id, cliente_id, status, mes_referencia")
    .eq("id", processamentoId);
  queryBusca = aplicarIsolamentoCliente(queryBusca, req);

  const { data: processamento, error: erroBusca } = await queryBusca.maybeSingle();

  if (erroBusca) {
    console.error("[folha.controller] Erro ao buscar processamento:", erroBusca.message);
    return res.status(500).json({ erro: "Erro ao buscar processamento" });
  }

  // Isolamento multi-tenant: 404 nunca 403
  if (!processamento || !processamentoPertenceAoCliente(req, processamento)) {
    return res.status(404).json({ erro: "Processamento não encontrado" });
  }

  // Aceita calculado (primeira geração e retry após falha) e concluido (reexecução idempotente).
  if (!["calculado", "concluido"].includes(processamento.status)) {
    return res.status(409).json({ erro: "Cálculo da folha ainda não foi concluído para este processamento" });
  }

  // Só persiste o resultado após confirmar existência, dono e cálculo concluído.
  // Uma falha na busca inicial não autoriza escrever no ID recebido na URL.
  res.processamentoAutorizado = processamento;

  const { data: calculos, error: erroCalculos } = await supabase
    .from("folha_calculos")
    .select("*")
    .eq("processamento_id", processamentoId);

  if (erroCalculos) {
    console.error("[folha.controller] Erro ao buscar cálculos:", erroCalculos.message);
    return res.status(500).json({ erro: "Erro ao buscar cálculos da folha" });
  }

  if (!calculos || calculos.length === 0) {
    return res.status(404).json({ erro: "Nenhum cálculo encontrado para este processamento" });
  }

  try {
    // Formatação de mes_referencia fica dentro do try: mesmo padrão já corrigido em
    // BK-FOLHA-TEMPLATE/BK-FOLHA-UPLOAD — uma exceção síncrona fora do try, dentro de
    // uma rota async do Express 4 sem handler global de unhandledRejection, derruba
    // o processo inteiro, não só a request.
    const mesReferenciaArquivo = processamento.mes_referencia.slice(0, 7);
    const mesReferenciaFormatado = formatarMesReferencia(processamento.mes_referencia);

    // CNPJ do empregador (#745): o da planilha; sem ele, o do cadastro do cliente quando a
    // empresa se liga a ele (ver resolverCnpjsEmpresas). Falha na consulta não trava a folha.
    let clienteCadastro = null;
    if (calculos.some((calculo) => !calculo.cnpj_empresa)) {
      const { data, error: erroCliente } = await supabase
        .from("clientes")
        .select("nome, cnpj")
        .eq("id", processamento.cliente_id)
        .maybeSingle();
      if (erroCliente) {
        console.error("[folha.controller] Erro ao buscar CNPJ do cliente:", erroCliente.message);
      } else {
        clienteCadastro = data;
      }
    }
    const cnpjPorEmpresa = resolverCnpjsEmpresas(calculos, clienteCadastro);

    let holeritesGerados = 0;

    for (const calculo of calculos) {
      if (calculo.holerite_path) continue;

      const buffer = await gerarHoleritePDF(
        { ...calculo, cnpj_empresa: cnpjPorEmpresa.get(calculo.empresa) ?? null },
        mesReferenciaFormatado,
        processamento.mes_referencia,
      );
      // id da linha de folha_calculos no nome (não o CPF): dois funcionários com o mesmo
      // nome na mesma empresa (comum: "Maria Silva") colidiriam no path. O id garante
      // unicidade sem expor o CPF no storage, na URL de download ou em log HTTP
      // (LGPD / BUG-FOLHA-07). Com o caminho único por cálculo e o PDF saindo do mesmo
      // cálculo, upsert:true torna o retry idempotente: se o upload deu certo mas o UPDATE
      // de holerite_path se perdeu, regravar o mesmo arquivo não pode falhar para sempre.
      const nomeArquivo = `holerite_${sanitizarNomeArquivo(calculo.empresa)}_${sanitizarNomeArquivo(calculo.funcionario)}_${calculo.id}_${mesReferenciaArquivo}.pdf`;
      // processamento_id no caminho evita colisão entre processamentos diferentes do
      // mesmo cliente/mês (ex: planilha reenviada e recalculada após correção).
      const caminhoStorage = `clientes/${processamento.cliente_id}/${mesReferenciaArquivo}/${processamentoId}/holerites/${nomeArquivo}`;

      const { error: erroUpload } = await supabase.storage
        .from("folhas-pagamento")
        .upload(caminhoStorage, buffer, { contentType: "application/pdf", upsert: true });

      if (erroUpload) {
        console.error("[folha.controller] Erro ao salvar holerite:", erroUpload.message);
        return res.status(500).json({
          erro: `Não foi possível gerar o holerite de ${calculo.funcionario}. Clique em Tentar novamente; se continuar, fale com o suporte.`,
        });
      }

      const { error: erroUpdate } = await supabase
        .from("folha_calculos")
        .update({ holerite_path: caminhoStorage })
        .eq("id", calculo.id);

      if (erroUpdate) {
        console.error("[folha.controller] Erro ao registrar holerite gerado:", erroUpdate.message);
        return res.status(500).json({
          erro: `Não foi possível registrar o holerite de ${calculo.funcionario}. Clique em Tentar novamente; se continuar, fale com o suporte.`,
        });
      }

      holeritesGerados++;
    }

    const calculosPorEmpresa = new Map();
    calculos.forEach((calculo) => {
      const lista = calculosPorEmpresa.get(calculo.empresa) || [];
      lista.push(calculo);
      calculosPorEmpresa.set(calculo.empresa, lista);
    });

    let relatoriosGerados = 0;

    for (const [empresa, calculosDaEmpresa] of calculosPorEmpresa) {
      const { data: relatorioExistente, error: erroExistente } = await supabase
        .from("folha_relatorios")
        .select("id")
        .eq("processamento_id", processamentoId)
        .eq("empresa", empresa)
        .maybeSingle();

      if (erroExistente) {
        console.error("[folha.controller] Erro ao checar relatório existente:", erroExistente.message);
        return res.status(500).json({ erro: "Erro ao verificar relatório existente" });
      }
      if (relatorioExistente) continue;

      const totais = calcularTotaisEmpresa(calculosDaEmpresa);
      const buffer = await gerarRelatorioFechamentoPDF({
        empresa,
        cnpjEmpresa: cnpjPorEmpresa.get(empresa),
        mesReferenciaFormatado,
        calculos: calculosDaEmpresa,
        totais,
      });

      // Hash do nome bruto no caminho: "Padaria Pão Quente" e "Padaria Pao Quente"
      // sanitizam igual e, com upsert:true, uma sobrescreveria o PDF da outra. O nome que o
      // contador vê no download não tem o hash (nomeExibicaoRelatorio).
      const nomeArquivo = `relatorio_fechamento_${sanitizarNomeArquivo(empresa)}_${sufixoEmpresa(empresa)}_${mesReferenciaArquivo}.pdf`;
      const caminhoStorage = `clientes/${processamento.cliente_id}/${mesReferenciaArquivo}/${processamentoId}/relatorios/${nomeArquivo}`;

      const { error: erroUpload } = await supabase.storage
        .from("folhas-pagamento")
        .upload(caminhoStorage, buffer, { contentType: "application/pdf", upsert: true });

      if (erroUpload) {
        console.error("[folha.controller] Erro ao salvar relatório:", erroUpload.message);
        return res.status(500).json({
          erro: `Não foi possível gerar o relatório de ${empresa}. Clique em Tentar novamente; se continuar, fale com o suporte.`,
        });
      }

      const { error: erroInsert } = await supabase.from("folha_relatorios").insert({
        processamento_id: processamentoId,
        empresa,
        total_funcionarios: totais.totalFuncionarios,
        // total_bruto guarda os proventos (salário + HE) e total_encargos só o FGTS do
        // empregador (#745); INSS/IRRF são descontos do funcionário, não encargo.
        total_bruto: totais.totalProventos,
        total_encargos: totais.totalFgts,
        total_liquido: totais.totalLiquido,
        arquivo_path: caminhoStorage,
      });

      // 23505 (UNIQUE processamento_id + empresa): outra chamada de gerar-saida já registrou
      // este relatório (o PDF é o mesmo, upsert). Não é erro e não conta como gerado aqui.
      if (erroInsert && erroInsert.code !== "23505") {
        console.error("[folha.controller] Erro ao registrar relatório gerado:", erroInsert.message);
        return res.status(500).json({
          erro: `Não foi possível registrar o relatório de ${empresa}. Clique em Tentar novamente; se continuar, fale com o suporte.`,
        });
      }

      if (!erroInsert) relatoriosGerados++;
    }

    const empresas = Array.from(calculosPorEmpresa.keys());

    try {
      await registrarEventoConclusaoFolha(supabase, {
        processamentoId,
        clienteId: processamento.cliente_id,
        totalFuncionarios: calculos.length,
        totalEmpresas: empresas.length,
      });
    } catch (erroEvento) {
      // Arquivos já foram gerados — falha de notificação não deve quebrar a resposta.
      console.error(
        "[folha.controller] Erro ao registrar evento de conclusão da folha:",
        erroEvento.message,
      );
    }

    return res.status(200).json({
      processamento_id: processamentoId,
      holerites_gerados: holeritesGerados,
      relatorios_gerados: relatoriosGerados,
      empresas,
    });
  } catch (err) {
    console.error("[folha.controller] Erro inesperado ao gerar saída da folha:", err.message);
    return res.status(500).json({ erro: "Erro ao gerar arquivos de saída da folha" });
  }
}

// Pipeline automático e retry manual registram o mesmo resultado, somente depois
// de passar pelos guards de identidade, autorização e estado (#440).
// Devolve false só quando a geração deu certo mas a conclusão não pôde ser gravada.
async function finalizarGeracaoSaida(processamentoId, respostaInterna) {
  const { processamentoAutorizado: processamento } = respostaInterna;
  if (!processamento) {
    return true;
  }

  if (respostaInterna.statusCode === 200) {
    const { error } = await supabase
      .from("processamentos_folha")
      .update({ status: "concluido", saida_status: "ok", motivo_erro: null })
      .eq("id", processamentoId);

    if (error) {
      console.error(
        "[folha.controller] Falha ao registrar sucesso da geração de saída:",
        error.message,
      );
      return false;
    }

    // FOLHA-8 (#748): "Holerites e relatório de fechamento gerados". Cobre o pipeline
    // automático e o retry POST /:id/gerar-saida, que passam os dois por aqui.
    await sincronizarApuracoes(processamento);
    await atualizarDarf(processamento);
    await avancarChecklistFolha(processamentoId, MARCOS_FOLHA.HOLERITES);
    return true;
  }

  await registrarFalhaGeracaoSaida(
    processamentoId,
    respostaInterna.body?.erro || "Falha ao gerar holerites/relatórios da folha",
  );
  return true;
}

async function executarEFinalizarSaida(req) {
  const respostaInterna = criarRespostaInterna();
  await gerarSaidaFolhaCore(req, respostaInterna);
  const conclusaoGravada = await finalizarGeracaoSaida(req.params.processamento_id, respostaInterna);

  if (!conclusaoGravada) {
    // Os PDFs existem, mas o status não virou concluido: responder 200 esconderia uma folha
    // presa em "processando" com download bloqueado. O retry é seguro (gerar-saida aceita
    // "calculado" e pula o que já foi gerado) e só repete a gravação do status.
    respostaInterna.statusCode = 500;
    respostaInterna.body = {
      erro: "Arquivos gerados, mas não foi possível registrar a conclusão da folha. Tente gerar novamente.",
    };
  }

  return respostaInterna;
}

export async function gerarSaidaFolha(req, res) {
  try {
    const resultado = await executarEFinalizarSaida(req);
    return res.status(resultado.statusCode).json(resultado.body);
  } catch (err) {
    // gerarSaidaFolhaCore já tem seu próprio try/catch; isso protege especificamente
    // finalizarGeracaoSaida (fora daquele try) de uma exceção síncrona do client do
    // Supabase — sem isso, a rejeição não tratada derruba o processo inteiro (Express 4
    // não tem handler global de unhandledRejection, ver comentário em calcularFolha).
    console.error("[folha.controller] Erro inesperado no retry de geração de saída:", err.message);
    return res.status(500).json({ erro: "Erro ao gerar arquivos de saída da folha" });
  }
}

// Res mínimo pra reaproveitar calcularFolha/gerarSaidaFolha fora de uma request HTTP
// real — captura status/body em vez de escrever numa conexão que não existe.
function criarRespostaInterna() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    send(payload) {
      this.body = payload;
      return this;
    },
  };
}

// Registra motivo + saida_status = 'erro' de uma falha na geração de saída SEM mudar
// `status` pra "erro" (#440). gerarSaidaFolhaCore só reprocessa (idempotente: pula
// holerite/relatório já gerado) quando o processamento está "calculado"/"concluido" — se
// `status` virasse "erro" aqui, o retry via POST /:id/gerar-saida ficaria bloqueado pelo
// próprio guard de status, e a única saída seria recalcular do zero em POST /:id/calcular,
// que duplicaria as linhas já inseridas em folha_calculos (esse insert não é idempotente).
// `status` volta a "calculado" (#743): o cálculo terminou, mas o processamento não está
// concluído enquanto os arquivos falham. Só um retry bem-sucedido o leva a "concluido".
// Folha que JÁ está "concluido" nunca é rebaixada: uma nova tentativa que falha por causa
// passageira (ex.: leitura dos cálculos) não pode bloquear o download de arquivos prontos.
async function registrarFalhaGeracaoSaida(processamentoId, motivo) {
  const { error } = await supabase
    .from("processamentos_folha")
    .update({ status: "calculado", motivo_erro: motivo, saida_status: "erro" })
    .eq("id", processamentoId)
    .neq("status", "concluido");

  if (error) {
    console.error(
      "[folha.controller] Falha ao registrar motivo de erro da geração de saída:",
      error.message,
    );
  }
}

// BK-FOLHA-AUTO-PIPELINE: encadeia BK-FOLHA-CALC → BK-FOLHA-GERAR-SAIDA depois de um
// upload aceito, sem precisar de alguém chamar os dois endpoints manualmente. Reusa os
// próprios handlers HTTP com req/res internos — perfil ADMIN_EFFICIENCE porque é uma
// chamada de dentro do próprio backend, não de um usuário autenticado, e por isso pula a
// checagem de dono do processamento (resolverClienteId nem chega a ser avaliado: o `&&`
// de curto-circuito já corta em `perfil !== ADMIN_EFFICIENCE`). Se o cálculo falhar, a
// geração de saída não roda — calcularFolha já marca o processamento como "erro" com o
// motivo internamente. A geração de saída passa por executarEFinalizarSaida, que já grava
// saida_status/motivo_erro (mesmo caminho usado pelo retry manual em POST /:id/gerar-saida).
export async function dispararPipelineAutomatico(processamentoId) {
  const reqInterno = {
    params: { processamento_id: processamentoId },
    usuario: { perfil: PERFIS.ADMIN_EFFICIENCE },
  };

  try {
    const resCalculo = await calcularFolha(reqInterno, criarRespostaInterna());

    if (resCalculo.statusCode !== 200) {
      console.error(
        `[folha.pipeline] Cálculo automático não concluído para ${processamentoId} (status ${resCalculo.statusCode}): ${resCalculo.body?.erro}`,
      );
      return;
    }

    const resSaida = await executarEFinalizarSaida(reqInterno);

    if (resSaida.statusCode !== 200) {
      const motivo = resSaida.body?.erro || "Falha ao gerar holerites/relatórios da folha";
      console.error(
        `[folha.pipeline] Geração de saída automática não concluída para ${processamentoId} (status ${resSaida.statusCode}): ${motivo}`,
      );
    }
  } catch (err) {
    console.error(
      `[folha.pipeline] Erro inesperado no pipeline automático de ${processamentoId}:`,
      err.message,
    );
    await marcarErro(processamentoId, "Erro inesperado no pipeline automático");
  }
}

// Listagem dos processamentos do escritório, mais recentes primeiro (FOLHA-6). Traz
// uploads web e do agente; `vigente` marca o que a Apuração lê em cada competência.
export async function listarProcessamentosFolha(req, res) {
  const clienteId = resolverClienteId(req);

  if (!clienteId) {
    return res.status(400).json({ erro: "cliente_id é obrigatório" });
  }

  const { mes_referencia: mesBruto } = req.query;
  if (mesBruto !== undefined && !REGEX_MES_REFERENCIA.test(mesBruto)) {
    return res.status(400).json({ erro: "mes_referencia deve estar no formato YYYY-MM" });
  }

  let query = supabase
    .from("processamentos_folha")
    .select("id, mes_referencia, status, saida_status, origem, enviado_por, criado_em")
    .eq("cliente_id", clienteId)
    .order("criado_em", { ascending: false })
    .order("id")
    .limit(200);
  if (mesBruto) {
    query = query.eq("mes_referencia", `${mesBruto.slice(0, 7)}-01`);
  }

  const { data: processamentos, error } = await query;

  if (error) {
    console.error("[folha.controller] Erro ao listar processamentos:", error.message);
    return res.status(500).json({ erro: "Erro ao listar processamentos da folha" });
  }

  const idsEnvio = [...new Set((processamentos || []).map((p) => p.enviado_por).filter(Boolean))];
  const nomes = new Map();
  if (idsEnvio.length > 0) {
    const { data: usuarios, error: erroUsuarios } = await supabase
      .from("usuarios")
      .select("id, nome")
      .in("id", idsEnvio);
    if (erroUsuarios) {
      console.error("[folha.controller] Erro ao buscar remetentes:", erroUsuarios.message);
      return res.status(500).json({ erro: "Erro ao listar processamentos da folha" });
    }
    for (const usuario of usuarios || []) nomes.set(usuario.id, usuario.nome);
  }

  // Mesmo status público do GET /:id: "calculado" (PDFs pendentes ou com falha) não vaza.
  const lista = marcarVigentes(processamentos || []).map(({ enviado_por: enviadoPor, ...resto }) => ({
    ...resto,
    status: statusPublicoProcessamento(resto.status, resto.saida_status),
    enviado_por_nome: nomes.get(enviadoPor) ?? null,
  }));

  return res.status(200).json({ processamentos: lista });
}

// Status do processamento + lista de arquivos gerados (holerites e relatórios).
export async function consultarStatusFolha(req, res) {
  const { processamento_id: processamentoId } = req.params;

  let queryBusca = supabase
    .from("processamentos_folha")
    .select("id, cliente_id, status, mes_referencia, motivo_erro, saida_status, erros_planilha")
    .eq("id", processamentoId);
  queryBusca = aplicarIsolamentoCliente(queryBusca, req);

  const { data: processamento, error: erroBusca } = await queryBusca.maybeSingle();

  if (erroBusca) {
    console.error("[folha.controller] Erro ao buscar processamento:", erroBusca.message);
    return res.status(500).json({ erro: "Erro ao buscar processamento" });
  }

  // Isolamento multi-tenant: 404 nunca 403
  if (!processamento || !processamentoPertenceAoCliente(req, processamento)) {
    return res.status(404).json({ erro: "Processamento não encontrado" });
  }

  const { data: calculos, error: erroCalculos } = await supabase
    .from("folha_calculos")
    .select("id, empresa, funcionario, holerite_path")
    .eq("processamento_id", processamentoId);

  if (erroCalculos) {
    console.error("[folha.controller] Erro ao buscar cálculos:", erroCalculos.message);
    return res.status(500).json({ erro: "Erro ao buscar arquivos do processamento" });
  }

  const { data: relatorios, error: erroRelatorios } = await supabase
    .from("folha_relatorios")
    .select("id, empresa, arquivo_path")
    .eq("processamento_id", processamentoId);

  if (erroRelatorios) {
    console.error("[folha.controller] Erro ao buscar relatórios:", erroRelatorios.message);
    return res.status(500).json({ erro: "Erro ao buscar arquivos do processamento" });
  }

  const arquivos = montarListaArquivos(calculos || [], relatorios || [], {
    mesReferencia: processamento.mes_referencia,
  });
  const totais = calcularTotaisProcessamento(calculos || []);

  return res.status(200).json({
    processamento_id: processamento.id,
    // Só "concluido" quando cálculo e arquivos terminaram (#743).
    status: statusPublicoProcessamento(processamento.status, processamento.saida_status),
    mes_referencia: processamento.mes_referencia,
    motivo_erro: processamento.motivo_erro,
    saida_status: processamento.saida_status,
    erros_planilha: processamento.erros_planilha ?? [],
    total_funcionarios: totais.total_funcionarios,
    total_empresas: totais.total_empresas,
    // `arquivos` pode estar incompleto enquanto os PDFs são gerados: compare com o esperado.
    total_arquivos_esperado: totalArquivosEsperados(calculos || []),
    arquivos_gerados: arquivos.length,
    arquivos: arquivosParaResposta(arquivos),
  });
}

// Download de um arquivo gerado — somente quando status === concluido.
export async function baixarArquivoFolha(req, res) {
  // `arquivo` na URL é um identificador opaco (id da linha de folha_calculos /
  // folha_relatorios), nunca o CPF nem o nome do arquivo (LGPD / BUG-FOLHA-07).
  const { processamento_id: processamentoId, arquivo: arquivoId } = req.params;

  let queryBusca = supabase
    .from("processamentos_folha")
    .select("id, cliente_id, status, mes_referencia")
    .eq("id", processamentoId);
  queryBusca = aplicarIsolamentoCliente(queryBusca, req);

  const { data: processamento, error: erroBusca } = await queryBusca.maybeSingle();

  if (erroBusca) {
    console.error("[folha.controller] Erro ao buscar processamento:", erroBusca.message);
    return res.status(500).json({ erro: "Erro ao buscar processamento" });
  }

  // Isolamento multi-tenant: 404 nunca 403
  if (!processamento || !processamentoPertenceAoCliente(req, processamento)) {
    return res.status(404).json({ erro: "Processamento não encontrado" });
  }

  if (processamento.status !== "concluido") {
    return res.status(409).json({
      erro: "Download disponível apenas quando o processamento estiver concluído",
    });
  }

  const { data: calculos, error: erroCalculos } = await supabase
    .from("folha_calculos")
    .select("id, empresa, funcionario, holerite_path")
    .eq("processamento_id", processamentoId);

  if (erroCalculos) {
    console.error("[folha.controller] Erro ao buscar holerites:", erroCalculos.message);
    return res.status(500).json({ erro: "Erro ao buscar arquivo" });
  }

  const { data: relatorios, error: erroRelatorios } = await supabase
    .from("folha_relatorios")
    .select("id, empresa, arquivo_path")
    .eq("processamento_id", processamentoId);

  if (erroRelatorios) {
    console.error("[folha.controller] Erro ao buscar relatórios:", erroRelatorios.message);
    return res.status(500).json({ erro: "Erro ao buscar arquivo" });
  }

  const arquivos = montarListaArquivos(calculos || [], relatorios || [], {
    mesReferencia: processamento.mes_referencia,
  });
  const arquivoAlvo = resolverArquivoDownload(arquivoId, arquivos);

  if (!arquivoAlvo) {
    return res.status(404).json({ erro: "Arquivo não encontrado para este processamento" });
  }

  try {
    const { data: arquivo, error: erroDownload } = await supabase.storage
      .from("folhas-pagamento")
      .download(arquivoAlvo.path);

    if (erroDownload) {
      console.error("[folha.controller] Erro ao baixar arquivo do storage:", erroDownload.message);
      return res.status(500).json({ erro: "Erro ao baixar arquivo" });
    }

    const buffer = Buffer.from(await arquivo.arrayBuffer());

    res.setHeader("Content-Type", "application/pdf");
    // Nome de exibição resolvido a partir do dado persistido (sem CPF), não do que veio na URL.
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${arquivoAlvo.nome}"`,
    );

    return res.status(200).send(buffer);
  } catch (err) {
    console.error("[folha.controller] Erro inesperado no download da folha:", err.message);
    return res.status(500).json({ erro: "Erro ao baixar arquivo" });
  }
}

async function marcarErro(processamentoId, motivo, errosPlanilha = null) {
  const { error } = await supabase
    .from("processamentos_folha")
    .update({ status: "erro", motivo_erro: motivo, erros_planilha: errosPlanilha })
    .eq("id", processamentoId);

  if (error) {
    console.error("[folha.controller] Falha ao marcar processamento como erro:", error.message);
  }
}

// Reflete o estado da folha (recebida ou concluída) nas apurações
// em rascunho do cliente (DAS-3). Somente esta reconciliação interna usa a
// identidade do sistema: o processamento e seu cliente já foram autorizados
// com o JWT ou a licença da rota.
async function sincronizarApuracoes(processamento) {
  try {
    await contextoDb.run(servicoDb, () =>
      atualizarApuracoesAposFolha(processamento.cliente_id, processamento.mes_referencia));
  } catch (err) {
    // Uma falha na apuração não muda o resultado da folha nem duplica
    // salários num retry; a aprovação confere a folha viva de novo.
    console.error("[folha.controller] Erro ao atualizar apuração após folha:", err.message);
  }
}

// Mesma identidade de serviço: funcionário sobe a folha, mas não escreve em guias pelo RLS.
async function atualizarDarf(processamento) {
  try {
    await contextoDb.run(servicoDb, () => atualizarDarfAposFolha(processamento));
  } catch (err) {
    // A folha já concluiu; o que faltar do DARF aparece em GET /guias.
    console.error("[folha.controller] Erro ao atualizar DARF após folha:", err.message);
  }
}
