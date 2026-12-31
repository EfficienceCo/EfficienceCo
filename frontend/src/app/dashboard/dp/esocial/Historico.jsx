import { CATALOGO_ESOCIAL } from '../../../../lib/esocial-catalogo';
import { formatarDataHora } from '../../../../lib/formatadores';
import StatusBadge from './StatusBadge';

export default function Historico({ historico, isLoading, erro, onAbrirEvento }) {
  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
          Histórico de eventos
        </p>
        {isLoading ? <span className="text-xs text-zinc-400">Carregando...</span> : null}
      </div>
      {erro ? (
        <p className="mt-3 text-sm text-rose-700">{erro}</p>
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
  );
}
