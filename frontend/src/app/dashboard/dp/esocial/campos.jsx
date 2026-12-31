import { useId, useState } from 'react';
import { gravarCaminho, lerCaminho } from './eventos/caminhos';

// Campos usados pelos formulários de todos os eventos do eSocial.

const CLASSES_CONTROLE =
  'w-full rounded-md border px-3 py-2 text-sm text-zinc-900 outline-none transition focus:ring-2';
const BORDA_NORMAL = 'border-zinc-300 focus:border-zinc-500 focus:ring-zinc-200';
const BORDA_ERRO = 'border-rose-400 focus:border-rose-500 focus:ring-rose-100';

/**
 * Propriedades de um campo a partir do caminho dele no formulário: rótulo, valor e erro.
 * `raiz` é o grupo onde o caminho começa. `erros` e `faltando` (o que o 422 apontou) usam
 * como chave o rótulo completo, dado por `rotulo(caminho)`; na tela pode aparecer um mais curto.
 */
export function ligarCampos({ rotulo, raiz, form, setForm, erros, mostrarErros, faltando }) {
  return (caminho, label) => {
    const completo = raiz ? `${raiz}.${caminho}` : caminho;
    const chave = rotulo(caminho);
    return {
      label: label ?? chave,
      value: lerCaminho(form, completo),
      onChange: (valor) => setForm((anterior) => gravarCaminho(anterior, completo, valor)),
      erro: erros[chave],
      mostrarErro: mostrarErros,
      exigido: faltando.includes(chave),
    };
  };
}

// O erro aparece depois da tentativa de revisar ou ao sair de um campo preenchido, para
// não reclamar de uma data que ainda está sendo digitada.
function useErroDoCampo({ erro, mostrarErro, exigido, value }) {
  const id = useId();
  const [saiu, setSaiu] = useState(false);
  let mensagem = '';
  if (erro && (mostrarErro || (saiu && value))) mensagem = erro;
  else if (exigido && !value) mensagem = 'O gerador do XML exige este campo.';

  return {
    controle: {
      onBlur: () => setSaiu(true),
      'aria-invalid': mensagem ? true : undefined,
      'aria-describedby': mensagem ? id : undefined,
      className: `${CLASSES_CONTROLE} ${mensagem ? BORDA_ERRO : BORDA_NORMAL}`,
    },
    // Fora do <label>, para não entrar no nome acessível do campo.
    aviso: mensagem ? (
      <p id={id} className="mt-1 text-xs text-rose-700">
        {mensagem}
      </p>
    ) : null,
  };
}

function Rotulo({ label, obrigatorio }) {
  return (
    <span className="block text-xs font-medium text-zinc-700">
      {label}
      {obrigatorio ? <span aria-hidden="true" className="text-rose-500"> *</span> : null}
    </span>
  );
}

export function Campo({ label, value, onChange, obrigatorio, placeholder, ajuda, erro, mostrarErro, exigido, type = 'text', className = '' }) {
  const { controle, aviso } = useErroDoCampo({ erro, mostrarErro, exigido, value });
  return (
    <div className={className}>
      <label className="block space-y-1.5">
        <Rotulo label={label} obrigatorio={obrigatorio} />
        <input
          type={type}
          value={value ?? ''}
          placeholder={placeholder}
          onChange={(evento) => onChange(evento.target.value)}
          {...controle}
        />
        {ajuda ? <span className="block text-[11px] text-zinc-500">{ajuda}</span> : null}
      </label>
      {aviso}
    </div>
  );
}

export function CampoSelect({ label, value, onChange, opcoes, obrigatorio, disabled, ajuda, erro, mostrarErro, exigido, placeholder = 'Selecione', className = '' }) {
  const { controle, aviso } = useErroDoCampo({ erro, mostrarErro, exigido, value });
  return (
    <div className={className}>
      <label className="block space-y-1.5">
        <Rotulo label={label} obrigatorio={obrigatorio} />
        <select
          value={value ?? ''}
          disabled={disabled}
          onChange={(evento) => onChange(evento.target.value)}
          {...controle}
          className={`${controle.className} disabled:cursor-not-allowed disabled:bg-zinc-100 disabled:text-zinc-500`}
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
      {aviso}
    </div>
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
