// Campos usados pelos formulários de todos os eventos do eSocial.

export function Campo({ label, value, onChange, obrigatorio, placeholder, type = 'text', className = '' }) {
  return (
    <label className={`space-y-1.5 ${className}`}>
      <span className="block text-xs font-medium text-zinc-700">
        {label}
        {obrigatorio ? <span aria-hidden="true" className="text-rose-500"> *</span> : null}
      </span>
      <input
        type={type}
        value={value ?? ''}
        placeholder={placeholder}
        onChange={(evento) => onChange(evento.target.value)}
        className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200"
      />
    </label>
  );
}

export function CampoSelect({ label, value, onChange, opcoes, obrigatorio, disabled, ajuda, placeholder = 'Selecione', className = '' }) {
  return (
    <label className={`space-y-1.5 ${className}`}>
      <span className="block text-xs font-medium text-zinc-700">
        {label}
        {obrigatorio ? <span aria-hidden="true" className="text-rose-500"> *</span> : null}
      </span>
      <select
        value={value ?? ''}
        disabled={disabled}
        onChange={(evento) => onChange(evento.target.value)}
        className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 disabled:cursor-not-allowed disabled:bg-zinc-100 disabled:text-zinc-500"
      >
        <option value="">{placeholder}</option>
        {opcoes.map((opcao) => {
          const val = typeof opcao === 'string' ? opcao : opcao.value;
          const lab = typeof opcao === 'string' ? opcao : opcao.label;
          return (
            <option key={val} value={val}>
              {lab}
            </option>
          );
        })}
      </select>
      {ajuda ? <span className="block text-[11px] text-zinc-400">{ajuda}</span> : null}
    </label>
  );
}

export function Fieldset({ titulo, descricao, children }) {
  return (
    <fieldset className="rounded-lg border border-zinc-200 p-4">
      <legend className="px-1 text-sm font-semibold text-zinc-800">{titulo}</legend>
      {descricao ? <p className="mb-3 text-xs text-zinc-500">{descricao}</p> : null}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
    </fieldset>
  );
}

export function ToggleGrupo({ titulo, ativo, onToggle, children }) {
  return (
    <div className="rounded-lg border border-zinc-200 p-4">
      <label className="flex items-center gap-2 text-sm font-semibold text-zinc-800">
        <input
          type="checkbox"
          checked={ativo}
          onChange={(evento) => onToggle(evento.target.checked)}
          className="h-4 w-4 rounded border-zinc-300"
        />
        Incluir {titulo.toLowerCase()}
      </label>
      {ativo ? <div className="mt-3">{children}</div> : null}
    </div>
  );
}
