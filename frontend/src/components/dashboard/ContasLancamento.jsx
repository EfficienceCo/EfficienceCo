'use client';

// Partida dobrada no lançamento (#817): campos das contas, "Classificar" e competência fechada.
import { useState } from 'react';
import Link from 'next/link';
import useModalAcessivel from '../../hooks/useModalAcessivel';
import { atualizarLancamentoContabil } from '../../services/conciliacao.service';
import { obterMensagemErro } from '../../app/dashboard/contabil/conciliacao/mensagens-conciliacao';

const CAMPOS = [
  ['conta_debito_id', 'Conta débito'],
  ['conta_credito_id', 'Conta crédito'],
];

export const semConta = (lancamento) => !lancamento?.conta_debito_id || !lancamento?.conta_credito_id;

// As duas ou nenhuma, e diferentes: a mesma regra do backend.
export function erroDasContas({ conta_debito_id: debito, conta_credito_id: credito }) {
  if (!debito && !credito) return '';
  if (!debito || !credito) return 'Escolha a conta débito e a conta crédito.';
  return debito === credito ? 'Conta débito e conta crédito devem ser diferentes.' : '';
}

// O 409 do backend já explica; aqui entra o caminho para reabrir.
export function LinkCompetenciaFechada({ mensagem, clienteId }) {
  if (!mensagem.startsWith('Competência fechada')) return null;
  return (
    <Link href={`/dashboard/contabil/balancete?clienteId=${clienteId}`} className="ml-1 font-semibold underline">
      Ver balancetes
    </Link>
  );
}

export function CamposContas({ contas, valores, onChange, disabled, erroContas, required }) {
  return (
    <>
      {CAMPOS.map(([nome, rotulo]) => (
        <label key={nome} className="block min-w-0 space-y-2">
          <span className="block text-sm font-medium text-zinc-700">{rotulo}</span>
          <select
            name={nome}
            value={valores[nome]}
            onChange={onChange}
            disabled={disabled}
            required={required}
            className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 outline-none focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200"
          >
            <option value="">{required ? 'Selecione' : 'Sem conta'}</option>
            {contas.map((conta) => (
              <option key={conta.id} value={conta.id}>
                {conta.codigo} - {conta.nome}
              </option>
            ))}
          </select>
        </label>
      ))}
      {erroContas ? <p className="text-sm text-rose-700 sm:col-span-2">{erroContas}</p> : null}
      {!erroContas && contas.length === 0 ? (
        <p className="text-sm text-zinc-600 sm:col-span-2">
          Nenhuma conta analítica para escolher.{' '}
          <Link href="/dashboard/contabil/plano-contas" className="font-medium text-sky-700 underline">
            Abrir o plano de contas
          </Link>
        </p>
      ) : null}
    </>
  );
}

export function ModalClassificar({ lancamento, gatilho, contas, erroContas, clienteId, onFechar, onSalvo }) {
  const [valores, setValores] = useState({
    conta_debito_id: lancamento.conta_debito_id || '',
    conta_credito_id: lancamento.conta_credito_id || '',
  });
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const fechar = () => {
    if (!salvando) onFechar();
  };
  const modal = useModalAcessivel(true, fechar);
  modal.gatilhoRef.current = gatilho;

  async function salvar(event) {
    event.preventDefault();
    const invalido = !valores.conta_debito_id || !valores.conta_credito_id
      ? 'Escolha a conta débito e a conta crédito.'
      : erroDasContas(valores);
    if (invalido) {
      setErro(invalido);
      return;
    }
    setSalvando(true);
    setErro('');
    try {
      onSalvo(await atualizarLancamentoContabil(lancamento.id, valores));
    } catch (error) {
      setErro(obterMensagemErro(error, 'Não foi possível classificar o lançamento.'));
      setSalvando(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4">
      <section
        ref={modal.dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-classificar"
        tabIndex={-1}
        className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-5 shadow-xl outline-none"
      >
        <h2 id="titulo-classificar" className="text-lg font-semibold text-zinc-900">
          Classificar lançamento
        </h2>
        <p className="mt-1 text-sm text-zinc-600 [overflow-wrap:anywhere]">{lancamento.descricao}</p>
        <form className="mt-4 space-y-4" onSubmit={salvar} noValidate>
          <CamposContas
            contas={contas}
            erroContas={erroContas}
            valores={valores}
            onChange={(event) => setValores({ ...valores, [event.target.name]: event.target.value })}
            disabled={salvando}
            required
          />
          {erro ? (
            <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {erro}
              <LinkCompetenciaFechada mensagem={erro} clienteId={clienteId} />
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={fechar}
              disabled={salvando}
              className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-60"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={salvando}
              className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-60"
            >
              {salvando ? 'Salvando...' : 'Salvar contas'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
