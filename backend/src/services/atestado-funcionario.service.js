import supabase from "../config/database.js";
import { buscarTodasAsLinhas } from "../utils/paginacao.util.js";
import { exigirDados } from "../utils/erro-http.util.js";
import { cpfValido, normalizarCpf } from "../utils/comum.util.js";
import { hojeNoBrasil } from "../utils/periodo.util.js";

const COLUNAS = "id, cliente_id, nome, cpf, categoria, data_admissao, data_desligamento";

function normalizarNome(nome) {
  return String(nome ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase()
    .replace(/[^a-z]+/g, " ").trim();
}

export async function buscarFuncionarioPorId(id, clienteId) {
  return exigirDados(
    supabase.from("funcionarios").select(COLUNAS).eq("id", id).eq("cliente_id", clienteId).maybeSingle(),
  );
}

/**
 * Funcionário do escritório que bate com o atestado: CPF ou nome completo igual (sem acento), com
 * vínculo ativo na data. Só vale correspondência única; homônimo ou dois vínculos devolvem null.
 */
export async function sugerirFuncionario({ clienteId, cpf, nome, data }) {
  const cpfLido = normalizarCpf(cpf);
  const nomeLido = normalizarNome(nome);
  if (!cpfValido(cpfLido) && !nomeLido.includes(" ")) return null;

  const dia = data ?? hojeNoBrasil();
  const funcionarios = await exigirDados(buscarTodasAsLinhas(() =>
    supabase.from("funcionarios").select(COLUNAS).eq("cliente_id", clienteId).order("id"),
  ));
  const iguais = funcionarios.filter((f) =>
    (cpfValido(cpfLido) ? f.cpf === cpfLido : normalizarNome(f.nome) === nomeLido)
    && f.data_admissao <= dia && (!f.data_desligamento || f.data_desligamento >= dia));
  return iguais.length === 1 ? iguais[0] : null;
}
