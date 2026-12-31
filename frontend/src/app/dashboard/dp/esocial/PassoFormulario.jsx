import Spinner from '../../../../components/ui/Spinner';

// Casca do passo 2, igual para todos os eventos: título, pendências, erro do envio e botões.
// Os campos de cada evento vêm em `children`.
export default function PassoFormulario({
  titulo,
  erros,
  mostrarErros,
  onVoltar,
  onRevisar,
  isSubmetendo,
  erroSubmit,
  isAdminEfficience,
  onConfirmarEsocialConfigurado,
  isConfigurandoEsocial,
  children,
}) {
  const listaErros = Object.entries(erros);

  return (
    <section className="space-y-5 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
            Formulário — {titulo}
          </p>
          <p className="mt-1 text-sm text-zinc-500">
            Campos com <span className="text-rose-500">*</span> são obrigatórios. A validação é em
            tempo real; o XML só é gerado quando tudo estiver consistente.
          </p>
        </div>
      </div>

      {children}

      {/* Pendências de validação — aparecem depois da primeira tentativa de revisar */}
      {mostrarErros && listaErros.length > 0 ? (
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-4">
          <p className="text-sm font-semibold text-rose-800">
            {listaErros.length} pendência(s) antes de revisar:
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-rose-700">
            {listaErros.map(([campo, mensagem]) => (
              <li key={campo}>
                <span className="font-medium">{campo}:</span> {mensagem}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {erroSubmit ? (
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-4">
          <p className="text-sm font-semibold text-rose-800">{erroSubmit.mensagem}</p>
          {erroSubmit.codigo === 'ESOCIAL_NAO_CONFIGURADO' ? (
            <div className="mt-1 space-y-2">
              <p className="text-sm text-rose-700">
                É o primeiro evento deste cliente. Confirme com quem faz a configuração inicial do
                eSocial (Grupo 1) antes de enviar.
              </p>
              {isAdminEfficience ? (
                <button
                  type="button"
                  onClick={onConfirmarEsocialConfigurado}
                  disabled={isConfigurandoEsocial}
                  className="rounded-md bg-rose-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isConfigurandoEsocial
                    ? 'Confirmando...'
                    : 'Já configurei o Grupo 1 — liberar e tentar novamente'}
                </button>
              ) : null}
            </div>
          ) : null}
          {erroSubmit.camposFaltando?.length ? (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-rose-700">
              {erroSubmit.camposFaltando.map((campo) => (
                <li key={campo}>{campo}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={onVoltar}
          className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50"
        >
          Voltar
        </button>
        <button
          type="button"
          onClick={onRevisar}
          disabled={isSubmetendo}
          className="inline-flex items-center gap-2 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmetendo ? <Spinner cor="claro" /> : null}
          {isSubmetendo ? 'Gerando XML...' : 'Revisar'}
        </button>
        {listaErros.length > 0 ? (
          <span className="self-center text-xs text-zinc-500">
            {listaErros.length} campo(s) obrigatório(s) pendente(s)
          </span>
        ) : null}
      </div>
    </section>
  );
}
