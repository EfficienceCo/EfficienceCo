// Editor de demonstrativos, estabelecimentos e rubricas do S-2299 e do S-1200, e os dias do
// intermitente. `campo` vem de ligarCampos e usa os caminhos de eventos/demonstrativos.js.
import { IND_APUR_IR } from '../../../../lib/esocial-tabelas';
import { TP_INSC_LOCAL } from './blocos';
import { Campo, CampoSelect } from './campos';
import { novaRubrica } from './eventos/demonstrativos';
import { diasDoMes, temHorasPorDia } from './eventos/intermitente';

/**
 * Itens numerados, com pelo menos um. `novo(itens)` cria o próximo e
 * `children(caminhoDoItem, item)` desenha os campos.
 */
export function Lista({ campo, caminho, nome, novo, maximo, children }) {
  const { value: itens, onChange } = campo(caminho);
  return (
    <div className="space-y-3">
      {itens.map((item, indice) => (
        <fieldset key={indice} className="min-w-0 rounded-md border border-zinc-200 p-3">
          <legend className="px-1 text-xs font-semibold text-zinc-700">
            {nome} {indice + 1}
          </legend>
          <div className="space-y-3">{children(`${caminho}.${indice}`, item)}</div>
          {itens.length > 1 ? (
            <button
              type="button"
              onClick={() => onChange(itens.filter((_, i) => i !== indice))}
              className="mt-3 text-xs font-medium text-rose-600 hover:underline"
            >
              Remover {nome.toLowerCase()} {indice + 1}
            </button>
          ) : null}
        </fieldset>
      ))}
      {itens.length < maximo ? (
        <button
          type="button"
          onClick={() => onChange([...itens, novo(itens)])}
          className="rounded-md border border-zinc-300 px-3 py-1 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50"
        >
          Adicionar {nome.toLowerCase()}
        </button>
      ) : null}
    </div>
  );
}

export function Grade({ children }) {
  return <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{children}</div>;
}

export function CamposEstabelecimento({ campo, base }) {
  return (
    <>
      <CampoSelect {...campo(`${base}.tpInsc`, 'Tipo de inscrição')} obrigatorio opcoes={TP_INSC_LOCAL} />
      <Campo {...campo(`${base}.nrInsc`, 'Número de inscrição')} obrigatorio />
      <Campo
        {...campo(`${base}.codLotacao`, 'Código da lotação')}
        obrigatorio
        ajuda="O mesmo da tabela de lotações (S-1020)."
      />
    </>
  );
}

export function Rubricas({ campo, base, comApuracaoIR }) {
  return (
    <Lista campo={campo} caminho={`${base}.rubricas`} nome="Rubrica" novo={novaRubrica} maximo={200}>
      {(rubrica) => (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Campo {...campo(`${rubrica}.codigo`, 'Código')} obrigatorio />
          <Campo {...campo(`${rubrica}.tabela`, 'Tabela')} obrigatorio />
          <Campo {...campo(`${rubrica}.quantidade`, 'Quantidade')} />
          <Campo {...campo(`${rubrica}.fator`, 'Fator')} />
          <Campo {...campo(`${rubrica}.valor`, 'Valor (R$)')} obrigatorio placeholder="0,00" />
          {comApuracaoIR ? (
            <CampoSelect {...campo(`${rubrica}.indApurIR`, 'Apuração do IR')} obrigatorio opcoes={IND_APUR_IR} />
          ) : null}
        </div>
      )}
    </Lista>
  );
}

export function AjudaRubricas() {
  return (
    <p className="text-xs text-zinc-500">
      Use os códigos da tabela de rubricas enviada ao eSocial (S-1010). O valor é sempre positivo, também
      nos descontos: o cadastro da rubrica é que diz se ela soma ou desconta.
    </p>
  );
}

/** `mes`: "AAAA-MM", para mostrar só os dias que existem. */
export function DiasTrabalhados({ campo, form, mes }) {
  const { label, erro, mostrarErro, exigido, onChange } = campo('intermitente');
  const { semTrabalho, dias } = form.intermitente;
  const mensagem = (mostrarErro && erro) || (exigido && 'O gerador do XML exige este campo.');
  const ultimo = Math.max(diasDoMes(mes), ...Object.keys(dias).map(Number));

  function alternarDia(dia) {
    const { [dia]: marcado, ...outros } = dias;
    onChange({ semTrabalho, dias: marcado === undefined ? { ...dias, [dia]: '' } : outros });
  }

  return (
    <fieldset className="rounded-lg border border-zinc-200 p-4">
      <legend className="px-1 text-sm font-semibold text-zinc-800">{label}</legend>
      <label className="flex items-center gap-2 text-sm text-zinc-800">
        <input
          type="checkbox"
          checked={semTrabalho}
          onChange={(evento) => onChange({ semTrabalho: evento.target.checked, dias })}
          className="h-4 w-4 rounded border-zinc-300"
        />
        Não trabalhou no mês
      </label>
      {!semTrabalho ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {Array.from({ length: ultimo }, (_, i) => String(i + 1)).map((dia) => {
            const marcado = dias[dia] !== undefined;
            return (
              <button
                key={dia}
                type="button"
                aria-pressed={marcado}
                aria-label={`Dia ${dia}`}
                onClick={() => alternarDia(dia)}
                className={`h-9 w-9 rounded-md text-sm ring-1 transition ${
                  marcado
                    ? 'bg-zinc-900 text-white ring-zinc-900'
                    : 'bg-white text-zinc-700 ring-zinc-300 hover:bg-zinc-50'
                }`}
              >
                {dia}
              </button>
            );
          })}
        </div>
      ) : null}
      {!semTrabalho && temHorasPorDia(form) && Object.keys(dias).length ? (
        <div className="mt-4">
          <p className="mb-2 text-xs text-zinc-500">Horas de cada dia: só para segurado especial.</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {Object.keys(dias).map((dia) => (
              <Campo key={dia} {...campo(`intermitente.dias.${dia}`, `Dia ${dia} — horas`)} placeholder="08:00" />
            ))}
          </div>
        </div>
      ) : null}
      {mensagem ? (
        <p role="alert" className="mt-2 text-xs text-rose-700">
          {mensagem}
        </p>
      ) : null}
    </fieldset>
  );
}
