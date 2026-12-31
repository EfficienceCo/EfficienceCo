import { CATALOGO_ESOCIAL, EVENTOS_POR_GRUPO } from '../../../../lib/esocial-catalogo';
import { formatarDataHora } from '../../../../lib/formatadores';
import StatusBadge from './StatusBadge';

export default function PassoSelecionarEvento({
  tipoEvento,
  onSelecionar,
  exigeFuncionario,
  geradorDisponivel,
  funcionarios,
  funcionarioId,
  onSelecionarFuncionario,
  erroFuncionarios,
  onAvancar,
  historico,
  isLoadingHistorico,
  erroHistorico,
  onAbrirEvento,
}) {
  const podeAvancar = geradorDisponivel && (!exigeFuncionario || Boolean(funcionarioId));

  return (
    <div className="space-y-6">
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
                          Gerador em desenvolvimento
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
            O gerador de XML de {tipoEvento} ainda não está disponível. Nesta versão só o evento
            S-2200 (Admissão) pode ser preenchido e transmitido.
          </p>
        ) : null}

        {exigeFuncionario ? (
          <div className="mt-4 max-w-md">
            <label className="space-y-1.5">
              <span className="block text-xs font-medium text-zinc-700">
                Funcionário <span className="text-rose-500">*</span>
              </span>
              <select
                value={funcionarioId}
                onChange={(evento) => onSelecionarFuncionario(evento.target.value)}
                className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200"
              >
                <option value="">Selecione um funcionário</option>
                {funcionarios.map((funcionario) => (
                  <option key={funcionario.id} value={funcionario.id}>
                    {funcionario.nome || funcionario.cpf || funcionario.id}
                  </option>
                ))}
              </select>
            </label>
            {erroFuncionarios ? (
              <p className="mt-2 text-xs text-amber-700">{erroFuncionarios}</p>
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

      {/* Histórico */}
      <section className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
            Histórico de eventos
          </p>
          {isLoadingHistorico ? <span className="text-xs text-zinc-400">Carregando...</span> : null}
        </div>
        {erroHistorico ? (
          <p className="mt-3 text-sm text-rose-700">{erroHistorico}</p>
        ) : historico.length === 0 ? (
          <p className="mt-3 text-sm text-zinc-500">Nenhum evento gerado para este cliente ainda.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-200 text-xs uppercase tracking-wide text-zinc-500">
                  <th className="py-2 pr-4">Evento</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4">Criado em</th>
                  <th className="py-2 pr-4">Aprovado por</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {historico.map((evento) => (
                  <tr key={evento.id} className="border-b border-zinc-100">
                    <td className="py-2 pr-4 font-medium text-zinc-900">
                      {evento.tipo_evento}
                      <span className="block text-xs font-normal text-zinc-500">
                        {CATALOGO_ESOCIAL[evento.tipo_evento]?.nome || ''}
                      </span>
                    </td>
                    <td className="py-2 pr-4">
                      <StatusBadge status={evento.status} />
                    </td>
                    <td className="py-2 pr-4 text-zinc-600">{formatarDataHora(evento.criado_em)}</td>
                    <td className="py-2 pr-4 text-zinc-600">{evento.aprovado_por || '-'}</td>
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        onClick={() => onAbrirEvento(evento)}
                        className="rounded-md border border-zinc-300 px-3 py-1 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50"
                      >
                        Abrir
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
