'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '../../../../../context/AuthContext';
import ErroComRetentativa from '../../../../../components/ui/ErroComRetentativa';
import useModalAcessivel from '../../../../../hooks/useModalAcessivel';
import { baixarBalancetePDF, buscarBalancete, reabrirBalancete } from '../../../../../services/contabil.service';
import { obterMensagemErro } from '../../conciliacao/mensagens-conciliacao';
import { rotulo } from '../rotulo';

const MOTIVO_MAXIMO = 500;
const PERFIS_QUE_REABREM = ['admin_efficience', 'admin_cliente'];

const BOTAO =
  'rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-60';
const BOTAO_SECUNDARIO =
  'rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60';

const COLUNAS = ['Saldo anterior', 'Débitos', 'Créditos', 'Saldo atual', 'Variação'];

const moeda = (valor) => Number(valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
// Mesma notação do PDF: saldo positivo é devedor (D), negativo é credor (C).
const saldo = (valor) => (valor ? `${moeda(Math.abs(valor))} ${valor > 0 ? 'D' : 'C'}` : moeda(0));
function variacao({ destaque, variacao_percentual: percentual }) {
  if (percentual === null) return destaque ? 'nova' : '-';
  return `${percentual.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
}
const valores = (linha) => [
  saldo(linha.saldo_anterior),
  moeda(linha.debitos),
  moeda(linha.creditos),
  saldo(linha.saldo_atual),
  variacao(linha),
];

export default function BalanceteDetalhePage() {
  const { id } = useParams();
  const router = useRouter();
  const { isAuthenticated, isLoading, user } = useAuth();

  const [balancete, setBalancete] = useState(null);
  const [erro, setErro] = useState('');
  const [baixando, setBaixando] = useState(false);
  const [erroPdf, setErroPdf] = useState('');

  const [modalAberto, setModalAberto] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [erroReabrir, setErroReabrir] = useState('');
  const [reabrindo, setReabrindo] = useState(false);
  const modal = useModalAcessivel(modalAberto, fecharModal);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) router.replace('/');
  }, [isAuthenticated, isLoading, router]);

  const carregar = useCallback(async () => {
    setErro('');
    try {
      setBalancete(await buscarBalancete(id));
    } catch (error) {
      setErro(obterMensagemErro(error, 'Não foi possível carregar o balancete.'));
    }
  }, [id]);

  useEffect(() => {
    if (isAuthenticated) carregar();
  }, [carregar, isAuthenticated]);

  async function baixar() {
    setBaixando(true);
    setErroPdf('');
    try {
      const { blob, nomeArquivo } = await baixarBalancetePDF(id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = nomeArquivo || `balancete_${balancete.ano}_${String(balancete.mes).padStart(2, '0')}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      setErroPdf(obterMensagemErro(error, 'Não foi possível baixar o PDF.'));
    } finally {
      setBaixando(false);
    }
  }

  function abrirModal(event) {
    modal.gatilhoRef.current = event.currentTarget;
    setMotivo('');
    setErroReabrir('');
    setModalAberto(true);
  }

  function fecharModal() {
    if (!reabrindo) setModalAberto(false);
  }

  async function reabrir(event) {
    event.preventDefault();
    if (!motivo.trim()) {
      setErroReabrir('Informe o motivo da reabertura.');
      return;
    }
    setReabrindo(true);
    setErroReabrir('');
    try {
      setBalancete(await reabrirBalancete(id, motivo.trim()));
      setModalAberto(false);
    } catch (error) {
      setErroReabrir(obterMensagemErro(error, 'Não foi possível reabrir o balancete.'));
    } finally {
      setReabrindo(false);
    }
  }

  if (isLoading) return <main className="p-6 text-sm text-zinc-600">Carregando...</main>;
  if (!isAuthenticated) return null;

  const voltar = balancete
    ? `/dashboard/contabil/balancete?clienteId=${balancete.cliente_id}`
    : '/dashboard/contabil/balancete';
  const podeReabrir = balancete && !balancete.reaberto_em && PERFIS_QUE_REABREM.includes(user?.perfil);

  return (
    <>
      <main className="space-y-6 p-6">
        <header className="space-y-2">
          <Link href={voltar} className="text-sm font-medium text-sky-700 hover:underline">
            ← Balancetes
          </Link>
          <h1 className="text-2xl font-semibold text-zinc-900">
            {balancete ? `Balancete de ${rotulo(balancete)}` : 'Balancete'}
          </h1>
          {balancete ? (
            <>
              <p className="text-sm text-zinc-500">
                Gerado em {new Date(balancete.gerado_em).toLocaleDateString('pt-BR')}. Destaque: variação acima de{' '}
                {Number(balancete.percentual_variacao).toLocaleString('pt-BR')}% sobre o mês anterior.
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={baixar} disabled={baixando} className={BOTAO}>
                  {baixando ? 'Baixando...' : 'Baixar PDF'}
                </button>
                {podeReabrir ? (
                  <button type="button" onClick={abrirModal} className={BOTAO_SECUNDARIO}>
                    Reabrir
                  </button>
                ) : null}
              </div>
            </>
          ) : null}
        </header>

        {erroPdf ? (
          <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
            {erroPdf}
          </p>
        ) : null}
        {erro ? <ErroComRetentativa mensagem={erro} onTentarDeNovo={carregar} className="" /> : null}
        {!balancete && !erro ? <p role="status" className="text-sm text-zinc-600">Carregando balancete...</p> : null}

        {balancete?.reaberto_em ? (
          <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 [overflow-wrap:anywhere]">
            Reaberto em {new Date(balancete.reaberto_em).toLocaleDateString('pt-BR')}: {balancete.motivo_reabertura}
          </p>
        ) : null}

        {balancete ? (
          <>
            <dl className="grid gap-3 rounded-xl border border-zinc-200 bg-white p-5 text-sm shadow-sm sm:grid-cols-4">
              {[
                ['Débitos', balancete.totais.debitos],
                ['Créditos', balancete.totais.creditos],
                ['Saldos devedores', balancete.totais.saldo_devedor],
                ['Saldos credores', balancete.totais.saldo_credor],
              ].map(([nome, valor]) => (
                <div key={nome}>
                  <dt className="text-zinc-500">{nome}</dt>
                  <dd className="font-semibold text-zinc-900">{moeda(valor)}</dd>
                </div>
              ))}
            </dl>

            <ul className="space-y-3 lg:hidden">
              {balancete.linhas.map((linha) => (
                <li
                  key={linha.conta_id}
                  className={`rounded-lg border p-4 text-sm ${linha.destaque ? 'border-amber-300 bg-amber-50' : 'border-zinc-200 bg-white'}`}
                >
                  <p className={`[overflow-wrap:anywhere] ${linha.analitica ? 'text-zinc-800' : 'font-semibold text-zinc-900'}`}>
                    <span className="mr-2 text-zinc-500">{linha.codigo}</span>
                    {linha.nome}
                  </p>
                  {linha.destaque ? <p className="mt-1 text-xs font-semibold text-amber-800">Variação acima do limite</p> : null}
                  <dl className="mt-2 space-y-1">
                    {valores(linha).map((valor, indice) => (
                      <div key={COLUNAS[indice]} className="flex justify-between gap-3">
                        <dt className="text-zinc-500">{COLUNAS[indice]}</dt>
                        <dd className="tabular-nums text-zinc-900">{valor}</dd>
                      </div>
                    ))}
                  </dl>
                </li>
              ))}
            </ul>

            <div className="hidden overflow-x-auto rounded-xl border border-zinc-200 bg-white shadow-sm lg:block">
              <table className="min-w-full divide-y divide-zinc-200 text-sm">
                <thead className="bg-zinc-50 text-xs font-semibold uppercase tracking-wide text-zinc-600">
                  <tr>
                    <th className="px-4 py-3 text-left">Conta</th>
                    {COLUNAS.map((coluna) => (
                      <th key={coluna} className="px-4 py-3 text-right">{coluna}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {balancete.linhas.map((linha) => (
                    <tr key={linha.conta_id} className={linha.destaque ? 'bg-amber-50' : ''}>
                      <td className={`px-4 py-2 ${linha.analitica ? 'text-zinc-700' : 'font-semibold text-zinc-900'}`}>
                        <span className="mr-2 text-zinc-500">{linha.codigo}</span>
                        {linha.nome}
                        {linha.destaque ? <span className="sr-only"> (variação acima do limite)</span> : null}
                      </td>
                      {valores(linha).map((valor, indice) => (
                        <td key={COLUNAS[indice]} className="whitespace-nowrap px-4 py-2 text-right tabular-nums text-zinc-700">
                          {valor}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : null}
      </main>

      {modalAberto ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4">
          <section
            ref={modal.dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="titulo-reabrir"
            tabIndex={-1}
            className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-5 shadow-xl outline-none"
          >
            <h2 id="titulo-reabrir" className="text-lg font-semibold text-zinc-900">
              Reabrir {rotulo(balancete)}
            </h2>
            <p className="mt-2 text-sm text-zinc-600">Os lançamentos do período voltam a poder ser alterados.</p>
            <form className="mt-4 space-y-4" onSubmit={reabrir}>
              <label className="block space-y-2">
                <span className="text-sm font-medium text-zinc-700">Motivo</span>
                <textarea
                  value={motivo}
                  onChange={(event) => setMotivo(event.target.value)}
                  maxLength={MOTIVO_MAXIMO}
                  rows={3}
                  required
                  className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 outline-none focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200"
                />
              </label>
              {erroReabrir ? (
                <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                  {erroReabrir}
                </p>
              ) : null}
              <div className="flex justify-end gap-2">
                <button type="button" onClick={fecharModal} disabled={reabrindo} className={BOTAO_SECUNDARIO}>
                  Cancelar
                </button>
                <button type="submit" disabled={reabrindo} className={BOTAO}>
                  {reabrindo ? 'Reabrindo...' : 'Reabrir competência'}
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}
    </>
  );
}
