'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '../../../../context/AuthContext';
import { FecharIcon } from '../../../../components/icons/AutomacaoIcons';
import ErroComRetentativa from '../../../../components/ui/ErroComRetentativa';
import TextoExpansivel from '../../../../components/ui/TextoExpansivel';
import useModalAcessivel from '../../../../hooks/useModalAcessivel';
import { finalDaConta, nomeDoBanco, rotuloBancoConta } from '../../../../utils/bancoConta';
import { obterMensagemErro } from './mensagens-conciliacao';
import { listarClientes } from '../../../../services/clientes.service';
import { listarPlanoContas } from '../../../../services/contabil.service';
import {
  CamposContas,
  erroDasContas,
  LinkCompetenciaFechada,
  ModalClassificar,
  semConta,
} from '../../../../components/dashboard/ContasLancamento';
import {
  buscarExtratoAtual,
  criarLancamentoContabil,
  deletarLancamentoContabil,
  iniciarConciliacao,
  listarConciliacoes,
  listarLancamentosContabeis,
  uploadExtrato,
} from '../../../../services/conciliacao.service';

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

const TIPOS_LANCAMENTO = [
  { value: 'debito', label: 'Débito' },
  { value: 'credito', label: 'Crédito' },
];

const FORM_INICIAL = {
  data_lancamento: '',
  descricao: '',
  tipo: TIPOS_LANCAMENTO[0].value,
  valor: '',
  categoria: '',
  conta_debito_id: '',
  conta_credito_id: '',
};

const STATUS_CONCILIACAO_META = {
  em_andamento: {
    label: 'Em andamento',
    classes: 'bg-sky-100 text-sky-800 ring-sky-200',
  },
  concluida: {
    label: 'Concluída',
    classes: 'bg-emerald-100 text-emerald-800 ring-emerald-200',
  },
};

// Mesmos tetos do backend (texto-conciliacao.util.js): o modal barra antes de
// enviar, em vez de deixar o 400 da API chegar com o nome do campo em snake_case.
const DESCRICAO_MAXIMO = 500;
const CATEGORIA_MAXIMO = 100;
// Teto do valor no backend (lancamentos-contabeis.controller.js, NUMERIC(15,2)).
const VALOR_MAXIMO = 9999999999999.99;

// Lista longa empurrava o extrato e as sessões para milhares de pixels abaixo
// (77 lançamentos em Março/2023 no dev): mostra os mais recentes e "Mostrar todos".
const LANCAMENTOS_VISIVEIS = 20;

// O Chrome aceita até 6 dígitos no ano do <input type="date"> ("20245-06-05"):
// sem esta checagem, o 400 do backend chegava com o nome do campo em snake_case.
function dataLancamentoValida(texto) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!match) {
    return false;
  }

  const [ano, mes, dia] = match.slice(1).map(Number);
  const data = new Date(ano, mes - 1, dia);
  return data.getFullYear() === ano && data.getMonth() === mes - 1 && data.getDate() === dia;
}

function rotuloMesAno(mes, ano) {
  const nome = MESES.find((item) => item.value === mes)?.label;
  return nome ? `${nome}/${ano}` : `${String(mes).padStart(2, '0')}/${ano}`;
}

// Erro de upload com o período do arquivo, quando o backend recusa o OFX por
// ser de outro mês (400 com `periodo_arquivo`): a tela oferece "Ir para
// <mês>/<ano>" em vez de deixar o usuário preso no período errado.
function obterErroUpload(error) {
  const periodo = error?.response?.data?.periodo_arquivo;
  const periodoValido =
    Number.isInteger(periodo?.mes) && periodo.mes >= 1 && periodo.mes <= 12 && Number.isInteger(periodo?.ano);

  return {
    mensagem: obterMensagemErro(error, 'Não foi possível enviar o extrato bancário.'),
    periodoArquivo: periodoValido ? { mes: periodo.mes, ano: periodo.ano } : null,
  };
}

function normalizarExtrato(dados) {
  const conciliacao = dados?.conciliacao?.id
    ? { id: dados.conciliacao.id, status: dados.conciliacao.status, criadoEm: dados.conciliacao.criado_em }
    : null;

  return {
    extratoId: dados?.extrato_id,
    banco: dados?.banco,
    bancoNome: dados?.banco_nome,
    conta: dados?.conta,
    totalTransacoes: dados?.total_transacoes ?? 0,
    enviadoEm: dados?.enviado_em,
    conciliacao,
  };
}

// "1 transação" / "2 transações".
function pluralTransacoes(quantidade) {
  return `${quantidade} ${quantidade === 1 ? 'transação' : 'transações'}`;
}

function dataNoPeriodo(dataIso, mes, ano) {
  const match = /^(\d{4})-(\d{2})-\d{2}/.exec(String(dataIso || ''));
  return Boolean(match) && Number(match[1]) === ano && Number(match[2]) === mes;
}

function normalizarLista(payload) {
  if (Array.isArray(payload)) {
    return payload;
  }

  if (Array.isArray(payload?.data)) {
    return payload.data;
  }

  if (Array.isArray(payload?.items)) {
    return payload.items;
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

// Últimos 5 anos, mais o ano selecionado se ele estiver fora dessa janela (o
// atalho "Ir para <mês>/<ano>" do erro de período pode levar a um ano antigo).
function obterAnosDisponiveis(anoSelecionado) {
  const anoAtual = new Date().getFullYear();
  const anos = [anoAtual, anoAtual - 1, anoAtual - 2, anoAtual - 3, anoAtual - 4];
  if (Number.isInteger(anoSelecionado) && !anos.includes(anoSelecionado)) {
    anos.push(anoSelecionado);
  }
  return anos.sort((a, b) => b - a);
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

function formatarDataHora(data) {
  if (!data) {
    return '-';
  }

  const valor = new Date(data);
  if (Number.isNaN(valor.getTime())) {
    return '-';
  }

  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(valor);
}

function formatarValor(valor) {
  const numero = Number(valor);

  if (!Number.isFinite(numero)) {
    return '-';
  }

  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(numero);
}

function formatarTipoLancamento(tipo) {
  if (tipo === 'credito') {
    return 'Crédito';
  }

  if (tipo === 'debito') {
    return 'Débito';
  }

  return '-';
}

function classeBadgeTipo(tipo) {
  if (tipo === 'credito') {
    return 'bg-emerald-100 text-emerald-700';
  }

  if (tipo === 'debito') {
    return 'bg-rose-100 text-rose-700';
  }

  return 'bg-zinc-100 text-zinc-700';
}

function obterStatusConciliacaoMeta(status) {
  return (
    STATUS_CONCILIACAO_META[status] || {
      label: status || '-',
      classes: 'bg-zinc-100 text-zinc-700 ring-zinc-200',
    }
  );
}

function BadgeTipoLancamento({ tipo }) {
  return (
    <span className={`rounded-full px-2 py-1 text-xs font-semibold ${classeBadgeTipo(tipo)}`}>
      {formatarTipoLancamento(tipo)}
    </span>
  );
}

function BadgeStatusSessao({ status }) {
  const statusMeta = obterStatusConciliacaoMeta(status);

  return (
    <span
      className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ring-1 ${statusMeta.classes}`}
    >
      {statusMeta.label}
    </span>
  );
}

// A lista devolve `extrato { banco, banco_nome, conta }`: com duas contas no
// mesmo mês, sem isso não dava para saber de qual conta era cada sessão.
function rotuloContaSessao(sessao) {
  const extrato = sessao?.extrato;
  if (!extrato) {
    return '';
  }

  return rotuloBancoConta({ banco: extrato.banco, bancoNome: extrato.banco_nome, conta: extrato.conta });
}

function hrefSessao(sessaoId, clienteId) {
  return `/dashboard/conciliacao/${sessaoId}?clienteId=${encodeURIComponent(clienteId)}`;
}

// Abaixo de lg a lista vira cards, como na revisão (#565): a tabela rolava na
// horizontal dentro do card, sem indicação, e escondia Valor e Excluir (FRONT-CONC-2).
function LancamentoCard({ lancamento, onExcluir, onClassificar }) {
  return (
    <article className="rounded-lg border border-zinc-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-zinc-900">{formatarData(lancamento?.data_lancamento)}</p>
          <TextoExpansivel texto={lancamento?.descricao || '-'} className="text-sm text-zinc-700" />
        </div>
        <p className="shrink-0 text-right text-sm font-semibold text-zinc-900">
          {formatarValor(lancamento?.valor)}
        </p>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <BadgeTipoLancamento tipo={lancamento?.tipo} />
          <span
            className={`rounded-full px-2 py-1 text-xs font-semibold ${
              lancamento?.conciliado ? 'bg-emerald-100 text-emerald-700' : 'bg-zinc-100 text-zinc-700'
            }`}
          >
            {lancamento?.conciliado ? 'Conciliado' : 'Não conciliado'}
          </span>
          {semConta(lancamento) ? <SeloSemConta /> : null}
        </div>

        <button
          type="button"
          onClick={(event) => onClassificar(lancamento, event.currentTarget)}
          className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100"
        >
          {semConta(lancamento) ? 'Classificar' : 'Reclassificar'}
        </button>

        {!lancamento?.conciliado ? (
          <button
            type="button"
            onClick={(event) => onExcluir(lancamento, event.currentTarget)}
            className="rounded-md border border-rose-300 bg-rose-50 px-4 py-2 text-sm font-medium text-rose-700 transition hover:bg-rose-100"
          >
            Excluir
          </button>
        ) : null}
      </div>
    </article>
  );
}

function SeloSemConta() {
  return <span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-800">Sem conta</span>;
}

function SessaoCard({ sessao, clienteId }) {
  const conta = rotuloContaSessao(sessao);

  return (
    <article className="rounded-lg border border-zinc-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Iniciada em</p>
          <p className="mt-0.5 text-sm font-medium text-zinc-900">{formatarDataHora(sessao?.criado_em)}</p>
        </div>
        <BadgeStatusSessao status={sessao?.status} />
      </div>

      {conta ? <p className="mt-2 text-sm font-medium text-zinc-800">{conta}</p> : null}

      <p className="mt-1 text-sm text-zinc-700">
        Conciliadas: {sessao?.total_conciliadas ?? 0} de {sessao?.total_transacoes ?? 0}
      </p>

      <div className="mt-3 border-t border-zinc-100 pt-3">
        <Link
          href={hrefSessao(sessao?.id, clienteId)}
          className="block rounded-md border border-sky-200 bg-sky-50 px-4 py-2 text-center text-sm font-medium text-sky-700 transition hover:bg-sky-100"
        >
          Ver detalhes
        </Link>
      </div>
    </article>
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

function UploadIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-4 w-4"
    >
      <path d="M12 16V4" />
      <path d="m7 9 5-5 5 5" />
      <path d="M5 16v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2" />
    </svg>
  );
}

export default function ConciliacaoPage() {
  const router = useRouter();
  const fileInputRef = useRef(null);
  const lancamentosTituloRef = useRef(null);
  const { isAuthenticated, isLoading, user } = useAuth();

  const isAdminEfficience = user?.perfil === PERFIL_ADMIN_EFFICIENCE;

  const [clientes, setClientes] = useState([]);
  const [clienteId, setClienteId] = useState('');
  const [isLoadingClientes, setIsLoadingClientes] = useState(false);
  const [erroClientes, setErroClientes] = useState('');

  const [filtroMes, setFiltroMes] = useState(() => obterMesAnoAtual().mes);
  const [filtroAno, setFiltroAno] = useState(() => obterMesAnoAtual().ano);

  const clienteIdEfetivo = isAdminEfficience ? clienteId : user?.cliente_id || '';

  const [lancamentos, setLancamentos] = useState([]);
  const [isLoadingLancamentos, setIsLoadingLancamentos] = useState(true);
  const [erroLancamentos, setErroLancamentos] = useState('');
  const [mostrarTodosLancamentos, setMostrarTodosLancamentos] = useState(false);

  const [conciliacoes, setConciliacoes] = useState([]);
  const [isLoadingConciliacoes, setIsLoadingConciliacoes] = useState(true);
  const [erroConciliacoes, setErroConciliacoes] = useState('');

  const [extrato, setExtrato] = useState(null);
  const [isUploadingExtrato, setIsUploadingExtrato] = useState(false);
  const [isLoadingExtrato, setIsLoadingExtrato] = useState(false);
  // { mensagem, periodoArquivo } ou null (ver obterErroUpload).
  const [erroUpload, setErroUpload] = useState(null);
  // Aviso informativo da área do extrato (importação parcial, troca de período).
  const [avisoExtrato, setAvisoExtrato] = useState('');
  const [avisoLancamento, setAvisoLancamento] = useState('');

  const [isModalLancamentoAberto, setIsModalLancamentoAberto] = useState(false);
  const [formData, setFormData] = useState(FORM_INICIAL);
  const [erroFormulario, setErroFormulario] = useState('');
  const [isSavingLancamento, setIsSavingLancamento] = useState(false);

  const [lancamentoParaDeletar, setLancamentoParaDeletar] = useState(null);
  const [isDeleteModalAberto, setIsDeleteModalAberto] = useState(false);
  const [erroDelete, setErroDelete] = useState('');
  const [isDeletingLancamento, setIsDeletingLancamento] = useState(false);

  const [contas, setContas] = useState([]);
  const [erroContas, setErroContas] = useState('');
  // { lancamento, gatilho } enquanto o modal "Classificar" está aberto.
  const [classificando, setClassificando] = useState(null);

  useEffect(() => {
    let atual = true;
    setContas([]);
    setErroContas('');
    if (clienteIdEfetivo) {
      listarPlanoContas(clienteIdEfetivo)
        .then((dados) => {
          if (atual) {
            setContas(
              normalizarLista(dados)
                .filter((conta) => conta.analitica)
                .sort((a, b) => a.codigo.localeCompare(b.codigo, 'pt-BR', { numeric: true })),
            );
          }
        })
        .catch((error) => {
          if (atual) setErroContas(obterMensagemErro(error, 'Não foi possível carregar o plano de contas.'));
        });
    }
    return () => {
      atual = false;
    };
  }, [clienteIdEfetivo]);

  function abrirClassificar(lancamento, gatilho) {
    setClassificando({ lancamento, gatilho });
  }

  function lancamentoClassificado(salvo) {
    // Mesma razão do criar: uma carga em voo não pode sobrescrever a classificação.
    const haviaCargaEmVoo = carregandoDadosRef.current;
    requisicaoIdRef.current += 1;
    setLancamentos((atual) => atual.map((item) => (item.id === salvo.id ? salvo : item)));
    setClassificando(null);
    if (haviaCargaEmVoo) {
      carregarDados();
    }
  }

  const modalLancamento = useModalAcessivel(isModalLancamentoAberto, fecharModalLancamento);
  const modalDelete = useModalAcessivel(isDeleteModalAberto, fecharModalDelete, {
    focusFallbackRef: lancamentosTituloRef,
  });

  const [isIniciandoConciliacao, setIsIniciandoConciliacao] = useState(false);
  const [erroIniciar, setErroIniciar] = useState('');

  const anosDisponiveis = useMemo(() => obterAnosDisponiveis(filtroAno), [filtroAno]);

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
  // true enquanto um carregarDados() ainda não terminou. Criar/excluir invalida
  // a carga em voo (requisicaoIdRef) e, nesse caso, precisa recarregar: senão
  // a carga invalidada nunca desliga o "Carregando lançamentos..." e a tela
  // fica presa (achado ao testar a FRONT-CONC-1).
  const carregandoDadosRef = useRef(false);

  const carregarDados = useCallback(async () => {
    const idRequisicao = (requisicaoIdRef.current += 1);
    carregandoDadosRef.current = true;

    setIsLoadingLancamentos(true);
    setErroLancamentos('');
    setIsLoadingConciliacoes(true);
    setErroConciliacoes('');

    try {
      const parametros = { clienteId: clienteIdEfetivo, mes: filtroMes, ano: filtroAno };

      const [resultadoLancamentos, resultadoConciliacoes] = await Promise.allSettled([
        listarLancamentosContabeis(parametros),
        listarConciliacoes(parametros),
      ]);

      if (idRequisicao !== requisicaoIdRef.current) {
        return;
      }

      if (resultadoLancamentos.status === 'fulfilled') {
        setLancamentos(normalizarLista(resultadoLancamentos.value));
      } else {
        setErroLancamentos(
          obterMensagemErro(resultadoLancamentos.reason, 'Não foi possível carregar os lançamentos.'),
        );
        setLancamentos([]);
      }

      if (resultadoConciliacoes.status === 'fulfilled') {
        setConciliacoes(normalizarLista(resultadoConciliacoes.value));
      } else {
        setErroConciliacoes(
          obterMensagemErro(resultadoConciliacoes.reason, 'Não foi possível carregar as conciliações.'),
        );
        setConciliacoes([]);
      }
    } catch (error) {
      if (idRequisicao === requisicaoIdRef.current) {
        setErroLancamentos(obterMensagemErro(error, 'Não foi possível carregar os lançamentos.'));
        setErroConciliacoes(obterMensagemErro(error, 'Não foi possível carregar as conciliações.'));
        setLancamentos([]);
        setConciliacoes([]);
      }
    } finally {
      if (idRequisicao === requisicaoIdRef.current) {
        carregandoDadosRef.current = false;
        setIsLoadingLancamentos(false);
        setIsLoadingConciliacoes(false);
      }
    }
  }, [clienteIdEfetivo, filtroAno, filtroMes]);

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

  const requisicaoExtratoIdRef = useRef(0);

  // Restaura o extrato já enviado (se houver) para o cliente/período atual —
  // sem isso, "N transações importadas" e o botão "Nova conciliação" só
  // existiam em memória e somiam a cada F5, troca de mês/ano ou volta da
  // revisão, obrigando reenvio do OFX (e criando extrato duplicado).
  const carregarExtrato = useCallback(() => {
    const idRequisicao = (requisicaoExtratoIdRef.current += 1);

    setExtrato(null);
    setErroUpload(null);

    if (!clienteIdEfetivo) {
      setIsLoadingExtrato(false);
      return;
    }

    setIsLoadingExtrato(true);

    buscarExtratoAtual({ clienteId: clienteIdEfetivo, mes: filtroMes, ano: filtroAno })
      .then((resultado) => {
        if (idRequisicao !== requisicaoExtratoIdRef.current) {
          return;
        }

        const extratoAtual = resultado?.extrato;
        if (extratoAtual) {
          setExtrato(normalizarExtrato(extratoAtual));
        }
      })
      .catch((error) => {
        if (idRequisicao !== requisicaoExtratoIdRef.current) {
          return;
        }

        // `aoCarregar`: o erro é da consulta, não de um arquivo enviado; a tela
        // oferece "Tentar de novo" em vez de pedir outro arquivo.
        setErroUpload({
          mensagem: obterMensagemErro(error, 'Não foi possível recuperar o extrato enviado para este período.'),
          periodoArquivo: null,
          aoCarregar: true,
        });
      })
      .finally(() => {
        if (idRequisicao === requisicaoExtratoIdRef.current) {
          setIsLoadingExtrato(false);
        }
      });
  }, [clienteIdEfetivo, filtroMes, filtroAno]);

  useEffect(() => {
    carregarExtrato();
  }, [carregarExtrato]);

  // Trocar cliente ou período volta a lista aos lançamentos mais recentes.
  useEffect(() => {
    setMostrarTodosLancamentos(false);
  }, [clienteIdEfetivo, filtroMes, filtroAno]);

  useEffect(() => {
    if (isLoading || !isAuthenticated) {
      return;
    }

    if (isAdminEfficience && !clienteId) {
      requisicaoIdRef.current += 1;
      carregandoDadosRef.current = false;
      setLancamentos([]);
      setIsLoadingLancamentos(false);
      setErroLancamentos('');
      setConciliacoes([]);
      setIsLoadingConciliacoes(false);
      setErroConciliacoes('');
      return;
    }

    carregarDados();
  }, [carregarDados, clienteId, isAdminEfficience, isAuthenticated, isLoading]);

  function abrirModalLancamento(event) {
    modalLancamento.gatilhoRef.current = event.currentTarget;
    setAvisoLancamento('');
    setFormData(FORM_INICIAL);
    setErroFormulario('');
    setIsModalLancamentoAberto(true);
  }

  function fecharModalLancamento() {
    if (isSavingLancamento) {
      return;
    }

    setIsModalLancamentoAberto(false);
    setErroFormulario('');
  }

  function handleFormChange(event) {
    const { name, value } = event.target;

    setFormData((atual) => ({ ...atual, [name]: value }));
  }

  async function handleSubmitLancamento(event) {
    event.preventDefault();

    const descricao = formData.descricao.trim();
    const categoria = formData.categoria.trim();
    const valorNumero = Number(formData.valor);

    if (!formData.data_lancamento || !descricao) {
      setErroFormulario('Preencha data e descrição.');
      return;
    }

    if (!dataLancamentoValida(formData.data_lancamento)) {
      setErroFormulario('Informe uma data válida, com o ano em 4 dígitos.');
      return;
    }

    if (descricao.length > DESCRICAO_MAXIMO) {
      setErroFormulario(`A descrição pode ter no máximo ${DESCRICAO_MAXIMO} caracteres.`);
      return;
    }

    if (categoria.length > CATEGORIA_MAXIMO) {
      setErroFormulario(`A categoria pode ter no máximo ${CATEGORIA_MAXIMO} caracteres.`);
      return;
    }

    if (!TIPOS_LANCAMENTO.some((item) => item.value === formData.tipo)) {
      setErroFormulario('Selecione um tipo válido.');
      return;
    }

    if (!Number.isFinite(valorNumero) || valorNumero <= 0) {
      setErroFormulario('Informe um valor válido maior que zero.');
      return;
    }

    // Arredondado a centavos, como o backend compara.
    if (Math.round(valorNumero * 100) / 100 > VALOR_MAXIMO) {
      setErroFormulario(`O valor pode ser no máximo ${formatarValor(VALOR_MAXIMO)}.`);
      return;
    }

    const erroContasForm = erroDasContas(formData);
    if (erroContasForm) {
      setErroFormulario(erroContasForm);
      return;
    }

    if (!clienteIdEfetivo) {
      setErroFormulario('Selecione um cliente antes de adicionar o lançamento.');
      return;
    }

    setIsSavingLancamento(true);
    setErroFormulario('');

    try {
      const criado = await criarLancamentoContabil({
        cliente_id: clienteIdEfetivo,
        data_lancamento: formData.data_lancamento,
        descricao,
        tipo: formData.tipo,
        valor: valorNumero,
        ...(categoria ? { categoria } : {}),
        ...(formData.conta_debito_id
          ? { conta_debito_id: formData.conta_debito_id, conta_credito_id: formData.conta_credito_id }
          : {}),
      });

      // Invalida qualquer carregarDados() ainda em voo disparado antes desta
      // criação: sem isso, uma resposta antiga que só resolve depois (ex.:
      // troca de mês/ano ainda carregando) sobrescreve a lista e apaga o
      // lançamento recém-criado da tela, mesmo com ele já salvo no backend.
      // Se havia carga em voo, recarrega o período (já com o lançamento novo).
      const haviaCargaEmVoo = carregandoDadosRef.current;
      requisicaoIdRef.current += 1;
      // Lançamento de outro mês não entra na lista do período filtrado: entraria
      // na tela e liberaria "Nova conciliação" sem nada para conciliar no mês.
      const dataCriada = criado?.data_lancamento ?? formData.data_lancamento;
      if (dataNoPeriodo(dataCriada, filtroMes, filtroAno)) {
        setLancamentos((atual) => [criado, ...atual]);
      } else {
        const [anoCriado, mesCriado] = String(dataCriada).split('-').map(Number);
        setAvisoLancamento(
          `Lançamento salvo em ${formatarData(dataCriada)}. Ele aparece ao filtrar ${rotuloMesAno(mesCriado, anoCriado)}.`,
        );
      }
      setIsModalLancamentoAberto(false);
      setFormData(FORM_INICIAL);
      if (haviaCargaEmVoo) {
        carregarDados();
      }
    } catch (error) {
      setErroFormulario(obterMensagemErro(error, 'Não foi possível salvar o lançamento.'));
    } finally {
      setIsSavingLancamento(false);
    }
  }

  function abrirModalDelete(lancamento, gatilho) {
    modalDelete.gatilhoRef.current = gatilho;
    setLancamentoParaDeletar(lancamento);
    setErroDelete('');
    setIsDeleteModalAberto(true);
  }

  function fecharModalDelete() {
    if (isDeletingLancamento) {
      return;
    }

    setIsDeleteModalAberto(false);
    setLancamentoParaDeletar(null);
    setErroDelete('');
  }

  async function confirmarDeleteLancamento() {
    if (!lancamentoParaDeletar?.id) {
      return;
    }

    setIsDeletingLancamento(true);
    setErroDelete('');

    try {
      await deletarLancamentoContabil(lancamentoParaDeletar.id);

      // Mesma razão do criar: invalida um carregarDados() ainda em voo pra
      // ele não trazer de volta o lançamento que acabou de ser excluído.
      const haviaCargaEmVoo = carregandoDadosRef.current;
      requisicaoIdRef.current += 1;
      setLancamentos((atual) => atual.filter((item) => item.id !== lancamentoParaDeletar.id));
      setIsDeleteModalAberto(false);
      setLancamentoParaDeletar(null);
      if (haviaCargaEmVoo) {
        carregarDados();
      }
    } catch (error) {
      setErroDelete(obterMensagemErro(error, 'Não foi possível excluir o lançamento.'));
    } finally {
      setIsDeletingLancamento(false);
    }
  }

  function handleUploadClick() {
    fileInputRef.current?.click();
  }

  async function handleArquivoSelecionado(event) {
    const arquivo = event.target.files?.[0];
    event.target.value = '';

    if (!arquivo) {
      return;
    }

    setIsUploadingExtrato(true);
    setErroUpload(null);
    setAvisoExtrato('');

    try {
      const resultado = await uploadExtrato(clienteIdEfetivo, arquivo, filtroMes, filtroAno);

      setExtrato(normalizarExtrato({ ...resultado, enviado_em: new Date().toISOString(), conciliacao: null }));

      // O backend importa só as linhas novas: as que já estavam em outro extrato
      // da mesma conta (extratos que se sobrepõem) e as de valor 0 ficam de fora.
      const jaImportadas = resultado?.ignoradas?.ja_importadas ?? 0;
      const valorZero = resultado?.ignoradas?.valor_zero ?? 0;
      const ignoradas = [
        jaImportadas > 0 ? `${pluralTransacoes(jaImportadas)} já importada${jaImportadas === 1 ? '' : 's'} em outro extrato desta conta` : '',
        valorZero > 0 ? `${pluralTransacoes(valorZero)} de valor R$ 0,00` : '',
      ].filter(Boolean);
      if (ignoradas.length > 0) {
        setAvisoExtrato(`Ficaram de fora: ${ignoradas.join(' e ')}.`);
      }
    } catch (error) {
      // O extrato que já estava na tela fica: ele continua gravado (o backend
      // não mexe nele quando recusa o arquivo novo), e apagá-lo fazia a tela
      // dizer "Nenhum extrato enviado" ao lado do 409 "já foi importado"
      // (FRONT-CONC-1). Para não parecer que o arquivo novo entrou (motivo do
      // #602), o erro nomeia o arquivo recusado.
      setErroUpload({ ...obterErroUpload(error), arquivoNome: arquivo.name });
    } finally {
      setIsUploadingExtrato(false);
    }
  }

  // Avisos e o erro de "Nova conciliação" são do período na tela: trocar de
  // cliente ou período os apaga (o erro de iniciar ficava no mês seguinte).
  function limparAvisos() {
    setAvisoExtrato('');
    setAvisoLancamento('');
    setErroIniciar('');
  }

  // Atalho do erro de período: só troca o filtro (o que recarrega lançamentos,
  // sessões e extrato do mês do arquivo). O reenvio fica com o usuário: o input
  // já foi limpo e reenviar sem ele pedir seria uma ação que ele não fez.
  function irParaPeriodoDoArquivo(periodo) {
    limparAvisos();
    setFiltroMes(periodo.mes);
    setFiltroAno(periodo.ano);
    setAvisoExtrato(
      `Período alterado para ${rotuloMesAno(periodo.mes, periodo.ano)}. Envie o arquivo OFX de novo para importá-lo neste período.`,
    );
  }

  async function handleNovaConciliacao() {
    if (!extrato?.extratoId) {
      return;
    }

    setIsIniciandoConciliacao(true);
    setErroIniciar('');

    try {
      const resultado = await iniciarConciliacao({
        clienteId: clienteIdEfetivo,
        extratoId: extrato.extratoId,
        mes: filtroMes,
        ano: filtroAno,
      });

      router.push(
        `/dashboard/conciliacao/${resultado.conciliacao_id}?clienteId=${encodeURIComponent(clienteIdEfetivo)}`,
      );
    } catch (error) {
      setErroIniciar(obterMensagemErro(error, 'Não foi possível iniciar a conciliação.'));
      setIsIniciandoConciliacao(false);
      // 409: outra aba ou pessoa já criou a sessão deste extrato, ou casou um
      // lançamento do período ao mesmo tempo. Recarrega o período para a tela
      // mostrar a sessão e o "Ver conciliação", em vez de manter um botão que
      // só repete o erro ao lado de "Nenhuma sessão".
      if (error?.response?.status === 409) {
        carregarExtrato();
        carregarDados();
      }
    }
  }

  if (isLoading) {
    return (
      <main className="flex items-center gap-3 p-6 text-sm text-zinc-600">
        <Spinner />
        <span>Carregando...</span>
      </main>
    );
  }

  if (!isAuthenticated) {
    return null;
  }

  const aguardandoSelecaoCliente = isAdminEfficience && !clienteId;
  const extratoConciliado = Boolean(extrato?.conciliacao);
  const extratoLivre = Boolean(extrato?.extratoId) && !extratoConciliado;
  const podeIniciarConciliacao = extratoLivre && lancamentos.length > 0;
  const periodoSelecionado = rotuloMesAno(filtroMes, filtroAno);
  const lancamentosOcultos = Math.max(lancamentos.length - LANCAMENTOS_VISIVEIS, 0);
  const lancamentosVisiveis =
    mostrarTodosLancamentos || lancamentosOcultos === 0
      ? lancamentos
      : lancamentos.slice(0, LANCAMENTOS_VISIVEIS);

  // Por que "Nova conciliação" não aparece com extrato na tela: extrato já
  // conciliado, ou mês sem lançamentos (a conciliação compara os dois). A tela
  // diz o motivo e o que fazer, em vez de sumir com o botão. Sem extrato, o
  // card do extrato já explica. Nada aparece enquanto o período carrega ou se falhou.
  const dadosDoPeriodoProntos =
    !isLoadingExtrato && !isUploadingExtrato && !isLoadingLancamentos && !erroLancamentos;
  let motivoSemConciliacao = null;
  if (dadosDoPeriodoProntos && !podeIniciarConciliacao) {
    if (extratoConciliado) {
      motivoSemConciliacao = {
        tipo: 'conciliado',
        texto:
          extrato.conciliacao.status === 'concluida'
            ? `O extrato de ${periodoSelecionado} já foi conciliado. Para conciliar outra conta, envie o extrato OFX dela.`
            : `O extrato de ${periodoSelecionado} já tem uma conciliação em andamento. Continue por "Ver conciliação".`,
      };
    } else if (extratoLivre && lancamentos.length === 0) {
      motivoSemConciliacao = {
        tipo: 'sem-lancamentos',
        texto: `Para iniciar a conciliação, cadastre os lançamentos de ${periodoSelecionado}: ela compara as transações do extrato com os lançamentos do escritório, e este período ainda não tem nenhum.`,
      };
    }
  }

  return (
    <>
      <main className="space-y-6 p-6">
        <header>
          <h1 className="text-2xl font-semibold text-zinc-900">Conciliação Bancária</h1>
          <p className="mt-1 text-sm text-zinc-500">
            Gerencie os lançamentos internos, envie o extrato bancário e inicie uma nova sessão de
            conciliação.
          </p>
        </header>

        <section className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Filtros</p>

          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            {isAdminEfficience ? (
              <label className="space-y-2">
                <span className="text-sm font-medium text-zinc-700">Cliente</span>
                <select
                  value={clienteId}
                  onChange={(event) => {
                    limparAvisos();
                    setClienteId(event.target.value);
                  }}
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
                onChange={(event) => {
                  limparAvisos();
                  setFiltroMes(Number(event.target.value));
                }}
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
                onChange={(event) => {
                  limparAvisos();
                  setFiltroAno(Number(event.target.value));
                }}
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
          <ErroComRetentativa mensagem={erroClientes} onTentarDeNovo={carregarClientes} className="" />
        ) : null}

        {aguardandoSelecaoCliente ? (
          <section className="rounded-xl border border-sky-200 bg-sky-50 p-5 shadow-sm">
            <p className="text-sm text-sky-900">Selecione um cliente para ver os dados de conciliação.</p>
          </section>
        ) : null}

        {!aguardandoSelecaoCliente ? (
          <>
            <section className="rounded-xl border border-zinc-200 bg-white shadow-sm">
              <header className="flex flex-col gap-3 border-b border-zinc-100 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2
                    ref={lancamentosTituloRef}
                    tabIndex={-1}
                    className="rounded-sm text-lg font-semibold text-zinc-900 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  >
                    Lançamentos Internos
                  </h2>
                  <p className="mt-1 text-sm text-zinc-500">
                    Registros contábeis do período selecionado.
                    {lancamentos.some(semConta) ? ` ${lancamentos.filter(semConta).length} sem conta.` : ''}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={abrirModalLancamento}
                  className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700"
                >
                  + Adicionar lançamento
                </button>
              </header>

              {avisoLancamento ? (
                <p
                  role="status"
                  className="m-5 rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900"
                >
                  {avisoLancamento}
                </p>
              ) : null}

              {erroLancamentos ? (
                <ErroComRetentativa mensagem={erroLancamentos} onTentarDeNovo={carregarDados} />
              ) : null}

              {!erroLancamentos && isLoadingLancamentos ? (
                <div className="flex items-center gap-3 p-5 text-sm text-zinc-600">
                  <Spinner />
                  <span>Carregando lançamentos...</span>
                </div>
              ) : null}

              {!erroLancamentos && !isLoadingLancamentos && lancamentos.length === 0 ? (
                <p className="p-5 text-sm text-zinc-600">Nenhum lançamento cadastrado para o período.</p>
              ) : null}

              {!erroLancamentos && !isLoadingLancamentos && lancamentos.length > 0 ? (
                <>
                  <ul id="lista-lancamentos-cards" className="grid gap-3 p-4 lg:hidden">
                    {lancamentosVisiveis.map((lancamento, index) => (
                      <li key={lancamento?.id || `${lancamento?.descricao}-${index}`}>
                        <LancamentoCard
                          lancamento={lancamento}
                          onExcluir={abrirModalDelete}
                          onClassificar={abrirClassificar}
                        />
                      </li>
                    ))}
                  </ul>

                  <div className="hidden overflow-x-auto lg:block">
                    <table className="min-w-full divide-y divide-zinc-200 text-sm">
                      <thead className="bg-zinc-50 text-left text-xs font-semibold uppercase tracking-wide text-zinc-600">
                        <tr>
                          <th className="px-4 py-3">Data</th>
                          <th className="px-4 py-3">Descrição</th>
                          <th className="px-4 py-3">Tipo</th>
                          <th className="px-4 py-3">Valor</th>
                          <th className="px-4 py-3">Conciliado?</th>
                          <th className="px-4 py-3">Ações</th>
                        </tr>
                      </thead>

                      <tbody id="lista-lancamentos-tabela" className="divide-y divide-zinc-100">
                        {lancamentosVisiveis.map((lancamento, index) => (
                          <tr key={lancamento?.id || `${lancamento?.descricao}-${index}`}>
                            <td className="whitespace-nowrap px-4 py-3 text-zinc-700">
                              {formatarData(lancamento?.data_lancamento)}
                            </td>
                            <td className="px-4 py-3 text-zinc-700">
                              <TextoExpansivel texto={lancamento?.descricao || '-'} />
                              {semConta(lancamento) ? <SeloSemConta /> : null}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3">
                              <BadgeTipoLancamento tipo={lancamento?.tipo} />
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 font-medium text-zinc-900">
                              {formatarValor(lancamento?.valor)}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3">
                              <span
                                className={`rounded-full px-2 py-1 text-xs font-semibold ${
                                  lancamento?.conciliado
                                    ? 'bg-emerald-100 text-emerald-700'
                                    : 'bg-zinc-100 text-zinc-700'
                                }`}
                              >
                                {lancamento?.conciliado ? 'Sim' : 'Não'}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-4 py-3">
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  onClick={(event) => abrirClassificar(lancamento, event.currentTarget)}
                                  className="rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100"
                                >
                                  {semConta(lancamento) ? 'Classificar' : 'Reclassificar'}
                                </button>
                                {!lancamento?.conciliado ? (
                                  <button
                                    type="button"
                                    onClick={(event) => abrirModalDelete(lancamento, event.currentTarget)}
                                    className="rounded-md border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 transition hover:bg-rose-100"
                                  >
                                    Excluir
                                  </button>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {lancamentosOcultos > 0 ? (
                    <div className="flex flex-col gap-2 border-t border-zinc-100 p-4 text-sm text-zinc-600 sm:flex-row sm:items-center sm:justify-between">
                      <p>
                        {mostrarTodosLancamentos
                          ? `Mostrando os ${lancamentos.length} lançamentos do período.`
                          : `Mostrando os ${LANCAMENTOS_VISIVEIS} lançamentos mais recentes de ${lancamentos.length}.`}
                      </p>
                      <button
                        type="button"
                        aria-expanded={mostrarTodosLancamentos}
                        aria-controls="lista-lancamentos-cards lista-lancamentos-tabela"
                        onClick={() => setMostrarTodosLancamentos((valor) => !valor)}
                        className="self-start rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 sm:self-auto"
                      >
                        {mostrarTodosLancamentos
                          ? `Mostrar só os ${LANCAMENTOS_VISIVEIS} mais recentes`
                          : `Mostrar todos os ${lancamentos.length} lançamentos`}
                      </button>
                    </div>
                  ) : null}
                </>
              ) : null}
            </section>

            <section className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
              <h2 className="text-lg font-semibold text-zinc-900">Extrato Bancário</h2>

              <input
                ref={fileInputRef}
                type="file"
                accept=".ofx"
                className="hidden"
                onChange={handleArquivoSelecionado}
              />

              {erroUpload ? (
                <div
                  role="alert"
                  className="mt-3 space-y-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
                >
                  {/* O nome do arquivo vem do computador do usuário: sem espaços, ele
                      alargava a página inteira no celular (FRONT-CONC-2). */}
                  <p className="[overflow-wrap:anywhere]">
                    {erroUpload.arquivoNome ? (
                      <strong className="font-semibold">
                        O arquivo {erroUpload.arquivoNome} não foi importado.{' '}
                      </strong>
                    ) : null}
                    {erroUpload.mensagem}
                  </p>
                  {erroUpload.periodoArquivo ? (
                    <button
                      type="button"
                      onClick={() => irParaPeriodoDoArquivo(erroUpload.periodoArquivo)}
                      className="rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-800 transition hover:bg-rose-100"
                    >
                      Ir para {rotuloMesAno(erroUpload.periodoArquivo.mes, erroUpload.periodoArquivo.ano)}
                    </button>
                  ) : null}
                  {erroUpload.aoCarregar ? (
                    <button
                      type="button"
                      onClick={carregarExtrato}
                      className="rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-800 transition hover:bg-rose-100"
                    >
                      Tentar de novo
                    </button>
                  ) : null}
                </div>
              ) : null}

              {avisoExtrato ? (
                <p
                  role="status"
                  className="mt-3 rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900"
                >
                  {avisoExtrato}
                </p>
              ) : null}

              {isUploadingExtrato ? (
                <div className="mt-4 flex items-center gap-3 text-sm text-zinc-600">
                  <Spinner />
                  <span>Enviando o extrato...</span>
                </div>
              ) : isLoadingExtrato ? (
                <div className="mt-4 flex items-center gap-3 text-sm text-zinc-600">
                  <Spinner />
                  <span>Verificando extrato enviado...</span>
                </div>
              ) : extrato ? (
                <div className="mt-4 space-y-3">
                  {extratoConciliado ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ring-1 ${
                          obterStatusConciliacaoMeta(extrato.conciliacao.status).classes
                        }`}
                      >
                        {extrato.conciliacao.status === 'concluida' ? 'Conciliado' : 'Conciliação em andamento'}
                      </span>
                      <p className="text-sm font-medium text-zinc-800">
                        {pluralTransacoes(extrato.totalTransacoes)} importada
                        {extrato.totalTransacoes === 1 ? '' : 's'}.{' '}
                        {extrato.conciliacao.status === 'concluida'
                          ? 'A conciliação deste extrato foi concluída.'
                          : 'A conciliação deste extrato está em andamento.'}
                      </p>
                    </div>
                  ) : (
                    <p className="text-sm font-medium text-emerald-700">
                      {pluralTransacoes(extrato.totalTransacoes)} importada{extrato.totalTransacoes === 1 ? '' : 's'}
                    </p>
                  )}
                  <dl className="grid gap-2 text-sm text-zinc-700 sm:grid-cols-3">
                    <div>
                      <dt className="text-xs uppercase tracking-wide text-zinc-500">Banco</dt>
                      <dd className="font-medium">{nomeDoBanco(extrato) || '-'}</dd>
                    </div>
                    <div>
                      <dt className="text-xs uppercase tracking-wide text-zinc-500">Conta</dt>
                      <dd className="font-medium">{finalDaConta(extrato.conta) || '-'}</dd>
                    </div>
                    <div>
                      <dt className="text-xs uppercase tracking-wide text-zinc-500">Enviado em</dt>
                      <dd className="font-medium">{formatarDataHora(extrato.enviadoEm)}</dd>
                    </div>
                  </dl>
                  <div className="flex flex-wrap items-center gap-3">
                    {extratoConciliado ? (
                      <Link
                        href={`/dashboard/conciliacao/${extrato.conciliacao.id}?clienteId=${encodeURIComponent(clienteIdEfetivo)}`}
                        className="inline-flex items-center rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700"
                      >
                        Ver conciliação
                      </Link>
                    ) : null}
                    <button
                      type="button"
                      onClick={handleUploadClick}
                      className="inline-flex items-center gap-2 rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100"
                    >
                      <UploadIcon />
                      {extratoConciliado ? 'Enviar extrato de outra conta' : 'Enviar novo extrato'}
                    </button>
                  </div>
                </div>
              ) : erroUpload?.aoCarregar ? null : (
                // Com a consulta do extrato falhando, a tela não sabe se há extrato:
                // dizer "Nenhum extrato enviado" ao lado do erro seria afirmar o que
                // não se sabe (mesma contradição da FRONT-CONC-1).
                <div className="mt-4 space-y-3">
                  <p className="text-sm text-zinc-500">
                    Nenhum extrato enviado para {periodoSelecionado}. Envie o arquivo OFX exportado do
                    internet banking para iniciar a conciliação.
                  </p>
                  <button
                    type="button"
                    onClick={handleUploadClick}
                    className="inline-flex items-center gap-2 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700"
                  >
                    <UploadIcon />
                    Enviar extrato OFX
                  </button>
                </div>
              )}
            </section>

            <section className="rounded-xl border border-zinc-200 bg-white shadow-sm">
              <header className="flex flex-col gap-3 border-b border-zinc-100 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-lg font-semibold text-zinc-900">Sessões de Conciliação</h2>
                  <p className="mt-1 text-sm text-zinc-500">
                    Conciliações em andamento e concluídas do período selecionado.
                  </p>
                </div>

                {podeIniciarConciliacao ? (
                  <button
                    type="button"
                    onClick={handleNovaConciliacao}
                    disabled={isIniciandoConciliacao}
                    className="inline-flex items-center gap-2 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isIniciandoConciliacao ? <Spinner /> : null}
                    {isIniciandoConciliacao ? 'Iniciando...' : 'Nova conciliação'}
                  </button>
                ) : null}
              </header>

              {motivoSemConciliacao ? (
                <div
                  role="note"
                  data-motivo={motivoSemConciliacao.tipo}
                  className={`m-5 flex flex-col gap-3 rounded-md border px-3 py-2 text-sm sm:flex-row sm:items-center sm:justify-between ${
                    motivoSemConciliacao.tipo === 'sem-lancamentos'
                      ? 'border-amber-200 bg-amber-50 text-amber-900'
                      : 'border-zinc-200 bg-zinc-50 text-zinc-700'
                  }`}
                >
                  <p>{motivoSemConciliacao.texto}</p>
                  {motivoSemConciliacao.tipo === 'sem-lancamentos' ? (
                    <button
                      type="button"
                      onClick={abrirModalLancamento}
                      className="shrink-0 rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 transition hover:bg-amber-100"
                    >
                      Adicionar lançamento
                    </button>
                  ) : null}
                </div>
              ) : null}

              {erroIniciar ? (
                <p className="m-5 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
                  {erroIniciar}
                </p>
              ) : null}

              {erroConciliacoes ? (
                <ErroComRetentativa mensagem={erroConciliacoes} onTentarDeNovo={carregarDados} />
              ) : null}

              {!erroConciliacoes && isLoadingConciliacoes ? (
                <div className="flex items-center gap-3 p-5 text-sm text-zinc-600">
                  <Spinner />
                  <span>Carregando sessões...</span>
                </div>
              ) : null}

              {!erroConciliacoes && !isLoadingConciliacoes && conciliacoes.length === 0 ? (
                <p className="p-5 text-sm text-zinc-600">Nenhuma sessão de conciliação para o período.</p>
              ) : null}

              {!erroConciliacoes && !isLoadingConciliacoes && conciliacoes.length > 0 ? (
                <>
                  <ul className="grid gap-3 p-4 lg:hidden">
                    {conciliacoes.map((sessao) => (
                      <li key={sessao?.id}>
                        <SessaoCard sessao={sessao} clienteId={clienteIdEfetivo} />
                      </li>
                    ))}
                  </ul>

                  <div className="hidden overflow-x-auto lg:block">
                    <table className="min-w-full divide-y divide-zinc-200 text-sm">
                      <thead className="bg-zinc-50 text-left text-xs font-semibold uppercase tracking-wide text-zinc-600">
                        <tr>
                          <th className="px-4 py-3">Iniciada em</th>
                          <th className="px-4 py-3">Conta</th>
                          <th className="px-4 py-3">Status</th>
                          <th className="px-4 py-3">Conciliadas / Total</th>
                          <th className="px-4 py-3" />
                        </tr>
                      </thead>

                      <tbody className="divide-y divide-zinc-100">
                        {conciliacoes.map((sessao) => (
                          <tr key={sessao?.id}>
                            <td className="whitespace-nowrap px-4 py-3 text-zinc-700">
                              {formatarDataHora(sessao?.criado_em)}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-zinc-700">
                              {rotuloContaSessao(sessao) || '-'}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3">
                              <BadgeStatusSessao status={sessao?.status} />
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-zinc-700">
                              {sessao?.total_conciliadas ?? 0} / {sessao?.total_transacoes ?? 0}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-right">
                              <Link
                                href={hrefSessao(sessao?.id, clienteIdEfetivo)}
                                className="text-sm font-medium text-sky-700 hover:underline"
                              >
                                Ver detalhes
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : null}
            </section>
          </>
        ) : null}
      </main>

      {isModalLancamentoAberto ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4">
          <section
            ref={modalLancamento.dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="titulo-modal-novo-lancamento"
            tabIndex={-1}
            className="max-h-full w-full max-w-xl overflow-y-auto rounded-xl border border-zinc-200 bg-white shadow-xl outline-none"
          >
            <header className="flex items-start justify-between border-b border-zinc-200 p-5">
              <div>
                <h2
                  id="titulo-modal-novo-lancamento"
                  className="text-lg font-semibold text-zinc-900"
                >
                  Novo lançamento
                </h2>
                <p className="mt-1 text-sm text-zinc-500">
                  Informe os dados do lançamento contábil interno.
                </p>
              </div>

              <button
                type="button"
                onClick={fecharModalLancamento}
                disabled={isSavingLancamento}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-zinc-300 text-zinc-600 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60"
                aria-label="Fechar modal"
              >
                <FecharIcon className="h-4 w-4" />
              </button>
            </header>

            <form className="space-y-4 p-5" onSubmit={handleSubmitLancamento}>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <label htmlFor="data_lancamento" className="block text-sm font-medium text-zinc-700">
                    Data
                  </label>
                  <input
                    id="data_lancamento"
                    name="data_lancamento"
                    type="date"
                    value={formData.data_lancamento}
                    onChange={handleFormChange}
                    disabled={isSavingLancamento}
                    className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 disabled:cursor-not-allowed disabled:opacity-60"
                    required
                  />
                </div>

                <div className="space-y-2">
                  <label htmlFor="tipo" className="block text-sm font-medium text-zinc-700">
                    Tipo
                  </label>
                  <select
                    id="tipo"
                    name="tipo"
                    value={formData.tipo}
                    onChange={handleFormChange}
                    disabled={isSavingLancamento}
                    className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 disabled:cursor-not-allowed disabled:opacity-60"
                    required
                  >
                    {TIPOS_LANCAMENTO.map((tipo) => (
                      <option key={tipo.value} value={tipo.value}>
                        {tipo.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2 sm:col-span-2">
                  <label htmlFor="descricao" className="block text-sm font-medium text-zinc-700">
                    Descrição
                  </label>
                  <input
                    id="descricao"
                    name="descricao"
                    value={formData.descricao}
                    onChange={handleFormChange}
                    maxLength={DESCRICAO_MAXIMO}
                    placeholder="Ex: Pagamento fornecedor ABC"
                    disabled={isSavingLancamento}
                    className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 disabled:cursor-not-allowed disabled:opacity-60"
                    required
                  />
                </div>

                <div className="space-y-2">
                  <label htmlFor="valor" className="block text-sm font-medium text-zinc-700">
                    Valor
                  </label>
                  <input
                    id="valor"
                    name="valor"
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={formData.valor}
                    onChange={handleFormChange}
                    placeholder="0,00"
                    disabled={isSavingLancamento}
                    className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 disabled:cursor-not-allowed disabled:opacity-60"
                    required
                  />
                </div>

                <div className="space-y-2">
                  <label htmlFor="categoria" className="block text-sm font-medium text-zinc-700">
                    Categoria (opcional)
                  </label>
                  <input
                    id="categoria"
                    name="categoria"
                    value={formData.categoria}
                    onChange={handleFormChange}
                    maxLength={CATEGORIA_MAXIMO}
                    placeholder="Ex: fornecedor"
                    disabled={isSavingLancamento}
                    className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 disabled:cursor-not-allowed disabled:opacity-60"
                  />
                </div>
                <CamposContas
                  contas={contas}
                  erroContas={erroContas}
                  valores={formData}
                  onChange={handleFormChange}
                  disabled={isSavingLancamento}
                />
              </div>

              {erroFormulario ? (
                <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                  {erroFormulario}
                  <LinkCompetenciaFechada mensagem={erroFormulario} clienteId={clienteIdEfetivo} />
                </p>
              ) : null}

              <footer className="flex flex-wrap justify-end gap-2 border-t border-zinc-100 pt-4">
                <button
                  type="button"
                  onClick={fecharModalLancamento}
                  disabled={isSavingLancamento}
                  className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Cancelar
                </button>

                <button
                  type="submit"
                  disabled={isSavingLancamento}
                  className="inline-flex items-center gap-2 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isSavingLancamento ? <Spinner /> : null}
                  {isSavingLancamento ? 'Salvando...' : 'Adicionar lançamento'}
                </button>
              </footer>
            </form>
          </section>
        </div>
      ) : null}

      {classificando ? (
        <ModalClassificar
          lancamento={classificando.lancamento}
          gatilho={classificando.gatilho}
          contas={contas}
          erroContas={erroContas}
          clienteId={clienteIdEfetivo}
          onFechar={() => setClassificando(null)}
          onSalvo={lancamentoClassificado}
        />
      ) : null}

      {isDeleteModalAberto && lancamentoParaDeletar ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4">
          <section
            ref={modalDelete.dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="titulo-modal-confirmar-exclusao"
            tabIndex={-1}
            className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-5 shadow-xl outline-none"
          >
            <h2
              id="titulo-modal-confirmar-exclusao"
              className="text-lg font-semibold text-zinc-900"
            >
              Confirmar exclusão
            </h2>
            <p className="mt-2 text-sm text-zinc-600">Deseja realmente excluir este lançamento?</p>
            {/* Descrição sem espaços (até 500 caracteres) saía pela lateral do
                modal no celular: quebra e recolhe como na lista (TELA-CONC). */}
            <div className="mt-2 rounded-md bg-zinc-100 px-3 py-2 text-xs text-zinc-700">
              <TextoExpansivel texto={lancamentoParaDeletar.descricao || '-'} />
              <p className="mt-1 font-semibold text-zinc-900">{formatarValor(lancamentoParaDeletar.valor)}</p>
            </div>

            {erroDelete ? (
              <p className="mt-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                {erroDelete}
                <LinkCompetenciaFechada mensagem={erroDelete} clienteId={clienteIdEfetivo} />
              </p>
            ) : null}

            <footer className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={fecharModalDelete}
                disabled={isDeletingLancamento}
                className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Cancelar
              </button>

              <button
                type="button"
                onClick={confirmarDeleteLancamento}
                disabled={isDeletingLancamento}
                className="inline-flex items-center gap-2 rounded-md bg-rose-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isDeletingLancamento ? <Spinner /> : null}
                {isDeletingLancamento ? 'Excluindo...' : 'Excluir lançamento'}
              </button>
            </footer>
          </section>
        </div>
      ) : null}
    </>
  );
}
