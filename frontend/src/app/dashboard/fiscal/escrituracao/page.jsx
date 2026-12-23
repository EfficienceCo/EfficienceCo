'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../../../context/AuthContext';
import { listarClientes } from '../../../../services/clientes.service';
import { buscarResumoFiscal, listarLancamentos } from '../../../../services/fiscal.service';

const PERFIL_ADMIN_EFFICIENCE = 'admin_efficience';

const MESES = [
  { value: 1, label: 'Janeiro' },
  { value: 2, label: 'Fevereiro' },
  { value: 3, label: 'Março' },
  { value: 4, label: 'Abril' },
  { value: 5, label: 'Maio' },
  { value: 6, label: 'Junho' },
  { value: 7, label: 'Julho' },
  { value: 8, label: 'Agosto' },
  { value: 9, label: 'Setembro' },
  { value: 10, label: 'Outubro' },
  { value: 11, label: 'Novembro' },
  { value: 12, label: 'Dezembro' },
];

// Sem error.response o axios não recebeu resposta nenhuma do backend (API fora
// do ar, DNS falhou, timeout etc.) — nesse caso error.message vem cru e em
// inglês ("Network Error"), então tratamos à parte com uma mensagem em pt-BR.
function ehErroDeRede(error) {
  if (!error || error.response) {
    return false;
  }

  return Boolean(error.request) || error.code === 'ERR_NETWORK' || error.code === 'ECONNABORTED';
}

function obterMensagemErro(error, fallback = 'Não foi possível processar a solicitação.') {
  if (ehErroDeRede(error)) {
    return 'Não foi possível falar com o servidor. Verifique sua conexão e tente novamente.';
  }

  return (
    error?.response?.data?.erro ||
    error?.response?.data?.message ||
    error?.message ||
    fallback
  );
}

function normalizarLancamentos(payload) {
  if (Array.isArray(payload)) {
    return payload;
  }

  if (Array.isArray(payload?.data)) {
    return payload.data;
  }

  if (Array.isArray(payload?.items)) {
    return payload.items;
  }

  if (Array.isArray(payload?.lancamentos)) {
    return payload.lancamentos;
  }

  return [];
}

function normalizarClientes(payload) {
  if (Array.isArray(payload)) {
    return payload;
  }

  if (Array.isArray(payload?.data)) {
    return payload.data;
  }

  if (Array.isArray(payload?.items)) {
    return payload.items;
  }

  if (Array.isArray(payload?.clientes)) {
    return payload.clientes;
  }

  return [];
}

function obterIdCliente(cliente) {
  return cliente?.id || cliente?.cliente_id || cliente?.clienteId || '';
}

function obterNomeCliente(cliente) {
  return cliente?.nome || cliente?.razao_social || cliente?.email || obterIdCliente(cliente);
}

function obterAnosDisponiveis() {
  const anoAtual = new Date().getFullYear();
  // Guarda/fiscalização: 5 anos a contar de 1º de janeiro do ano seguinte à
  // emissão. Em 2026 o intervalo é 2021–2026 (anoAtual até anoAtual - 5).
  return [anoAtual, anoAtual - 1, anoAtual - 2, anoAtual - 3, anoAtual - 4, anoAtual - 5];
}

function obterMesAnoAtual() {
  const hoje = new Date();
  return { mes: hoje.getMonth() + 1, ano: hoje.getFullYear() };
}

function formatarData(data) {
  if (!data) {
    return '-';
  }

  const dataTexto = String(data).slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dataTexto);

  if (!match) {
    return '-';
  }

  const valor = new Date(
    Number.parseInt(match[1], 10),
    Number.parseInt(match[2], 10) - 1,
    Number.parseInt(match[3], 10),
  );

  return Number.isNaN(valor.getTime())
    ? '-'
    : new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' }).format(valor);
}

function formatarValor(valor) {
  const numero = Number(valor);

  if (!Number.isFinite(numero)) {
    return '-';
  }

  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(numero);
}

function formatarDocumentoFiscal(valor) {
  const digitos = String(valor || '').replace(/\D/g, '');

  if (digitos.length === 14) {
    return digitos.replace(
      /^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,
      '$1.$2.$3/$4-$5',
    );
  }

  if (digitos.length === 11) {
    return digitos.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  }

  return valor || '-';
}

function truncarChaveNfe(chave) {
  const texto = String(chave || '');

  if (texto.length <= 16) {
    return texto || '-';
  }

  return `${texto.slice(0, 8)}…${texto.slice(-6)}`;
}

function formatarTipo(tipo) {
  if (tipo === 'entrada') {
    return 'Entrada';
  }

  if (tipo === 'saida') {
    return 'Saída';
  }

  return '-';
}

function classeBadgeTipo(tipo) {
  if (tipo === 'entrada') {
    return 'bg-emerald-100 text-emerald-700';
  }

  if (tipo === 'saida') {
    return 'bg-rose-100 text-rose-700';
  }

  return 'bg-zinc-100 text-zinc-700';
}

function obterItensLancamento(lancamento) {
  if (Array.isArray(lancamento?.itens)) {
    return lancamento.itens;
  }
  if (Array.isArray(lancamento?.lancamentos_fiscais_itens)) {
    return lancamento.lancamentos_fiscais_itens;
  }
  return [];
}

function plural(quantidade, palavra) {
  return `${quantidade} ${palavra}${quantidade === 1 ? '' : 's'}`;
}

function formatarCodigosItem(itens, campo, separador = ', ') {
  const unicos = [...new Set(itens.map((item) => item?.[campo]).filter(Boolean))];
  return unicos.length ? unicos.join(separador) : '-';
}

function obterInconsistencias(lancamento) {
  return Array.isArray(lancamento?.inconsistencias) ? lancamento.inconsistencias : [];
}

function AlertaInconsistencia({ inconsistencias }) {
  if (!inconsistencias.length) {
    return null;
  }

  const titulo = inconsistencias
    .map((item) => item?.detalhe)
    .filter(Boolean)
    .join(' · ');

  return (
    <span
      title={titulo}
      className="rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-200"
    >
      Revisar
    </span>
  );
}

function obterStatusLancamento(status) {
  if (status === 'cancelada') {
    return {
      label: 'Cancelada',
      classes: 'bg-zinc-200 text-zinc-700 ring-zinc-300',
    };
  }

  return {
    label: 'Ativa',
    classes: 'bg-sky-100 text-sky-700 ring-sky-200',
  };
}

function StatusLancamentoBadge({ status }) {
  const meta = obterStatusLancamento(status);

  return (
    <span
      className={`rounded-full px-2 py-1 text-xs font-semibold ring-1 ${meta.classes}`}
    >
      {meta.label}
    </span>
  );
}

function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-300 border-t-zinc-700"
    />
  );
}

function detalharImpostos(grupo, natureza) {
  const partes = [
    `ICMS (${natureza}) ${formatarValor(grupo?.icms ?? 0)}`,
    `PIS + COFINS (${natureza}) ${formatarValor((grupo?.pis ?? 0) + (grupo?.cofins ?? 0))}`,
    `IPI (${natureza}) ${formatarValor(grupo?.ipi ?? 0)}`,
  ];
  return partes.join(' · ');
}

function CardResumo({ titulo, valor, detalhe, isLoading }) {
  return (
    <article className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{titulo}</p>
      {isLoading ? (
        <div className="mt-3 h-8 w-24 animate-pulse rounded bg-zinc-100" />
      ) : (
        <>
          <p className="mt-2 text-3xl font-semibold leading-none tracking-tight text-zinc-900">
            {valor}
          </p>
          {detalhe ? <p className="mt-2 text-xs text-zinc-500">{detalhe}</p> : null}
        </>
      )}
    </article>
  );
}

function LancamentoCard({ lancamento }) {
  const itens = obterItensLancamento(lancamento);
  const inconsistencias = obterInconsistencias(lancamento);

  return (
    <article className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-zinc-900">
            {formatarData(lancamento?.data_emissao)}
          </p>
          <p
            className="mt-0.5 truncate font-mono text-xs text-zinc-500"
            title={lancamento?.chave_nfe || ''}
          >
            {truncarChaveNfe(lancamento?.chave_nfe)}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
          <span
            className={`rounded-full px-2 py-1 text-xs font-semibold ${classeBadgeTipo(
              lancamento?.tipo,
            )}`}
          >
            {formatarTipo(lancamento?.tipo)}
          </span>
          <StatusLancamentoBadge status={lancamento?.status} />
          <AlertaInconsistencia inconsistencias={inconsistencias} />
        </div>
      </div>

      <dl className="mt-3 space-y-2 border-t border-zinc-100 pt-3 text-sm">
        <div className="flex items-center justify-between gap-3">
          <dt className="text-zinc-500">CNPJ/CPF emitente</dt>
          <dd className="whitespace-nowrap text-zinc-700">{formatarDocumentoFiscal(lancamento?.cnpj_emitente)}</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-zinc-500">CNPJ/CPF destinatário</dt>
          <dd className="whitespace-nowrap text-zinc-700">{formatarDocumentoFiscal(lancamento?.cnpj_destinatario)}</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-zinc-500">CFOP</dt>
          <dd className="font-mono text-zinc-700">{formatarCodigosItem(itens, 'cfop')}</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-zinc-500">NCM</dt>
          <dd className="font-mono text-zinc-700">{formatarCodigosItem(itens, 'ncm')}</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="font-semibold text-zinc-500">Valor total</dt>
          <dd className="font-semibold text-zinc-900">{formatarValor(lancamento?.valor_total)}</dd>
        </div>
      </dl>
    </article>
  );
}

export default function FiscalPage() {
  const router = useRouter();
  const { isAuthenticated, isLoading, user } = useAuth();

  const isAdminEfficience = user?.perfil === PERFIL_ADMIN_EFFICIENCE;

  const [clientes, setClientes] = useState([]);
  const [clienteId, setClienteId] = useState('');
  const [isLoadingClientes, setIsLoadingClientes] = useState(false);
  const [erroClientes, setErroClientes] = useState('');

  const [filtroMes, setFiltroMes] = useState(() => obterMesAnoAtual().mes);
  const [filtroAno, setFiltroAno] = useState(() => obterMesAnoAtual().ano);

  const [lancamentos, setLancamentos] = useState([]);
  const [isLoadingLancamentos, setIsLoadingLancamentos] = useState(true);
  const [erroLista, setErroLista] = useState('');
  const [erroListaEhRede, setErroListaEhRede] = useState(false);

  const [resumo, setResumo] = useState(null);
  const [isLoadingResumo, setIsLoadingResumo] = useState(true);
  const [erroResumo, setErroResumo] = useState('');
  const [erroResumoEhRede, setErroResumoEhRede] = useState(false);
  // Só oculta o banner do resumo quando a lista TAMBÉM falhou por rede (e já
  // vai mostrar o mesmo aviso com "Tentar novamente" logo abaixo) — se só o
  // resumo falhar (ex.: timeout isolado), o banner dele tem que aparecer,
  // senão a seção some sem aviso nenhum e sem forma de tentar de novo.
  const duplicaAvisoDeRedeDaLista = Boolean(erroLista) && erroResumoEhRede && erroListaEhRede;

  const anosDisponiveis = useMemo(obterAnosDisponiveis, []);

  const clientesOrdenados = useMemo(
    () =>
      [...clientes].sort((clienteA, clienteB) =>
        obterNomeCliente(clienteA).localeCompare(obterNomeCliente(clienteB), 'pt-BR', {
          sensitivity: 'base',
        }),
      ),
    [clientes],
  );

  const carregarClientes = useCallback(async () => {
    setIsLoadingClientes(true);
    setErroClientes('');

    try {
      const data = await listarClientes();
      setClientes(normalizarClientes(data));
    } catch (error) {
      setErroClientes(obterMensagemErro(error, 'Não foi possível carregar os clientes.'));
    } finally {
      setIsLoadingClientes(false);
    }
  }, []);

  const requisicaoIdRef = useRef(0);

  const carregarDados = useCallback(async () => {
    const idRequisicao = (requisicaoIdRef.current += 1);

    setIsLoadingLancamentos(true);
    setErroLista('');
    setErroListaEhRede(false);
    setIsLoadingResumo(true);
    setErroResumo('');
    setErroResumoEhRede(false);

    try {
      const parametros = {
        clienteId: isAdminEfficience ? clienteId : undefined,
        mes: filtroMes,
        ano: filtroAno,
      };

      const [resultadoLancamentos, resultadoResumo] = await Promise.allSettled([
        listarLancamentos(parametros),
        buscarResumoFiscal(parametros),
      ]);

      if (idRequisicao !== requisicaoIdRef.current) {
        return;
      }

      if (resultadoLancamentos.status === 'fulfilled') {
        setLancamentos(normalizarLancamentos(resultadoLancamentos.value));
      } else {
        setErroLista(
          obterMensagemErro(
            resultadoLancamentos.reason,
            'Não foi possível carregar os lançamentos fiscais.',
          ),
        );
        setErroListaEhRede(ehErroDeRede(resultadoLancamentos.reason));
        setLancamentos([]);
      }

      if (resultadoResumo.status === 'fulfilled') {
        setResumo(resultadoResumo.value);
      } else {
        setErroResumo(
          obterMensagemErro(resultadoResumo.reason, 'Não foi possível carregar o resumo fiscal.'),
        );
        setErroResumoEhRede(ehErroDeRede(resultadoResumo.reason));
        setResumo(null);
      }
    } catch (error) {
      if (idRequisicao === requisicaoIdRef.current) {
        setErroLista(obterMensagemErro(error, 'Não foi possível carregar os lançamentos fiscais.'));
        setErroListaEhRede(ehErroDeRede(error));
        setErroResumo(obterMensagemErro(error, 'Não foi possível carregar o resumo fiscal.'));
        setErroResumoEhRede(ehErroDeRede(error));
        setLancamentos([]);
        setResumo(null);
      }
    } finally {
      if (idRequisicao === requisicaoIdRef.current) {
        setIsLoadingLancamentos(false);
        setIsLoadingResumo(false);
      }
    }
  }, [clienteId, filtroAno, filtroMes, isAdminEfficience]);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace('/');
    }
  }, [isAuthenticated, isLoading, router]);

  useEffect(() => {
    if (!isLoading && isAuthenticated && isAdminEfficience) {
      carregarClientes();
    }
  }, [carregarClientes, isAdminEfficience, isAuthenticated, isLoading]);

  useEffect(() => {
    if (isLoading || !isAuthenticated) {
      return;
    }

    if (isAdminEfficience && !clienteId) {
      requisicaoIdRef.current += 1;
      setLancamentos([]);
      setIsLoadingLancamentos(false);
      setErroLista('');
      setErroListaEhRede(false);
      setResumo(null);
      setIsLoadingResumo(false);
      setErroResumo('');
      setErroResumoEhRede(false);
      return;
    }

    carregarDados();
  }, [carregarDados, clienteId, isAdminEfficience, isAuthenticated, isLoading]);

  if (isLoading) {
    return <p>Carregando...</p>;
  }

  if (!isAuthenticated) {
    return null;
  }

  const aguardandoSelecaoCliente = isAdminEfficience && !clienteId;

  return (
    <main className="space-y-6 p-6">
      <header className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <Link
            href="/dashboard/fiscal"
            className="text-sm font-medium text-sky-700 hover:underline"
          >
            ← Voltar para Fiscal
          </Link>
          <h1 className="mt-1 text-2xl font-semibold text-zinc-900">Escrituração fiscal (NF-e)</h1>
          <p className="mt-1 text-sm text-zinc-500">
            Lançamentos de NF-e registrados automaticamente pelo agente.
          </p>
        </div>

        <button
          type="button"
          onClick={carregarDados}
          disabled={isLoadingLancamentos || aguardandoSelecaoCliente}
          className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isLoadingLancamentos ? 'Atualizando...' : 'Atualizar lista'}
        </button>
      </header>

      {/* Só oculta este banner quando a falha é de rede E a lista (abaixo)
          também falhou por rede — nesse caso o banner dela já cobre o mesmo
          aviso com "Tentar novamente". Se só o resumo falhar, o banner (com
          o próprio retry) tem que aparecer — senão a seção some sem aviso
          nenhum e sem forma de tentar de novo. */}
      {!aguardandoSelecaoCliente && erroResumo && !duplicaAvisoDeRedeDaLista ? (
        <section className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm font-medium text-rose-800">{erroResumo}</p>
          <button
            type="button"
            onClick={carregarDados}
            disabled={isLoadingResumo}
            className="shrink-0 rounded-md border border-rose-300 bg-white px-3 py-1.5 text-sm font-medium text-rose-800 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isLoadingResumo ? 'Tentando...' : 'Tentar novamente'}
          </button>
        </section>
      ) : null}

      {!aguardandoSelecaoCliente && !erroResumo ? (
        // Entrada é crédito e saída é débito de imposto: nunca somados num card só.
        <section className="grid gap-4 lg:grid-cols-3">
          <CardResumo
            titulo="Total de NF-e processadas"
            valor={resumo?.total_nfe ?? 0}
            detalhe={`${plural(resumo?.entradas?.quantidade ?? 0, 'entrada')} · ${plural(resumo?.saidas?.quantidade ?? 0, 'saída')}`}
            isLoading={isLoadingResumo}
          />
          <CardResumo
            titulo="Valor das entradas"
            valor={formatarValor(resumo?.entradas?.valor_total ?? 0)}
            detalhe={detalharImpostos(resumo?.entradas, 'crédito')}
            isLoading={isLoadingResumo}
          />
          <CardResumo
            titulo="Valor das saídas"
            valor={formatarValor(resumo?.saidas?.valor_total ?? 0)}
            detalhe={detalharImpostos(resumo?.saidas, 'débito')}
            isLoading={isLoadingResumo}
          />
        </section>
      ) : null}

      <section className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Filtros</p>

        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {isAdminEfficience ? (
            <label className="space-y-2">
              <span className="text-sm font-medium text-zinc-700">Cliente</span>
              <select
                value={clienteId}
                onChange={(event) => setClienteId(event.target.value)}
                disabled={isLoadingClientes || Boolean(erroClientes)}
                className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <option value="">
                  {isLoadingClientes ? 'Carregando clientes...' : 'Selecione um cliente'}
                </option>
                {clientesOrdenados.map((cliente) => {
                  const id = obterIdCliente(cliente);
                  return (
                    <option key={id} value={id}>
                      {obterNomeCliente(cliente)}
                    </option>
                  );
                })}
              </select>
            </label>
          ) : null}

          <label className="space-y-2">
            <span className="text-sm font-medium text-zinc-700">Mês</span>
            <select
              value={filtroMes}
              onChange={(event) => setFiltroMes(Number(event.target.value))}
              className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200"
            >
              {MESES.map((mes) => (
                <option key={mes.value} value={mes.value}>
                  {mes.label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-2">
            <span className="text-sm font-medium text-zinc-700">Ano</span>
            <select
              value={filtroAno}
              onChange={(event) => setFiltroAno(Number(event.target.value))}
              className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200"
            >
              {anosDisponiveis.map((ano) => (
                <option key={ano} value={ano}>
                  {ano}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      {erroClientes ? (
        <section className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm font-medium text-rose-800">{erroClientes}</p>
          <button
            type="button"
            onClick={carregarClientes}
            disabled={isLoadingClientes}
            className="shrink-0 rounded-md border border-rose-300 bg-white px-3 py-1.5 text-sm font-medium text-rose-800 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isLoadingClientes ? 'Tentando...' : 'Tentar novamente'}
          </button>
        </section>
      ) : null}

      {aguardandoSelecaoCliente ? (
        <section className="rounded-xl border border-sky-200 bg-sky-50 p-5 shadow-sm">
          <p className="text-sm text-sky-900">Selecione um cliente para ver os lançamentos.</p>
        </section>
      ) : null}

      {!aguardandoSelecaoCliente && erroLista ? (
        <section className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm font-medium text-rose-800">{erroLista}</p>
          <button
            type="button"
            onClick={carregarDados}
            disabled={isLoadingLancamentos}
            className="shrink-0 rounded-md border border-rose-300 bg-white px-3 py-1.5 text-sm font-medium text-rose-800 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isLoadingLancamentos ? 'Tentando...' : 'Tentar novamente'}
          </button>
        </section>
      ) : null}

      {!aguardandoSelecaoCliente && !erroLista && isLoadingLancamentos ? (
        <section className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-3 text-sm text-zinc-600">
            <Spinner />
            <span>Carregando lançamentos...</span>
          </div>
        </section>
      ) : null}

      {!aguardandoSelecaoCliente && !erroLista && !isLoadingLancamentos && lancamentos.length === 0 ? (
        <section className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <p className="text-sm text-zinc-600">Nenhum lançamento encontrado para o período.</p>
        </section>
      ) : null}

      {!aguardandoSelecaoCliente && !erroLista && !isLoadingLancamentos && lancamentos.length > 0 ? (
        <>
          <section className="grid gap-3 xl:hidden">
            {lancamentos.map((lancamento, index) => (
              <LancamentoCard
                key={lancamento?.id || `${lancamento?.chave_nfe}-${index}`}
                lancamento={lancamento}
              />
            ))}
          </section>

          <section className="hidden overflow-x-auto rounded-xl border border-zinc-200 bg-white shadow-sm xl:block">
            <table className="min-w-full divide-y divide-zinc-200 text-sm">
              <thead className="bg-zinc-50 text-left text-xs font-semibold uppercase tracking-wide text-zinc-600">
                <tr>
                  <th className="px-2 py-3">Data emissão</th>
                  <th className="px-2 py-3">Chave da NF-e</th>
                  <th className="px-2 py-3">Tipo</th>
                  <th className="px-2 py-3">Status</th>
                  <th className="px-2 py-3">CNPJ/CPF emitente</th>
                  <th className="px-2 py-3">CNPJ/CPF destinatário</th>
                  <th className="px-2 py-3">CFOP</th>
                  <th className="px-2 py-3">NCM</th>
                  <th className="px-2 py-3">Valor total</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-zinc-100">
                {lancamentos.map((lancamento, index) => (
                  <tr key={lancamento?.id || `${lancamento?.chave_nfe}-${index}`}>
                    <td className="whitespace-nowrap px-2 py-3 text-zinc-700">
                      {formatarData(lancamento?.data_emissao)}
                    </td>
                    <td
                      className="whitespace-nowrap px-2 py-3 font-mono text-xs text-zinc-700"
                      title={lancamento?.chave_nfe || ''}
                    >
                      {truncarChaveNfe(lancamento?.chave_nfe)}
                    </td>
                    <td className="whitespace-nowrap px-2 py-3">
                      <span
                        className={`rounded-full px-2 py-1 text-xs font-semibold ${classeBadgeTipo(
                          lancamento?.tipo,
                        )}`}
                      >
                        {formatarTipo(lancamento?.tipo)}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-2 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusLancamentoBadge status={lancamento?.status} />
                        <AlertaInconsistencia
                          inconsistencias={obterInconsistencias(lancamento)}
                        />
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-2 py-3 text-zinc-700">
                      {formatarDocumentoFiscal(lancamento?.cnpj_emitente)}
                    </td>
                    <td className="whitespace-nowrap px-2 py-3 text-zinc-700">
                      {formatarDocumentoFiscal(lancamento?.cnpj_destinatario)}
                    </td>
                    <td className="whitespace-pre-line px-2 py-3 font-mono text-xs text-zinc-700">
                      {formatarCodigosItem(obterItensLancamento(lancamento), 'cfop', '\n')}
                    </td>
                    <td className="whitespace-pre-line px-2 py-3 font-mono text-xs text-zinc-700">
                      {formatarCodigosItem(obterItensLancamento(lancamento), 'ncm', '\n')}
                    </td>
                    <td className="whitespace-nowrap px-2 py-3 font-medium text-zinc-900">
                      {formatarValor(lancamento?.valor_total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      ) : null}
    </main>
  );
}
