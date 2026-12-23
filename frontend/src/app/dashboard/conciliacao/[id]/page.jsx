'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '../../../../context/AuthContext';
import useModalAcessivel from '../../../../hooks/useModalAcessivel';
import { rotuloBancoConta } from '../../../../utils/bancoConta';
import ErroComRetentativa from '../../../../components/ui/ErroComRetentativa';
import TextoExpansivel from '../../../../components/ui/TextoExpansivel';
import { obterMensagemErro } from '../../contabil/conciliacao/mensagens-conciliacao';
import {
  buscarConciliacao,
  concluirConciliacao,
  confirmarPar,
  downloadRelatorio,
  rejeitarPar,
} from '../../../../services/conciliacao.service';

const MESES_LABEL = {
  1: 'Janeiro',
  2: 'Fevereiro',
  3: 'Março',
  4: 'Abril',
  5: 'Maio',
  6: 'Junho',
  7: 'Julho',
  8: 'Agosto',
  9: 'Setembro',
  10: 'Outubro',
  11: 'Novembro',
  12: 'Dezembro',
};

const PERFIL_ADMIN_EFFICIENCE = 'admin_efficience';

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

// Status que a tela não conhece não aparece cru (código interno) para o contador.
const STATUS_DESCONHECIDO_META = {
  label: 'Situação não reconhecida',
  classes: 'bg-zinc-100 text-zinc-700 ring-zinc-200',
};

// 409 ao confirmar/rejeitar: outra aba ou outra pessoa decidiu o par antes (BUG-CONC-13, PR #711).
// O backend responde "Par não está disponível para ..."; a tela explica e se atualiza.
const MENSAGEM_PAR_JA_DECIDIDO =
  'Este par já foi decidido em outra aba ou por outra pessoa. A revisão foi atualizada com a decisão registrada.';
const MENSAGEM_PAR_JA_DECIDIDO_SEM_ATUALIZAR =
  'Este par já foi decidido em outra aba ou por outra pessoa, mas não foi possível atualizar a revisão.';
const MENSAGEM_JA_CONCLUIDA =
  'Esta conciliação foi concluída em outra aba ou por outra pessoa. A revisão foi atualizada.';
const MENSAGEM_ADMIN_SEM_CLIENTE =
  'Para abrir esta revisão, escolha o cliente na tela de Conciliação e clique em "Ver detalhes" na sessão.';

function obterStatusConciliacaoMeta(status) {
  return STATUS_CONCILIACAO_META[status] || STATUS_DESCONHECIDO_META;
}

function plural(quantidade, singular, pluralTexto) {
  return `${quantidade} ${quantidade === 1 ? singular : pluralTexto}`;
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

// valor do par prioriza a transação bancária — mesmo critério usado no relatório
// PDF (conciliacoes.controller.js, gerarRelatorioConciliacao).
function valorDoPar(par) {
  return par?.transacao?.valor ?? par?.lancamento?.valor ?? null;
}

// Uma recarga (depois de um 409 em outro par) pode ter trazido este par já decidido:
// aplicar a decisão de novo o duplicaria na lista e no contador.
function aindaPendente(pares, par) {
  return pares.provavel.some((item) => item.id === par.id);
}

// Resposta do GET /conciliacoes/:id no formato da tela.
function normalizarDetalhe(data) {
  // Provável já confirmado conta como conciliado — mesmo tratamento que
  // handleConfirmar dá na hora; sem isso um reload devolve o par para
  // "sem decisão" e a sessão trava (confirmar de novo dá 409).
  const provaveis = data?.pares?.provavel ?? [];

  return {
    conciliacao: {
      id: data?.id,
      status: data?.status,
      mes: data?.mes,
      ano: data?.ano,
      extrato: data?.extrato
        ? { banco: data.extrato.banco, bancoNome: data.extrato.banco_nome, conta: data.extrato.conta }
        : null,
      totalTransacoes: data?.total_transacoes ?? 0,
    },
    pares: {
      automatico: [...(data?.pares?.automatico ?? []), ...provaveis.filter((par) => par.confirmado_em)],
      provavel: provaveis.filter((par) => !par.confirmado_em),
      semPar: data?.pares?.sem_par ?? [],
    },
  };
}

function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-300 border-t-zinc-700"
    />
  );
}

// Botão com spinner fica sem nome para leitor de tela: o texto escondido diz o que acontece.
function EmAcao() {
  return (
    <>
      <Spinner />
      <span className="sr-only">Aguarde...</span>
    </>
  );
}

function Carregando({ texto = 'Carregando...' }) {
  return (
    <div role="status" className="flex items-center gap-3 p-6 text-sm text-zinc-600">
      <Spinner />
      <span>{texto}</span>
    </div>
  );
}

function IconBase({ children, className = 'h-5 w-5' }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
    >
      {children}
    </svg>
  );
}

function CheckCircleIcon(props) {
  return (
    <IconBase {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M8.25 12.5l2.5 2.5 5-5.5" />
    </IconBase>
  );
}

function AlertTriangleIcon(props) {
  return (
    <IconBase {...props}>
      <path d="M12 4 3 19.5h18z" />
      <path d="M12 10.2v4" />
      <path d="M12 16.7h.01" />
    </IconBase>
  );
}

function XCircleIcon(props) {
  return (
    <IconBase {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M9 9l6 6" />
      <path d="M15 9l-6 6" />
    </IconBase>
  );
}

// Aviso de uma ação: erro (vermelho, anunciado na hora) ou informação (âmbar, a tela se atualizou).
function Aviso({ aviso, className = '' }) {
  if (!aviso) {
    return null;
  }

  const classes =
    aviso.tom === 'info'
      ? 'border-amber-200 bg-amber-50 text-amber-900'
      : 'border-rose-200 bg-rose-50 text-rose-800';

  return (
    <p role={aviso.tom === 'info' ? 'status' : 'alert'} className={`rounded-md border px-3 py-2 text-sm ${classes} ${className}`}>
      {aviso.texto}
    </p>
  );
}

function BotoesDecisao({ par, onConfirmar, onRejeitar, emAcao, className = '' }) {
  return (
    <div className={`flex gap-2 ${className}`}>
      <button
        type="button"
        onClick={() => onConfirmar(par)}
        disabled={emAcao}
        aria-busy={emAcao}
        className="inline-flex flex-1 items-center justify-center rounded-md border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-60 lg:flex-none"
      >
        {emAcao ? <EmAcao /> : 'Confirmar'}
      </button>
      <button
        type="button"
        onClick={() => onRejeitar(par)}
        disabled={emAcao}
        aria-busy={emAcao}
        className="inline-flex flex-1 items-center justify-center rounded-md border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60 lg:flex-none"
      >
        {emAcao ? <EmAcao /> : 'Rejeitar'}
      </button>
    </div>
  );
}

function ParCard({ par, mostrarAcoes, onConfirmar, onRejeitar, emAcao }) {
  return (
    <article className="min-w-0 rounded-lg border border-zinc-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Banco</p>
          <p className="mt-0.5 text-sm font-medium text-zinc-900">
            {formatarData(par.transacao?.data_lancamento)}
          </p>
          <TextoExpansivel texto={par.transacao?.descricao || '-'} className="text-sm text-zinc-700" />
        </div>
        <p className="shrink-0 text-right text-sm font-semibold text-zinc-900">
          {formatarValor(valorDoPar(par))}
        </p>
      </div>

      <div className="mt-3 border-t border-zinc-100 pt-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Lançamento</p>
        <p className="mt-0.5 text-sm font-medium text-zinc-900">
          {formatarData(par.lancamento?.data_lancamento)}
        </p>
        <TextoExpansivel texto={par.lancamento?.descricao || '-'} className="text-sm text-zinc-700" />
      </div>

      {mostrarAcoes ? (
        <BotoesDecisao
          par={par}
          onConfirmar={onConfirmar}
          onRejeitar={onRejeitar}
          emAcao={emAcao}
          className="mt-3 border-t border-zinc-100 pt-3"
        />
      ) : null}
    </article>
  );
}

function TabelaPares({ pares, mostrarAcoes, onConfirmar, onRejeitar, paresEmAcao }) {
  return (
    <>
      {/* Abaixo de lg a tabela vira cards: a tabela original escondia Valor e
          Ações fora da tela em telas pequenas, sem indicação de overflow (#565). */}
      <div className="grid gap-3 p-4 lg:hidden">
        {pares.map((par) => (
          <ParCard
            key={par.id}
            par={par}
            mostrarAcoes={mostrarAcoes}
            onConfirmar={onConfirmar}
            onRejeitar={onRejeitar}
            emAcao={paresEmAcao?.has(par.id)}
          />
        ))}
      </div>

      <div className="hidden overflow-x-auto lg:block">
        <table className="min-w-full divide-y divide-zinc-200 text-sm">
          <thead className="bg-zinc-50 text-left text-xs font-semibold uppercase tracking-wide text-zinc-600">
            <tr>
              <th className="px-4 py-3">Data banco</th>
              <th className="px-4 py-3">Descrição banco</th>
              <th className="px-4 py-3">Data lançamento</th>
              <th className="px-4 py-3">Descrição lançamento</th>
              <th className="px-4 py-3">Valor</th>
              {mostrarAcoes ? <th className="px-4 py-3">Ações</th> : null}
            </tr>
          </thead>

          <tbody className="divide-y divide-zinc-100">
            {pares.map((par) => (
              <tr key={par.id}>
                <td className="whitespace-nowrap px-4 py-3 text-zinc-700">
                  {formatarData(par.transacao?.data_lancamento)}
                </td>
                <td className="px-4 py-3 text-zinc-700">
                  <TextoExpansivel texto={par.transacao?.descricao || '-'} />
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-zinc-700">
                  {formatarData(par.lancamento?.data_lancamento)}
                </td>
                <td className="px-4 py-3 text-zinc-700">
                  <TextoExpansivel texto={par.lancamento?.descricao || '-'} />
                </td>
                <td className="whitespace-nowrap px-4 py-3 font-medium text-zinc-900">
                  {formatarValor(valorDoPar(par))}
                </td>
                {mostrarAcoes ? (
                  <td className="whitespace-nowrap px-4 py-3">
                    <BotoesDecisao
                      par={par}
                      onConfirmar={onConfirmar}
                      onRejeitar={onRejeitar}
                      emAcao={paresEmAcao?.has(par.id)}
                    />
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function ListaSemPar({ itens, rotuloDescricao, vazio }) {
  if (itens.length === 0) {
    return <p className="text-sm text-zinc-500">{vazio}</p>;
  }

  return (
    <>
      <div className="grid gap-2 lg:hidden">
        {itens.map((item) => (
          <article key={item.id} className="min-w-0 rounded-lg border border-zinc-200 bg-white p-3 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-zinc-900">{formatarData(item.data)}</p>
                <TextoExpansivel texto={item.descricao || '-'} className="text-sm text-zinc-700" />
              </div>
              <p className="shrink-0 text-right text-sm font-semibold text-zinc-900">
                {formatarValor(item.valor)}
              </p>
            </div>
          </article>
        ))}
      </div>

      <div className="hidden overflow-x-auto lg:block">
        <table className="min-w-full divide-y divide-zinc-200 text-sm">
          <thead className="bg-zinc-50 text-left text-xs font-semibold uppercase tracking-wide text-zinc-600">
            <tr>
              <th className="px-4 py-3">Data</th>
              <th className="px-4 py-3">{rotuloDescricao}</th>
              <th className="px-4 py-3">Valor</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {itens.map((item) => (
              <tr key={item.id}>
                <td className="whitespace-nowrap px-4 py-3 text-zinc-700">{formatarData(item.data)}</td>
                <td className="px-4 py-3 text-zinc-700">
                  <TextoExpansivel texto={item.descricao || '-'} />
                </td>
                <td className="whitespace-nowrap px-4 py-3 font-medium text-zinc-900">
                  {formatarValor(item.valor)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function ConciliacaoDetalheContent({ id }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const clienteId = searchParams.get('clienteId') || undefined;
  const { isAuthenticated, isLoading, user } = useAuth();
  // admin_efficience não tem cliente no token: sem clienteId na URL o backend responde
  // 400 "cliente_id é obrigatório". A tela explica antes, sem chamar a API.
  const faltaCliente = user?.perfil === PERFIL_ADMIN_EFFICIENCE && !clienteId;

  const [conciliacao, setConciliacao] = useState(null);
  const [pares, setPares] = useState({ automatico: [], provavel: [], semPar: [] });
  const [isLoadingConciliacao, setIsLoadingConciliacao] = useState(true);
  const [erroCarregar, setErroCarregar] = useState(null);

  const [automaticoAberto, setAutomaticoAberto] = useState(false);

  // Conjunto, não um id só: com dois pares em ação ao mesmo tempo, o fim do primeiro
  // reativava os botões do segundo ainda em andamento.
  const [paresEmAcao, setParesEmAcao] = useState(() => new Set());
  const [avisoPares, setAvisoPares] = useState(null);
  const [avisoCabecalho, setAvisoCabecalho] = useState(null);

  const [isConcluirModalAberto, setIsConcluirModalAberto] = useState(false);
  const [isConcluindo, setIsConcluindo] = useState(false);
  const [erroConcluir, setErroConcluir] = useState('');

  const [isDownloading, setIsDownloading] = useState(false);
  const [erroDownload, setErroDownload] = useState('');

  // Concluída a conciliação, o botão "Concluir" some: o foco vai para o download do relatório.
  const downloadRef = useRef(null);

  function fecharModalConcluir() {
    if (isConcluindo) {
      return;
    }

    setIsConcluirModalAberto(false);
    setErroConcluir('');
  }

  const modalConcluir = useModalAcessivel(isConcluirModalAberto, fecharModalConcluir, {
    focusFallbackRef: downloadRef,
  });

  // `silencioso`: atualiza sem trocar a tela pelo "Carregando" (depois de um 409); devolve a
  // conciliação lida ou null se falhou, sem apagar o que já está na tela.
  const carregarConciliacao = useCallback(
    async ({ silencioso = false } = {}) => {
      if (!silencioso) {
        setIsLoadingConciliacao(true);
        setErroCarregar(null);
      }

      try {
        const detalhe = normalizarDetalhe(await buscarConciliacao(id, { clienteId }));
        setConciliacao(detalhe.conciliacao);
        setPares(detalhe.pares);
        return detalhe;
      } catch (error) {
        if (!silencioso) {
          // 404 (sessão de outro cliente ou apagada) não melhora tentando de novo.
          setErroCarregar({
            mensagem: obterMensagemErro(error, 'Não foi possível carregar a conciliação.'),
            podeTentarDeNovo: error?.response?.status !== 404,
          });
        }
        return null;
      } finally {
        if (!silencioso) {
          setIsLoadingConciliacao(false);
        }
      }
    },
    [id, clienteId],
  );

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace('/');
    }
  }, [isAuthenticated, isLoading, router]);

  useEffect(() => {
    if (!isLoading && isAuthenticated && !faltaCliente) {
      carregarConciliacao();
    }
  }, [carregarConciliacao, isAuthenticated, isLoading, faltaCliente]);

  const totalConciliadas = pares.automatico.length;
  const totalTransacoes = conciliacao?.totalTransacoes ?? 0;
  const percentual =
    totalTransacoes > 0 ? Math.round((totalConciliadas / totalTransacoes) * 100) : 0;
  const provaveisRestantes = pares.provavel.length;
  const emAndamento = conciliacao?.status === 'em_andamento';
  const podeConcluir = emAndamento && provaveisRestantes === 0;

  const transacoesSemLancamento = useMemo(
    () =>
      pares.semPar
        .filter((par) => par.transacao)
        .map((par) => ({
          id: par.id,
          data: par.transacao.data_lancamento,
          descricao: par.transacao.descricao,
          valor: par.transacao.valor,
        })),
    [pares.semPar],
  );
  const lancamentosSemTransacao = useMemo(
    () =>
      pares.semPar
        .filter((par) => par.lancamento)
        .map((par) => ({
          id: par.id,
          data: par.lancamento.data_lancamento,
          descricao: par.lancamento.descricao,
          valor: par.lancamento.valor,
        })),
    [pares.semPar],
  );

  function marcarEmAcao(parId, emAcao) {
    setParesEmAcao((atual) => {
      const proximo = new Set(atual);
      if (emAcao) {
        proximo.add(parId);
      } else {
        proximo.delete(parId);
      }
      return proximo;
    });
  }

  // Confirmar e rejeitar seguem o mesmo roteiro; muda a chamada e o que acontece com o par.
  async function decidirPar(par, { chamar, aplicar, mensagemErro }) {
    marcarEmAcao(par.id, true);
    setAvisoPares(null);
    setAvisoCabecalho(null);

    try {
      const resultado = await chamar();
      aplicar(resultado);
    } catch (error) {
      if (error?.response?.status === 409) {
        // O par já tem decisão (ou a sessão foi concluída): mostrar o estado real em vez de
        // deixar Confirmar/Rejeitar ativos num par que só devolve 409.
        const atualizado = await carregarConciliacao({ silencioso: true });
        setAvisoPares({
          tom: atualizado ? 'info' : 'erro',
          texto: atualizado ? MENSAGEM_PAR_JA_DECIDIDO : MENSAGEM_PAR_JA_DECIDIDO_SEM_ATUALIZAR,
        });
      } else {
        setAvisoPares({ tom: 'erro', texto: obterMensagemErro(error, mensagemErro) });
      }
    } finally {
      marcarEmAcao(par.id, false);
    }
  }

  function handleConfirmar(par) {
    return decidirPar(par, {
      chamar: () => confirmarPar(id, par.id, { clienteId }),
      aplicar: () =>
        setPares((atual) =>
          aindaPendente(atual, par)
            ? {
                ...atual,
                provavel: atual.provavel.filter((item) => item.id !== par.id),
                automatico: [...atual.automatico, par],
              }
            : atual,
        ),
      mensagemErro: 'Não foi possível confirmar o par.',
    });
  }

  function handleRejeitar(par) {
    return decidirPar(par, {
      chamar: () => rejeitarPar(id, par.id, { clienteId }),
      // O backend separa o par rejeitado em dois 'sem_par': a transação fica no par
      // original e o lançamento ganha um par próprio (resultado.par_lancamento).
      aplicar: (resultado) => {
        const novosSemPar = [{ ...par, lancamento: null }];
        if (par.lancamento && resultado?.par_lancamento?.id) {
          novosSemPar.push({ id: resultado.par_lancamento.id, transacao: null, lancamento: par.lancamento });
        }

        setPares((atual) =>
          aindaPendente(atual, par)
            ? {
                ...atual,
                provavel: atual.provavel.filter((item) => item.id !== par.id),
                semPar: [...atual.semPar, ...novosSemPar],
              }
            : atual,
        );
      },
      mensagemErro: 'Não foi possível rejeitar o par.',
    });
  }

  async function confirmarConclusao() {
    setIsConcluindo(true);
    setErroConcluir('');
    setAvisoCabecalho(null);

    try {
      await concluirConciliacao(id, { clienteId });

      setConciliacao((atual) => (atual ? { ...atual, status: 'concluida' } : atual));
      setIsConcluirModalAberto(false);
    } catch (error) {
      if (error?.response?.status === 409) {
        const atualizado = await carregarConciliacao({ silencioso: true });
        if (atualizado?.conciliacao.status === 'concluida') {
          // Concluída em outra aba: o modal fecha e o foco vai para o download.
          setIsConcluirModalAberto(false);
          setAvisoCabecalho({ tom: 'info', texto: MENSAGEM_JA_CONCLUIDA });
          return;
        }
      }
      setErroConcluir(obterMensagemErro(error, 'Não foi possível concluir a conciliação.'));
    } finally {
      setIsConcluindo(false);
    }
  }

  async function handleDownload() {
    setIsDownloading(true);
    setErroDownload('');

    try {
      const { blob, nomeArquivo } = await downloadRelatorio(id, { clienteId });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const periodo = conciliacao?.ano && conciliacao?.mes
        ? `${conciliacao.ano}-${String(conciliacao.mes).padStart(2, '0')}`
        : 'relatorio';

      link.href = url;
      link.download = nomeArquivo || `conciliacao-${periodo}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      setErroDownload(obterMensagemErro(error, 'Não foi possível baixar o relatório.'));
    } finally {
      setIsDownloading(false);
    }
  }

  if (isLoading) {
    return <Carregando />;
  }

  if (!isAuthenticated) {
    return null;
  }

  const statusMeta = conciliacao ? obterStatusConciliacaoMeta(conciliacao.status) : null;
  const mesAnoLabel = conciliacao?.mes
    ? `${MESES_LABEL[conciliacao.mes] || conciliacao.mes}/${conciliacao.ano}`
    : '';
  const extratoLabel = conciliacao?.extrato ? rotuloBancoConta(conciliacao.extrato) : '';
  const conteudoPronto = !faltaCliente && !erroCarregar && !isLoadingConciliacao && conciliacao;

  const sobras = [
    transacoesSemLancamento.length > 0
      ? plural(transacoesSemLancamento.length, 'transação do extrato', 'transações do extrato')
      : null,
    lancamentosSemTransacao.length > 0
      ? plural(lancamentosSemTransacao.length, 'lançamento', 'lançamentos')
      : null,
  ].filter(Boolean);
  const totalSemPar = transacoesSemLancamento.length + lancamentosSemTransacao.length;

  return (
    <>
      <main className="space-y-6 p-4 sm:p-6">
        <header className="space-y-3">
          <nav aria-label="Caminho" className="text-sm text-zinc-500">
            <Link href="/dashboard/contabil/conciliacao" className="font-medium text-sky-700 hover:underline">
              Conciliação
            </Link>
            {extratoLabel || mesAnoLabel ? (
              <span>
                <span aria-hidden="true">{' › '}</span>
                {extratoLabel}
                {extratoLabel && mesAnoLabel ? ' — ' : ''}
                {mesAnoLabel}
              </span>
            ) : null}
          </nav>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-2xl font-semibold text-zinc-900">Revisão da conciliação</h1>

            <div className="flex flex-wrap items-center gap-2">
              {statusMeta ? (
                <span
                  className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ring-1 ${statusMeta.classes}`}
                >
                  {statusMeta.label}
                </span>
              ) : null}

              {conciliacao?.status === 'concluida' ? (
                <button
                  ref={downloadRef}
                  type="button"
                  onClick={handleDownload}
                  disabled={isDownloading}
                  className="inline-flex items-center gap-2 rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isDownloading ? <Spinner /> : null}
                  {isDownloading ? 'Baixando...' : 'Baixar relatório (PDF)'}
                </button>
              ) : null}

              {emAndamento ? (
                <button
                  type="button"
                  onClick={(event) => {
                    modalConcluir.gatilhoRef.current = event.currentTarget;
                    setIsConcluirModalAberto(true);
                  }}
                  disabled={!podeConcluir}
                  aria-describedby={podeConcluir ? undefined : 'motivo-concluir-bloqueado'}
                  className="inline-flex items-center gap-2 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Concluir conciliação
                </button>
              ) : null}
            </div>
          </div>

          {/* O motivo ficava só no `title`: botão desabilitado não recebe foco e o `title`
              não aparece no toque, então teclado e celular não viam por que não conclui. */}
          {emAndamento && !podeConcluir ? (
            <p id="motivo-concluir-bloqueado" className="text-sm text-zinc-600 sm:text-right">
              Para concluir, confirme ou rejeite{' '}
              {provaveisRestantes === 1 ? 'o par provável' : `os ${provaveisRestantes} pares prováveis`} abaixo.
            </p>
          ) : null}

          <Aviso aviso={avisoCabecalho} />

          {erroDownload ? (
            <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
              {erroDownload}
            </p>
          ) : null}

          {conteudoPronto ? (
            <div className="space-y-2 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-medium text-zinc-600">
                {totalConciliadas} de {plural(totalTransacoes, 'transação conciliada', 'transações conciliadas')}
              </p>
              <div className="flex items-center gap-3">
                <div
                  className="h-2 w-full overflow-hidden rounded-full bg-zinc-200"
                  role="progressbar"
                  aria-label="Progresso da conciliação"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={percentual}
                >
                  <div
                    className="h-full rounded-full bg-zinc-800 transition-all"
                    style={{ width: `${percentual}%` }}
                  />
                </div>
                <span className="text-xs font-medium text-zinc-600">{percentual}%</span>
              </div>
            </div>
          ) : null}
        </header>

        {faltaCliente ? (
          <section className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-5 shadow-sm">
            <p className="text-sm font-medium text-amber-900">{MENSAGEM_ADMIN_SEM_CLIENTE}</p>
            <Link
              href="/dashboard/contabil/conciliacao"
              className="inline-block text-sm font-medium text-sky-700 hover:underline"
            >
              Ir para Conciliação Bancária
            </Link>
          </section>
        ) : null}

        {!faltaCliente && erroCarregar ? (
          erroCarregar.podeTentarDeNovo ? (
            <ErroComRetentativa
              mensagem={erroCarregar.mensagem}
              onTentarDeNovo={() => carregarConciliacao()}
              className="p-5"
            >
              <Link href="/dashboard/contabil/conciliacao" className="text-sm font-medium text-sky-700 hover:underline">
                Voltar para Conciliação Bancária
              </Link>
            </ErroComRetentativa>
          ) : (
            <section className="rounded-xl border border-rose-200 bg-rose-50 p-5 shadow-sm">
              <p className="text-sm font-medium text-rose-800">{erroCarregar.mensagem}</p>
              <Link
                href="/dashboard/contabil/conciliacao"
                className="mt-2 inline-block text-sm font-medium text-sky-700 hover:underline"
              >
                Voltar para Conciliação Bancária
              </Link>
            </section>
          )
        ) : null}

        {!faltaCliente && !erroCarregar && isLoadingConciliacao ? (
          <Carregando texto="Carregando conciliação..." />
        ) : null}

        {conteudoPronto ? (
          <>
            <section className="rounded-xl border border-emerald-200 bg-white shadow-sm">
              <header className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-100 bg-emerald-50 p-4 sm:p-5">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <h2 className="flex items-center gap-2 text-lg font-semibold text-emerald-900">
                    <CheckCircleIcon className="h-5 w-5 text-emerald-600" />
                    Automático
                  </h2>
                  <span className="rounded-full bg-emerald-100 px-2 py-1 text-xs font-semibold text-emerald-800">
                    {plural(pares.automatico.length, 'par conciliado', 'pares conciliados')}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setAutomaticoAberto((atual) => !atual)}
                  aria-expanded={automaticoAberto}
                  className="rounded-md border border-emerald-300 bg-white px-3 py-1.5 text-xs font-medium text-emerald-800 transition hover:bg-emerald-100"
                >
                  {automaticoAberto ? 'Ocultar pares' : 'Ver pares'}
                </button>
              </header>

              {automaticoAberto ? (
                pares.automatico.length > 0 ? (
                  <TabelaPares pares={pares.automatico} mostrarAcoes={false} />
                ) : (
                  <p className="p-5 text-sm text-zinc-600">Nenhum par conciliado ainda.</p>
                )
              ) : null}
            </section>

            <section className="rounded-xl border border-amber-200 bg-white shadow-sm">
              <header className="space-y-1 border-b border-amber-100 bg-amber-50 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="flex items-center gap-2 text-lg font-semibold text-amber-900">
                    <AlertTriangleIcon className="h-5 w-5 text-amber-600" />
                    Provável
                  </h2>
                  <span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-800">
                    {provaveisRestantes} sem decisão
                  </span>
                </div>
                {emAndamento ? (
                  <p className="text-sm text-amber-900/80">
                    Mesmo valor, com até 3 dias de diferença entre a data do banco e a do lançamento.
                    Confirme se é o mesmo movimento ou rejeite para separar os dois. Confirmar e
                    rejeitar não podem ser desfeitos.
                  </p>
                ) : null}
              </header>

              <Aviso aviso={avisoPares} className="m-4 sm:m-5" />

              {pares.provavel.length > 0 ? (
                <TabelaPares
                  pares={pares.provavel}
                  mostrarAcoes={emAndamento}
                  onConfirmar={handleConfirmar}
                  onRejeitar={handleRejeitar}
                  paresEmAcao={paresEmAcao}
                />
              ) : (
                <p className="p-5 text-sm text-zinc-600">Nenhum par provável pendente de decisão.</p>
              )}
            </section>

            <section className="rounded-xl border border-zinc-200 bg-white shadow-sm">
              <header className="border-b border-zinc-100 p-4 sm:p-5">
                <h2 className="flex items-center gap-2 text-lg font-semibold text-zinc-900">
                  <XCircleIcon className="h-5 w-5 text-rose-500" />
                  Sem par
                </h2>
                <p className="mt-1 text-sm text-zinc-500">
                  Itens sem correspondência entre o extrato e os lançamentos. Não há o que decidir
                  aqui: eles aparecem como pendências no relatório em PDF.
                </p>
              </header>

              <div className="space-y-6 p-4 sm:p-5">
                <div>
                  <h3 className="mb-2 text-sm font-semibold text-zinc-700">
                    Transações sem lançamento ({transacoesSemLancamento.length})
                  </h3>
                  <ListaSemPar
                    itens={transacoesSemLancamento}
                    rotuloDescricao="Descrição banco"
                    vazio="Nenhuma transação sem lançamento."
                  />
                </div>

                <div>
                  <h3 className="mb-2 text-sm font-semibold text-zinc-700">
                    Lançamentos sem transação ({lancamentosSemTransacao.length})
                  </h3>
                  <ListaSemPar
                    itens={lancamentosSemTransacao}
                    rotuloDescricao="Descrição"
                    vazio="Nenhum lançamento sem transação."
                  />
                </div>
              </div>
            </section>
          </>
        ) : null}
      </main>

      {isConcluirModalAberto ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4">
          <section
            ref={modalConcluir.dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="titulo-modal-concluir"
            aria-describedby="descricao-modal-concluir"
            tabIndex={-1}
            className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-5 shadow-xl outline-none"
          >
            <h2 id="titulo-modal-concluir" className="text-lg font-semibold text-zinc-900">
              Concluir conciliação
            </h2>
            {/* Resumo do que fica de fora antes do passo sem volta (TELA-CONC-REV, decisão 4a). */}
            <div id="descricao-modal-concluir" className="mt-2 space-y-2 text-sm text-zinc-600">
              <p>
                <strong className="font-semibold text-zinc-900">
                  {totalConciliadas} de {plural(totalTransacoes, 'transação conciliada', 'transações conciliadas')}
                </strong>{' '}
                ({percentual}%).
              </p>
              <p>
                {sobras.length > 0 ? (
                  <>
                    {totalSemPar === 1 ? 'Fica' : 'Ficam'} sem par: <strong className="font-semibold text-zinc-900">{sobras.join(' e ')}</strong>.
                  </>
                ) : (
                  'Nenhum item fica sem par.'
                )}
              </p>
              <p>
                Depois de concluir, as decisões não podem ser alteradas.
                {sobras.length > 0 ? ' Os itens sem par aparecem no relatório em PDF.' : ''}
                {lancamentosSemTransacao.length === 1
                  ? ' O lançamento sem par continua como não conciliado na tela de Conciliação.'
                  : ''}
                {lancamentosSemTransacao.length > 1
                  ? ' Os lançamentos sem par continuam como não conciliados na tela de Conciliação.'
                  : ''}
              </p>
            </div>

            {erroConcluir ? (
              <p
                role="alert"
                className="mt-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
              >
                {erroConcluir}
              </p>
            ) : null}

            <footer className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={fecharModalConcluir}
                disabled={isConcluindo}
                className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Cancelar
              </button>

              <button
                type="button"
                onClick={confirmarConclusao}
                disabled={isConcluindo}
                className="inline-flex items-center gap-2 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isConcluindo ? <Spinner /> : null}
                {isConcluindo ? 'Concluindo...' : 'Concluir conciliação'}
              </button>
            </footer>
          </section>
        </div>
      ) : null}
    </>
  );
}

export default function ConciliacaoDetalhePage({ params }) {
  return (
    <Suspense fallback={<Carregando />}>
      <ConciliacaoDetalheContent id={params.id} />
    </Suspense>
  );
}
