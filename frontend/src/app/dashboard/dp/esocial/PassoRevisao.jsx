import Spinner from '../../../../components/ui/Spinner';
import { CATALOGO_ESOCIAL, EFEITO_NO_CADASTRO } from '../../../../lib/esocial-catalogo';
import { formatarDataHora } from '../../../../lib/formatadores';
import ResultadoTransmissao from './ResultadoTransmissao';
import StatusBadge from './StatusBadge';
import Transmissao from './Transmissao';

export default function PassoRevisao({
  evento,
  xml,
  jaAprovado,
  posAprovacao,
  onAprovar,
  isAprovando,
  erroAprovar,
  avisoAprovacao,
  onBaixar,
  isBaixando,
  erroDownload,
  onNovoEvento,
  podeGerir,
  isTransmitindo,
  setIsTransmitindo,
  onTransmitido,
}) {
  const aprovado = jaAprovado || posAprovacao;

  return (
    <section className="space-y-5 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
          Revisão do evento
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <span className="text-sm font-semibold text-zinc-900">
            {evento.tipo_evento} — {CATALOGO_ESOCIAL[evento.tipo_evento]?.nome || ''}
          </span>
          <StatusBadge status={evento.status} />
          {evento.aprovado_por ? (
            <span className="text-xs text-zinc-500">
              Aprovado por {evento.aprovado_por}
              {evento.aprovado_em ? ` em ${formatarDataHora(evento.aprovado_em)}` : ''}
            </span>
          ) : null}
        </div>
      </div>

      <ResultadoTransmissao evento={evento} />

      {podeGerir && EFEITO_NO_CADASTRO[evento.tipo_evento] ? (
        <p className="rounded-md bg-sky-50 px-3 py-2 text-sm text-sky-900 ring-1 ring-sky-200">
          {EFEITO_NO_CADASTRO[evento.tipo_evento]}
        </p>
      ) : null}

      {/* AVISO DE RESPONSABILIDADE — destaque obrigatório em todos os caminhos */}
      <div className="flex gap-4 rounded-lg border-2 border-amber-400 bg-amber-50 p-5">
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="mt-0.5 h-7 w-7 shrink-0 text-amber-600"
        >
          <path d="M10.3 3.9 2.6 17a1.8 1.8 0 0 0 1.6 2.7h15.6a1.8 1.8 0 0 0 1.6-2.7L13.7 3.9a1.8 1.8 0 0 0-3.4 0Z" />
          <path d="M12 9v4" />
          <path d="M12 16.5h.01" />
        </svg>
        <div>
          <p className="text-base font-bold text-amber-900">Responsabilidade pelo conteúdo</p>
          <p className="mt-1 text-sm leading-6 text-amber-900">
            Ao aprovar este evento, você declara ter conferido todas as informações do XML abaixo e
            assume a responsabilidade legal pelo seu conteúdo perante o eSocial. A revisão e a
            aprovação humana são obrigatórias — inclusive quando o evento for apenas baixado, sem
            transmissão por aqui.
          </p>
        </div>
      </div>

      {/* XML completo, rolável */}
      <div>
        <p className="mb-1 text-xs font-medium text-zinc-700">XML gerado</p>
        <pre className="max-h-[480px] overflow-auto rounded-md border border-zinc-200 bg-zinc-950 p-4 text-xs leading-5 text-zinc-100">
          <code>{xml || 'XML não disponível para este evento.'}</code>
        </pre>
      </div>

      {avisoAprovacao ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
          <p className="text-sm font-medium text-amber-800">Aprovação registrada com aviso</p>
          <p className="mt-1 text-sm text-amber-700">{avisoAprovacao}</p>
        </div>
      ) : null}

      {erroAprovar ? (
        <p className="rounded-md bg-rose-50 p-3 text-sm text-rose-700 ring-1 ring-rose-200">{erroAprovar}</p>
      ) : null}
      {erroDownload ? (
        <p className="rounded-md bg-rose-50 p-3 text-sm text-rose-700 ring-1 ring-rose-200">{erroDownload}</p>
      ) : null}

      {podeGerir && aprovado ? (
        <Transmissao
          key={evento.id}
          evento={evento}
          enviando={isTransmitindo}
          setEnviando={setIsTransmitindo}
          onAtualizado={onTransmitido}
        />
      ) : null}

      <div className="flex flex-wrap gap-3">
        {!aprovado && podeGerir ? (
          <button
            type="button"
            onClick={onAprovar}
            disabled={isAprovando}
            className="inline-flex items-center gap-2 rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isAprovando ? <Spinner cor="claro" /> : null}
            {isAprovando ? 'Aprovando...' : 'Aprovar'}
          </button>
        ) : null}
        {aprovado ? (
          <button
            type="button"
            onClick={onBaixar}
            disabled={isBaixando}
            className="inline-flex items-center gap-2 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isBaixando ? <Spinner cor="claro" /> : null}
            {isBaixando ? 'Baixando...' : 'Baixar XML'}
          </button>
        ) : null}

        <button
          type="button"
          onClick={onNovoEvento}
          disabled={isTransmitindo}
          className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {podeGerir ? 'Novo evento' : 'Voltar ao histórico'}
        </button>
      </div>
    </section>
  );
}
