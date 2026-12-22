// Erro ao carregar dados com saída: sem "Tentar de novo" a única saída era recarregar a
// página. Usado na tela principal da Conciliação (TELA-CONC) e na revisão (TELA-CONC-REV).
export default function ErroComRetentativa({ mensagem, onTentarDeNovo, className = 'm-5', children }) {
  return (
    <div
      className={`${className} flex flex-col gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 sm:flex-row sm:items-center sm:justify-between`}
    >
      <p>{mensagem}</p>
      <div className="flex shrink-0 flex-wrap items-center gap-3 self-start sm:self-auto">
        {children}
        <button
          type="button"
          onClick={onTentarDeNovo}
          className="rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-800 transition hover:bg-rose-100"
        >
          Tentar de novo
        </button>
      </div>
    </div>
  );
}
