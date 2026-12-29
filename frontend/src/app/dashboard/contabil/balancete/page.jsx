'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '../../../../context/AuthContext';
import ErroComRetentativa from '../../../../components/ui/ErroComRetentativa';
import SeletorCliente from '../../../../components/dashboard/SeletorCliente';
import { gerarBalancete, listarBalancetes } from '../../../../services/contabil.service';
import { obterMensagemErro } from '../conciliacao/mensagens-conciliacao';
import { MESES, rotulo } from './rotulo';

const CAMPO =
  'w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 outline-none focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200';

// O que se fecha é, em geral, o mês que acabou.
function formInicial() {
  const hoje = new Date();
  const anterior = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1);
  return { mes: anterior.getMonth() + 1, ano: String(anterior.getFullYear()), percentual: '20' };
}

export default function BalancetePage() {
  const router = useRouter();
  const { isAuthenticated, isLoading, user } = useAuth();
  const isAdminEfficience = user?.perfil === 'admin_efficience';

  const [clienteEscolhido, setClienteEscolhido] = useState('');
  const clienteId = isAdminEfficience ? clienteEscolhido : user?.cliente_id || '';

  const [balancetes, setBalancetes] = useState([]);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');

  const [form, setForm] = useState(formInicial);
  const [fechando, setFechando] = useState(false);
  const [erroFechar, setErroFechar] = useState('');
  const [aviso, setAviso] = useState('');
  // Resposta de um cliente que já não está selecionado é descartada.
  const requisicaoRef = useRef(0);
  const clienteRef = useRef(clienteId);
  clienteRef.current = clienteId;

  // Volta do detalhe com o mesmo cliente selecionado (admin_efficience).
  useEffect(() => {
    setClienteEscolhido(new URLSearchParams(window.location.search).get('clienteId') || '');
  }, []);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) router.replace('/');
  }, [isAuthenticated, isLoading, router]);

  const carregar = useCallback(async () => {
    const requisicao = (requisicaoRef.current += 1);
    setBalancetes([]);
    setErro('');
    setCarregando(Boolean(clienteId));
    if (!clienteId) return;

    try {
      const dados = await listarBalancetes(clienteId);
      if (requisicao === requisicaoRef.current) setBalancetes(dados);
    } catch (error) {
      if (requisicao === requisicaoRef.current) {
        setErro(obterMensagemErro(error, 'Não foi possível carregar os balancetes.'));
      }
    } finally {
      if (requisicao === requisicaoRef.current) setCarregando(false);
    }
  }, [clienteId]);

  useEffect(() => {
    setErroFechar('');
    setAviso('');
    carregar();
  }, [carregar]);

  async function fechar(event) {
    event.preventDefault();
    const ano = Number(form.ano);
    const percentual = Number(form.percentual);
    if (!Number.isInteger(ano) || ano < 1000 || ano > 9999) {
      setErroFechar('Informe o ano com 4 dígitos.');
      return;
    }
    if (form.percentual.trim() === '' || !(percentual >= 0 && percentual <= 10000)) {
      setErroFechar('A variação deve ser um número entre 0 e 10000.');
      return;
    }

    const cliente = clienteId;
    setFechando(true);
    setErroFechar('');
    setAviso('');
    try {
      await gerarBalancete({ clienteId: cliente, mes: form.mes, ano, percentualVariacao: percentual });
      if (cliente !== clienteRef.current) return;
      setAviso(`Competência ${rotulo({ mes: form.mes, ano })} fechada.`);
      await carregar();
    } catch (error) {
      if (cliente !== clienteRef.current) return;
      setErroFechar(obterMensagemErro(error, 'Não foi possível fechar a competência.'));
    } finally {
      setFechando(false);
    }
  }

  if (isLoading) return <main className="p-6 text-sm text-zinc-600">Carregando...</main>;
  if (!isAuthenticated) return null;

  return (
    <main className="space-y-6 p-6">
      <header>
        <Link href="/dashboard/contabil" className="text-sm font-medium text-sky-700 hover:underline">
          ← Contábil
        </Link>
        <h1 className="mt-1 text-2xl font-semibold text-zinc-900">Balancete mensal</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Fechar uma competência trava os lançamentos até o fim daquele mês.
        </p>
        <Link
          href="/dashboard/contabil/plano-contas"
          className="mt-2 inline-block text-sm font-medium text-sky-700 hover:underline"
        >
          Plano de contas →
        </Link>
      </header>

      {isAdminEfficience ? <SeletorCliente valor={clienteEscolhido} onChange={setClienteEscolhido} /> : null}
      {isAdminEfficience && !clienteId ? (
        <p className="text-sm text-zinc-600">Selecione um cliente para ver os balancetes.</p>
      ) : null}

      {clienteId ? (
        <>
          <form
            onSubmit={fechar}
            noValidate
            className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm"
          >
            <h2 className="text-lg font-semibold text-zinc-900">Fechar competência</h2>
            <div className="grid gap-4 sm:grid-cols-3">
              <label className="space-y-2">
                <span className="text-sm font-medium text-zinc-700">Mês</span>
                <select
                  value={form.mes}
                  onChange={(event) => setForm({ ...form, mes: Number(event.target.value) })}
                  className={CAMPO}
                >
                  {MESES.map((nome, indice) => (
                    <option key={nome} value={indice + 1}>
                      {nome}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-2">
                <span className="text-sm font-medium text-zinc-700">Ano</span>
                <input
                  type="number"
                  value={form.ano}
                  onChange={(event) => setForm({ ...form, ano: event.target.value })}
                  className={CAMPO}
                />
              </label>
              <label className="space-y-2">
                <span className="text-sm font-medium text-zinc-700">Variação para destacar (%)</span>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={form.percentual}
                  onChange={(event) => setForm({ ...form, percentual: event.target.value })}
                  className={CAMPO}
                />
              </label>
            </div>
            {erroFechar ? (
              <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
                {erroFechar}
              </p>
            ) : null}
            {aviso ? (
              <p role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                {aviso}
              </p>
            ) : null}
            <button
              type="submit"
              disabled={fechando}
              className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {fechando ? 'Fechando...' : 'Fechar competência'}
            </button>
          </form>

          {carregando ? <p role="status" className="text-sm text-zinc-600">Carregando balancetes...</p> : null}
          {erro ? <ErroComRetentativa mensagem={erro} onTentarDeNovo={carregar} className="" /> : null}
          {!carregando && !erro && balancetes.length === 0 ? (
            <p className="text-sm text-zinc-600">Nenhuma competência fechada ainda.</p>
          ) : null}

          {balancetes.length > 0 ? (
            <ul className="divide-y divide-zinc-100 rounded-xl border border-zinc-200 bg-white text-sm shadow-sm">
              {balancetes.map((balancete) => (
                <li key={balancete.id} className="space-y-1 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <Link
                      href={`/dashboard/contabil/balancete/${balancete.id}`}
                      className="font-semibold text-sky-700 hover:underline"
                    >
                      {rotulo(balancete)}
                    </Link>
                    <span
                      className={`rounded-full px-2 py-1 text-xs font-semibold ${
                        balancete.reaberto_em ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'
                      }`}
                    >
                      {balancete.reaberto_em ? 'Reaberto' : 'Fechado'}
                    </span>
                  </div>
                  <p className="text-zinc-500">
                    Gerado em {new Date(balancete.gerado_em).toLocaleDateString('pt-BR')} · variação{' '}
                    {Number(balancete.percentual_variacao).toLocaleString('pt-BR')}%
                  </p>
                  {balancete.reaberto_em ? (
                    <p className="text-zinc-700 [overflow-wrap:anywhere]">
                      Reaberto em {new Date(balancete.reaberto_em).toLocaleDateString('pt-BR')}:{' '}
                      {balancete.motivo_reabertura}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}
    </main>
  );
}
