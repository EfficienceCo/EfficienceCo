'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '../../../../context/AuthContext';
import ErroComRetentativa from '../../../../components/ui/ErroComRetentativa';
import useModalAcessivel from '../../../../hooks/useModalAcessivel';
import { listarClientes } from '../../../../services/clientes.service';
import { aplicarPlanoPadrao, criarConta, listarPlanoContas } from '../../../../services/contabil.service';
import { obterMensagemErro } from '../conciliacao/mensagens-conciliacao';

// Mesmas regras do backend (plano-contas.controller.js).
const CODIGO_VALIDO = /^[1-3](\.\d{1,2}){0,5}$/;
const NOME_MAXIMO = 120;
const FORM_INICIAL = { codigo: '', nome: '', analitica: true };

const CAMPO =
  'w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 outline-none focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200';
const BOTAO =
  'rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-60';
const BOTAO_SECUNDARIO =
  'rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100';

// "1.10" vem depois de "1.9": ordem numérica por nível, não a de texto do banco.
const porCodigo = (a, b) => a.codigo.localeCompare(b.codigo, 'pt-BR', { numeric: true });

export default function PlanoContasPage() {
  const router = useRouter();
  const { isAuthenticated, isLoading, user } = useAuth();
  const isAdminEfficience = user?.perfil === 'admin_efficience';

  const [clientes, setClientes] = useState([]);
  const [clienteEscolhido, setClienteEscolhido] = useState('');
  const [erroClientes, setErroClientes] = useState('');
  const clienteId = isAdminEfficience ? clienteEscolhido : user?.cliente_id || '';

  const [contas, setContas] = useState([]);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [erroAcao, setErroAcao] = useState('');
  const [aplicando, setAplicando] = useState(false);

  const [modalAberto, setModalAberto] = useState(false);
  const [form, setForm] = useState(FORM_INICIAL);
  const [erroForm, setErroForm] = useState('');
  const [salvando, setSalvando] = useState(false);
  const modal = useModalAcessivel(modalAberto, fecharModal);
  // Resposta de um cliente que já não está selecionado é descartada.
  const requisicaoRef = useRef(0);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) router.replace('/');
  }, [isAuthenticated, isLoading, router]);

  const carregarClientes = useCallback(async () => {
    setErroClientes('');
    try {
      setClientes(await listarClientes());
    } catch (error) {
      setErroClientes(obterMensagemErro(error, 'Não foi possível carregar os clientes.'));
    }
  }, []);

  useEffect(() => {
    if (isAdminEfficience) carregarClientes();
  }, [carregarClientes, isAdminEfficience]);

  const carregar = useCallback(async () => {
    const requisicao = (requisicaoRef.current += 1);
    setContas([]);
    setErro('');
    setErroAcao('');
    setCarregando(Boolean(clienteId));
    if (!clienteId) return;

    try {
      const dados = await listarPlanoContas(clienteId);
      if (requisicao === requisicaoRef.current) setContas([...dados].sort(porCodigo));
    } catch (error) {
      if (requisicao === requisicaoRef.current) {
        setErro(obterMensagemErro(error, 'Não foi possível carregar o plano de contas.'));
      }
    } finally {
      if (requisicao === requisicaoRef.current) setCarregando(false);
    }
  }, [clienteId]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  async function aplicarPadrao() {
    setAplicando(true);
    setErroAcao('');
    try {
      await aplicarPlanoPadrao(clienteId);
      await carregar();
    } catch (error) {
      setErroAcao(obterMensagemErro(error, 'Não foi possível aplicar o plano padrão.'));
    } finally {
      setAplicando(false);
    }
  }

  function abrirModal(event) {
    modal.gatilhoRef.current = event.currentTarget;
    setForm(FORM_INICIAL);
    setErroForm('');
    setModalAberto(true);
  }

  function fecharModal() {
    if (!salvando) setModalAberto(false);
  }

  async function salvar(event) {
    event.preventDefault();
    const codigo = form.codigo.trim();
    const nome = form.nome.trim();
    if (!CODIGO_VALIDO.test(codigo)) {
      setErroForm('Use um código como 1.1.1.01.01, começando por 1, 2 ou 3.');
      return;
    }
    if (!nome) {
      setErroForm('Informe o nome da conta.');
      return;
    }

    setSalvando(true);
    setErroForm('');
    try {
      await criarConta({ clienteId, codigo, nome, analitica: form.analitica });
      setModalAberto(false);
      await carregar();
    } catch (error) {
      setErroForm(obterMensagemErro(error, 'Não foi possível criar a conta.'));
    } finally {
      setSalvando(false);
    }
  }

  if (isLoading) return <main className="p-6 text-sm text-zinc-600">Carregando...</main>;
  if (!isAuthenticated) return null;

  const pronto = Boolean(clienteId) && !carregando && !erro;

  return (
    <>
      <main className="space-y-6 p-6">
        <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Link href="/dashboard/contabil" className="text-sm font-medium text-sky-700 hover:underline">
              ← Contábil
            </Link>
            <h1 className="mt-1 text-2xl font-semibold text-zinc-900">Plano de contas</h1>
            <p className="mt-1 text-sm text-zinc-500">
              Contas sintéticas agrupam; só as analíticas recebem lançamento.
            </p>
          </div>
          {pronto ? (
            <button type="button" onClick={abrirModal} className={BOTAO}>
              Nova conta
            </button>
          ) : null}
        </header>

        {isAdminEfficience ? (
          <label className="block max-w-sm space-y-2">
            <span className="text-sm font-medium text-zinc-700">Cliente</span>
            <select
              value={clienteEscolhido}
              onChange={(event) => setClienteEscolhido(event.target.value)}
              className={CAMPO}
            >
              <option value="">Selecione um cliente</option>
              {clientes.map((cliente) => (
                <option key={cliente.id} value={cliente.id}>
                  {cliente.nome}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {erroClientes ? (
          <ErroComRetentativa mensagem={erroClientes} onTentarDeNovo={carregarClientes} className="" />
        ) : null}
        {isAdminEfficience && !clienteId ? (
          <p className="text-sm text-zinc-600">Selecione um cliente para ver o plano de contas.</p>
        ) : null}
        {carregando ? <p role="status" className="text-sm text-zinc-600">Carregando contas...</p> : null}
        {erro ? <ErroComRetentativa mensagem={erro} onTentarDeNovo={carregar} className="" /> : null}
        {erroAcao ? (
          <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
            {erroAcao}
          </p>
        ) : null}

        {pronto && contas.length === 0 ? (
          <section className="space-y-3 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
            <p className="text-sm text-zinc-600">
              Este cliente ainda não tem plano de contas. Comece pelo modelo ITG 1000 ou crie as contas uma a uma.
            </p>
            <button type="button" onClick={aplicarPadrao} disabled={aplicando} className={BOTAO}>
              {aplicando ? 'Aplicando...' : 'Aplicar plano padrão'}
            </button>
          </section>
        ) : null}

        {pronto && contas.length > 0 ? (
          <ul className="divide-y divide-zinc-100 rounded-xl border border-zinc-200 bg-white text-sm shadow-sm">
            {contas.map((conta) => (
              <li
                key={conta.id}
                className="flex items-start justify-between gap-3 py-2 pr-4"
                // Recuo pelo nível do código: é a árvore.
                style={{ paddingLeft: `${1 + (conta.codigo.split('.').length - 1) * 0.75}rem` }}
              >
                <p className={`min-w-0 [overflow-wrap:anywhere] ${conta.analitica ? 'text-zinc-700' : 'font-semibold text-zinc-900'}`}>
                  <span className="mr-2 tabular-nums text-zinc-500">{conta.codigo}</span>
                  {conta.nome}
                </p>
                <span className="shrink-0 text-xs text-zinc-500">{conta.analitica ? 'Analítica' : 'Sintética'}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </main>

      {modalAberto ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4">
          <section
            ref={modal.dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="titulo-nova-conta"
            tabIndex={-1}
            className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-5 shadow-xl outline-none"
          >
            <h2 id="titulo-nova-conta" className="text-lg font-semibold text-zinc-900">
              Nova conta
            </h2>
            <form className="mt-4 space-y-4" onSubmit={salvar}>
              <label className="block space-y-2">
                <span className="text-sm font-medium text-zinc-700">Código</span>
                <input
                  value={form.codigo}
                  onChange={(event) => setForm({ ...form, codigo: event.target.value })}
                  placeholder="1.1.1.01.01"
                  inputMode="decimal"
                  className={CAMPO}
                  required
                />
              </label>
              <label className="block space-y-2">
                <span className="text-sm font-medium text-zinc-700">Nome</span>
                <input
                  value={form.nome}
                  onChange={(event) => setForm({ ...form, nome: event.target.value })}
                  maxLength={NOME_MAXIMO}
                  className={CAMPO}
                  required
                />
              </label>
              <label className="flex items-center gap-2 text-sm text-zinc-700">
                <input
                  type="checkbox"
                  checked={form.analitica}
                  onChange={(event) => setForm({ ...form, analitica: event.target.checked })}
                />
                Analítica (recebe lançamento)
              </label>

              {erroForm ? (
                <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                  {erroForm}
                </p>
              ) : null}

              <div className="flex justify-end gap-2">
                <button type="button" onClick={fecharModal} disabled={salvando} className={BOTAO_SECUNDARIO}>
                  Cancelar
                </button>
                <button type="submit" disabled={salvando} className={BOTAO}>
                  {salvando ? 'Salvando...' : 'Criar conta'}
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}
    </>
  );
}
