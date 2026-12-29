// Ponte entre a aprovação de um evento do eSocial e a tabela `funcionarios`.
//
// Os endpoints do #ES-5 atendem o frontend. Esta integração interna permanece
// no service para não fazer uma chamada HTTP ao próprio backend ao aprovar um
// evento eSocial.

import supabase from "../config/database.js";
import { MOTIVO_DESLIGAMENTO, registrarDesligamento } from "./desligamento.service.js";
import { CATEGORIAS_ESTATUTARIAS, formatarData, formatarValor } from "../utils/esocial-xml.util.js";

// Aplica um normalizador do gerador (formatarData/formatarValor), devolvendo
// `null` em vez de propagar o ErroXmlESocial — a coluna correspondente é
// NOT NULL, então entrada inválida cai no guard de mapearFuncionario com
// mensagem clara, não num erro de constraint do Postgres.
function normalizar(fn) {
  try {
    const v = fn();
    return v === "" || v === undefined ? null : v;
  } catch {
    return null;
  }
}

// Extrai os campos de `funcionarios` a partir do formulário de um S-2200.
// O formulário segue o shape que o gerador de XML espera:
//   { funcionario: { cpf, nome, ... }, dadosAdmissao: { dataAdmissao, codCateg,
//     cargo: { nome, cbo }, remuneracao: { valorSalarioFixo }, ... } }
function mapearFuncionario(clienteId, dadosFormulario) {
  const f = dadosFormulario?.funcionario ?? {};
  const a = dadosFormulario?.dadosAdmissao ?? {};
  const estatutaria = CATEGORIAS_ESTATUTARIAS.has(Number(a.codCateg));

  // Categorias estatutárias (301/302/303/306/307/309/310/312/314) não têm
  // grupo remuneracao no S-2200 — infoEstatutario não carrega salário.
  // `funcionarios.salario` é NOT NULL, então usamos 0 como placeholder em vez
  // de bloquear a criação do registro por um campo que o evento nunca informa.
  const salario = estatutaria
    ? (normalizar(() => formatarValor(a.remuneracao?.valorSalarioFixo)) ?? "0.00")
    : normalizar(() => formatarValor(a.remuneracao?.valorSalarioFixo));

  return {
    cliente_id: clienteId,
    cpf: String(f.cpf ?? "").replace(/\D+/g, ""),
    nome: f.nome ?? null,
    data_admissao: normalizar(() => formatarData(a.dataAdmissao)), // -> "AAAA-MM-DD"
    endereco: f.endereco ?? null,
    cargo: a.cargo?.nome ?? null,
    cbo: a.cargo?.cbo != null ? String(a.cargo.cbo).replace(/\D+/g, "") : null,
    categoria: a.codCateg != null ? String(a.codCateg) : null,
    salario, // ponto decimal, 2 casas
  };
}

/**
 * Cria (ou reaproveita) o registro em `funcionarios` a partir de um S-2200
 * aprovado. Idempotente: a tabela tem UNIQUE(cliente_id, cpf, data_admissao),
 * então uma reexecução devolve o funcionário já existente em vez de estourar.
 *
 * @returns {Promise<{ funcionario: object|null, erro: string|null }>}
 */
export async function criarFuncionarioDeS2200({ clienteId, dadosFormulario }) {
  const registro = mapearFuncionario(clienteId, dadosFormulario);

  // Colunas NOT NULL de `funcionarios`: cpf, nome, data_admissao, categoria, salario.
  if (
    !registro.cpf ||
    !registro.nome ||
    !registro.data_admissao ||
    !registro.categoria ||
    registro.salario == null
  ) {
    return {
      funcionario: null,
      erro: "Formulário do S-2200 incompleto para criar o funcionário (cpf/nome/dataAdmissao/categoria/salário)",
    };
  }

  const { data: existente } = await supabase
    .from("funcionarios")
    .select("*")
    .eq("cliente_id", clienteId)
    .eq("cpf", registro.cpf)
    .eq("data_admissao", registro.data_admissao)
    .maybeSingle();

  if (existente) {
    return { funcionario: existente, erro: null };
  }

  const { data, error } = await supabase
    .from("funcionarios")
    .insert(registro)
    .select()
    .maybeSingle();

  if (error) {
    console.error(
      "[esocial-funcionario.service] Erro ao criar funcionário do S-2200:",
      error.message,
    );
    return { funcionario: null, erro: "Falha ao criar funcionário a partir do S-2200" };
  }

  return { funcionario: data, erro: null };
}

/**
 * Marca o desligamento em `funcionarios` a partir de um S-2299 aprovado, pela mesma
 * regra do PATCH /funcionarios/:id/desligar: não troca a data de quem já foi desligado
 * e não inventa data quando o formulário não traz uma válida.
 *
 * @returns {Promise<{ funcionario: object|null, erro: string|null }>}
 */
export async function desligarFuncionarioDeS2299({ clienteId, funcionarioId, dadosFormulario }) {
  if (!funcionarioId || !clienteId) {
    return { funcionario: null, erro: "S-2299 sem funcionarioId — desligamento não aplicado" };
  }

  const dataInformada =
    dadosFormulario?.dadosAdmissao?.desligamento?.data ??
    dadosFormulario?.desligamento?.data ??
    dadosFormulario?.dataDesligamento;

  const dataDesligamento = normalizar(() => formatarData(dataInformada));
  if (!dataDesligamento) {
    return {
      funcionario: null,
      erro: "S-2299 sem data de desligamento válida — desligamento não aplicado",
    };
  }

  const { funcionario, motivo } = await registrarDesligamento({
    clienteId,
    funcionarioId,
    data: dataDesligamento,
  });

  if (!motivo) return { funcionario, erro: null };

  if (motivo === MOTIVO_DESLIGAMENTO.JA_DESLIGADO) {
    const dataAtual = String(funcionario.data_desligamento).slice(0, 10);
    if (dataAtual === dataDesligamento) return { funcionario, erro: null };
    return {
      funcionario: null,
      erro: `Funcionário já desligado em ${dataAtual.split("-").reverse().join("/")} — data mantida`,
    };
  }

  return { funcionario: null, erro: "Falha ao registrar desligamento a partir do S-2299" };
}
