import { CATALOGO_ESOCIAL, EVENTOS_POR_GRUPO } from '../../../../lib/esocial-catalogo';
import { formatarData } from '../../../../lib/formatadores';

function rotuloFuncionario({ nome, cpf, id, data_desligamento: desligadoEm }) {
  const quem = nome || cpf || id;
  return desligadoEm ? `${quem} (desligado em ${formatarData(desligadoEm)})` : quem;
}

export default function PassoSelecionarEvento({
  tipoEvento,
  onSelecionar,
  usaFuncionario,
  exigeFuncionario,
  geradorDisponivel,
  funcionarios,
  isLoadingFuncionarios,
  funcionarioId,
  onSelecionarFuncionario,
  erroFuncionarios,
  onAvancar,
}) {
  // O escolhido pode ter ficado de outro evento: só vale se estiver na lista carregada.
  const escolhido = funcionarios.some((f) => f.id === funcionarioId);
  const semEscolha = exigeFuncionario
    ? 'Selecione um funcionário'
    : 'Trabalhador sem cadastro de funcionário (ex.: autônomo)';
  const podeAvancar =
    geradorDisponivel && (!usaFuncionario || escolhido || (!exigeFuncionario && !funcionarioId));

  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Tipo de evento</p>
      <div className="mt-4 space-y-5">
        {EVENTOS_POR_GRUPO.map((grupo) => (
          <div key={grupo.grupo}>
            <p className="text-sm font-semibold text-zinc-800">{grupo.titulo}</p>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {grupo.eventos.map((evento) => {
                const selecionado = evento.codigo === tipoEvento;
                return (
                  <button
                    key={evento.codigo}
                    type="button"
                    aria-pressed={selecionado}
                    onClick={() => onSelecionar(evento.codigo)}
                    className={`rounded-lg border p-3 text-left transition ${
                      selecionado
                        ? 'border-zinc-900 bg-zinc-900/5 ring-1 ring-zinc-900'
                        : 'border-zinc-200 hover:border-zinc-300'
                    } ${evento.geradorDisponivel ? '' : 'opacity-70'}`}
                  >
                    <p className="text-sm font-semibold text-zinc-900">{evento.codigo}</p>
                    <p className="text-xs text-zinc-500">{evento.nome}</p>
                    {!evento.geradorDisponivel ? (
                      <p className="mt-1 text-[11px] font-medium text-amber-600">
                        Em desenvolvimento
                      </p>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {!geradorDisponivel ? (
        <p className="mt-4 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800 ring-1 ring-amber-200">
          O formulário de {tipoEvento} ainda não está disponível. Escolha um evento sem o aviso
          &quot;Em desenvolvimento&quot;.
        </p>
      ) : null}

      {usaFuncionario ? (
        <div className="mt-4 max-w-md">
          <label className="space-y-1.5">
            <span className="block text-xs font-medium text-zinc-700">
              Funcionário {exigeFuncionario ? <span className="text-rose-500">*</span> : null}
            </span>
            <select
              value={funcionarioId}
              onChange={(evento) => onSelecionarFuncionario(evento.target.value)}
              className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200"
            >
              <option value="">
                {isLoadingFuncionarios ? 'Carregando funcionários...' : semEscolha}
              </option>
              {funcionarios.map((funcionario) => (
                <option key={funcionario.id} value={funcionario.id}>
                  {rotuloFuncionario(funcionario)}
                </option>
              ))}
            </select>
          </label>
          {erroFuncionarios ? (
            <p className="mt-2 text-xs text-amber-700">{erroFuncionarios}</p>
          ) : null}
          {exigeFuncionario && !erroFuncionarios && !isLoadingFuncionarios && funcionarios.length === 0 ? (
            <p className="mt-2 text-xs text-zinc-600">
              Nenhum funcionário cadastrado para este cliente. Aprovar uma admissão (S-2200) cria o
              cadastro.
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="mt-5">
        <button
          type="button"
          onClick={onAvancar}
          disabled={!podeAvancar}
          className="inline-flex items-center gap-2 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          Avançar para o formulário
        </button>
      </div>
    </section>
  );
}
