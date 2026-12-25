// Criação do rascunho de um evento do eSocial (#376), usada pelo formulário do wizard e pelas
// pendências de afastamento (#799). Devolve { status, corpo } prontos para a resposta HTTP.
import supabase from "../config/database.js";
import { CATALOGO_ESOCIAL } from "../utils/esocial-catalogo.util.js";
import {
  gerarXmlEvento,
  eventoSuportado,
  ErroXmlESocial,
} from "../utils/esocial-xml.util.js";

export async function criarRascunhoEvento({ clienteId, funcionarioId, tipoEvento, dadosFormulario }) {
  if (!tipoEvento || !CATALOGO_ESOCIAL[tipoEvento]) {
    return { status: 400, corpo: { erro: `tipoEvento inválido ou não catalogado: ${tipoEvento ?? "(vazio)"}` } };
  }

  if (!dadosFormulario || typeof dadosFormulario !== "object") {
    return { status: 400, corpo: { erro: "dadosFormulario é obrigatório" } };
  }

  if (CATALOGO_ESOCIAL[tipoEvento].requerFuncionario && !funcionarioId) {
    return { status: 400, corpo: { erro: `${tipoEvento} (${CATALOGO_ESOCIAL[tipoEvento].nome}) exige funcionarioId` } };
  }

  if (funcionarioId) {
    // 404 idêntico ao de id inexistente: não revela funcionário de outro escritório.
    const { data: func, error: erroFunc } = await supabase
      .from("funcionarios")
      .select("id")
      .eq("id", funcionarioId)
      .eq("cliente_id", clienteId)
      .maybeSingle();
    if (erroFunc) {
      console.error("[esocial-rascunho.service] Erro ao verificar funcionário:", erroFunc.message);
      return { status: 500, corpo: { erro: "Erro ao verificar o funcionário" } };
    }
    if (!func) return { status: 404, corpo: { erro: "Funcionário não encontrado" } };
  }

  // --- Pré-requisito de cliente novo (Decisão 6 da reunião) --------------
  const { data: cliente, error: erroCliente } = await supabase
    .from("clientes")
    .select("esocial_configurado")
    .eq("id", clienteId)
    .maybeSingle();

  if (erroCliente) {
    console.error("[esocial-rascunho.service] Erro ao buscar cliente:", erroCliente.message);
    return { status: 500, corpo: { erro: "Erro ao verificar o cliente" } };
  }
  if (!cliente) {
    return { status: 404, corpo: { erro: "Cliente não encontrado" } };
  }

  if (!cliente.esocial_configurado) {
    const { count, error: erroCount } = await supabase
      .from("eventos_esocial")
      .select("id", { count: "exact", head: true })
      .eq("cliente_id", clienteId);

    if (erroCount) {
      console.error("[esocial-rascunho.service] Erro ao contar eventos:", erroCount.message);
      return { status: 500, corpo: { erro: "Erro ao verificar histórico do cliente" } };
    }

    if ((count ?? 0) === 0) {
      return {
        status: 409,
        corpo: {
          erro:
            "Cliente ainda não tem o eSocial configurado (Grupo 1). Confirme a configuração inicial antes de enviar o primeiro evento.",
          codigo: "ESOCIAL_NAO_CONFIGURADO",
        },
      };
    }
  }

  // --- Geração do XML (#ES-6) ------------------------------------------
  if (!eventoSuportado(tipoEvento)) {
    return {
      status: 422,
      corpo: {
        erro: `Evento ${tipoEvento} (${CATALOGO_ESOCIAL[tipoEvento].nome}) ainda não tem gerador de XML implementado`,
        codigo: "EVENTO_NAO_SUPORTADO",
      },
    };
  }

  let xml;
  try {
    const args = dadosFormulario.dadosAdmissao
      ? [dadosFormulario.funcionario, dadosFormulario.dadosAdmissao]
      : [dadosFormulario];
    xml = gerarXmlEvento(tipoEvento, ...args);
  } catch (err) {
    if (err instanceof ErroXmlESocial) {
      return { status: 422, corpo: { erro: err.message, camposFaltando: err.camposFaltando ?? [] } };
    }
    console.error("[esocial-rascunho.service] Erro inesperado ao gerar XML:", err);
    return { status: 500, corpo: { erro: "Erro ao gerar o XML do evento" } };
  }

  const { data, error } = await supabase
    .from("eventos_esocial")
    .insert({
      cliente_id: clienteId,
      funcionario_id: funcionarioId ?? null,
      tipo_evento: tipoEvento,
      xml_gerado: xml,
      dados_formulario: dadosFormulario,
      status: "rascunho",
    })
    .select()
    .maybeSingle();

  if (error) {
    console.error("[esocial-rascunho.service] Erro ao gravar rascunho:", error.message);
    return { status: 500, corpo: { erro: "Erro ao gravar o rascunho do evento" } };
  }

  console.log(
    `[esocial-rascunho.service] Rascunho criado — evento: ${data.id} | tipo: ${tipoEvento} | cliente: ${clienteId}`,
  );
  return { status: 201, corpo: data };
}
