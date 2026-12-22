'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../../../context/AuthContext';
import { listarClientes } from '../../../../services/clientes.service';
import {
  aprovarApuracao,
  buscarApuracao,
  calcularApuracao,
  editarApuracao,
  excluirApuracao,
  listarApuracoes,
  recalcularApuracao,
} from '../../../../services/apuracao.service';
import {
  MESES,
  descreverErroApuracao,
  formatarDataIso,
  obterMensagemErro,
  textoPendenciaFolha,
} from './mensagens-apuracao';

const PERFIL_ADMIN_EFFICIENCE = 'admin_efficience';
// Perfis que a API deixa calcular, editar, recalcular, aprovar e excluir
// (backend/src/routes/apuracoes.routes.js, `admins`). Os demais só consultam:
// o `funcionario` recebe 403 em qualquer mutação (FRONT-APUR-2 / PRB-AP-46).
const PERFIS_QUE_EXECUTAM = [PERFIL_ADMIN_EFFICIENCE, 'admin_cliente'];
const REGIME_SIMPLES_NACIONAL = 'simples_nacional';
// Piso da CHECK constraint de periodo_ano (database/migrations/70.sql) e da
// validação do POST /apuracoes. Abrir o seletor até o piso do banco (#500):
// a janela anterior era ano atual - 4 e escondia competências válidas.
const ANO_MINIMO_APURACAO = 2020;

const MENSAGEM_ERRO_EDICAO =
  'Informe um valor válido e, se ele for diferente do calculado, um motivo para a edição.';

function obterValorExibido(apuracao) {
  return apuracao?.valor_editado ?? apuracao?.valor_calculado;
}

// Registros antigos podem ter o UUID do usuário; os novos guardam o e-mail.
// Quando ainda for UUID do usuário logado, mostramos uma identificação legível.
function obterNomeAprovador(apuracao, user) {
  if (apuracao?.aprovado_por && apuracao.aprovado_por === user?.id) {
    return user?.nome || user?.email || apuracao.aprovado_por;
  }

  return apuracao?.aprovado_por;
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

function normalizarApuracoes(payload) {
  if (Array.isArray(payload)) {
    return payload;
  }

  return Array.isArray(payload?.data) ? payload.data : [];
}

function obterIdCliente(cliente) {
  return cliente?.id || cliente?.cliente_id || cliente?.clienteId || '';
}

function obterNomeCliente(cliente) {
  return cliente?.nome || cliente?.razao_social || cliente?.email || obterIdCliente(cliente);
}

// A apuração só roda sobre competência fechada (#497): o backend recusa mês
// corrente ou futuro com 422 COMPETENCIA_NAO_FECHADA, porque a receita do mês e
// a janela de RBT12 de um período em aberto somam meses incompletos e o DAS sai
// abaixo do devido. A tela nasce na última competência fechada e trava o botão
// Calcular quando o par mês+ano escolhido ainda está em aberto — desabilitar o
// mês no seletor impediria escolher, por exemplo, novembro de um ano passado.
function ultimaCompetenciaFechada(hoje = new Date()) {
  const ano = hoje.getFullYear();
  const mes = hoje.getMonth() + 1;
  return mes === 1 ? { ano: ano - 1, mes: 12 } : { ano, mes: mes - 1 };
}

function obterAnosDisponiveis({ ano }) {
  const anos = [];

  for (let item = ano; item >= ANO_MINIMO_APURACAO; item -= 1) {
    anos.push(item);
  }

  return anos;
}

function formatarValor(valor) {
  const numero = Number(valor);

  if (!Number.isFinite(numero)) {
    return '-';
  }

  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(numero);
}

function formatarValorInput(valor) {
  const numero = Number(valor);
  return Number.isFinite(numero) ? numero.toFixed(2) : '';
}

function formatarPercentual(valor) {
  const numero = Number(valor);

  if (!Number.isFinite(numero)) {
    return '-';
  }

  return `${(numero * 100).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}%`;
}

function formatarPercentualPreciso(valor) {
  const numero = Number(valor);

  if (!Number.isFinite(numero)) {
    return '-';
  }

  return `${(numero * 100).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  })}%`;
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

function formatarReferencia(item) {
  const mesReferencia = Number(item?.mes);
  const anoReferencia = Number(item?.ano);

  if (mesReferencia >= 1 && mesReferencia <= 12 && Number.isInteger(anoReferencia)) {
    return `${MESES[mesReferencia - 1].label}/${anoReferencia}`;
  }

  return item?.referencia || '-';
}

// A pendência da folha (`bloqueio_folha`, DAS-3) se resolve só com Recalcular
// quando o backend não aponta mês nenhum e não há falha de envio do agente: é o
// motivo "calculado com outra folha" (respostaPendenciasFolha, no controller).
// Toda outra situação traz os meses, menos a falha de envio de agente antigo,
// que vem com `dados_folha.falhaUpload`.
function pendenciaSoPedeRecalculo(bloqueio, dadosFolha) {
  return Boolean(bloqueio) && !(bloqueio.mesesPendentes?.length > 0) && !dadosFolha?.falhaUpload;
}

// Selo da folha do Fator R (TELA-APUR). Desde a DAS-2 mês sem folha conta como
// zero, então "em dia" não quer dizer 12 meses; e um DAS aprovado nunca fica com
// selo de alerta (o backend troca "pendente" por "sem_dados" na aprovação).
function descreverSeloFolha({ folhaStatus, bloqueio, soRecalcular }) {
  if (bloqueio && soRecalcular) {
    return { label: 'Folha atualizada: recalcule', className: 'bg-amber-100 text-amber-800' };
  }
  if (bloqueio || folhaStatus === 'pendente') {
    return { label: 'Folha pendente', className: 'bg-amber-100 text-amber-800' };
  }
  if (folhaStatus === 'verificado') {
    return { label: 'Folha em dia', className: 'bg-emerald-100 text-emerald-700' };
  }
  // "sem_dados": o agente não confirmou nenhum mês (ou a aprovação é anterior ao
  // status final). A FS12 vem da folha processada no sistema do mesmo jeito.
  if (folhaStatus === 'sem_dados') {
    return {
      label: 'Sem confirmação do agente',
      className: 'bg-zinc-100 text-zinc-700',
      nota: 'O Fator R usou a folha processada no sistema; mês sem folha conta como zero.',
    };
  }
  return null;
}

// O contador procura a nota pelo número, que está nas posições 26 a 34 da chave
// de acesso (44 dígitos: UF, AAMM, CNPJ, modelo, série, número...). Chave fora
// do padrão: o final dela, como antes. Sem chave: nunca o id interno.
function identificarNota(nota) {
  const chave = String(nota?.chave_nfe || '').replace(/\D/g, '');

  if (chave.length === 44) {
    return `NF-e nº ${Number(chave.slice(25, 34)).toLocaleString('pt-BR')}`;
  }

  return nota?.chave_nfe ? `NF-e …${String(nota.chave_nfe).slice(-8)}` : 'NF-e sem chave de acesso';
}

async function buscarApuracaoExistente({ clienteId, mes, ano }) {
  const lista = normalizarApuracoes(await listarApuracoes({ clienteId, mes, ano }));
  const existente = lista.find((item) => item.regime === REGIME_SIMPLES_NACIONAL);
  return existente?.id ? buscarApuracao(existente.id) : null;
}

// Notas na ordem cronológica de emissão (mais antiga primeiro); sem data, mantém a ordem da API.
function ordenarPorEmissao(notas) {
  return [...notas].sort((a, b) => {
    const dataA = String(a?.data_emissao || '');
    const dataB = String(b?.data_emissao || '');
    if (!dataA || !dataB) return 0;
    return dataA.localeCompare(dataB);
  });
}

function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-300 border-t-zinc-700"
    />
  );
}

const ICONES_ERRO = {
  alerta: (
    <>
      <path d="M12 9v4" />
      <path d="M12 16.5h.01" />
      <path d="M10.3 3.9 2.6 17a1.8 1.8 0 0 0 1.6 2.7h15.6a1.8 1.8 0 0 0 1.6-2.7L13.7 3.9a1.8 1.8 0 0 0-3.4 0Z" />
    </>
  ),
  recusa: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 8l8 8M16 8l-8 8" />
    </>
  ),
  relogio: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
};

// Um cartão para todo erro do cálculo: com título quando a tela conhece o erro
// (texto em português do mensagens-apuracao.js), faixa vermelha simples quando não.
function CartaoErroApuracao({ erro }) {
  if (!erro.titulo) {
    return (
      <section
        role="alert"
        data-testid="erro-apuracao"
        className="rounded-xl border border-rose-200 bg-rose-50 p-5 shadow-sm"
      >
        <p className="text-sm font-medium text-rose-800">{erro.mensagem}</p>
      </section>
    );
  }

  const ambar = erro.tom === 'ambar';

  return (
    <section
      role="alert"
      data-testid="erro-apuracao"
      className={`flex gap-3 rounded-xl border p-5 shadow-sm ${
        ambar ? 'border-amber-200 bg-amber-50' : 'border-rose-200 bg-rose-50'
      }`}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={`mt-0.5 h-5 w-5 shrink-0 ${ambar ? 'text-amber-600' : 'text-rose-600'}`}
      >
        {ICONES_ERRO[erro.icone] || ICONES_ERRO.alerta}
      </svg>
      <div>
        <p className={`font-semibold ${ambar ? 'text-amber-800' : 'text-rose-800'}`}>{erro.titulo}</p>
        <p className="mt-1 text-sm text-zinc-700">{erro.mensagem}</p>
      </div>
    </section>
  );
}

export default function ApuracoesPage() {
  const router = useRouter();
  const { isAuthenticated, isLoading, user } = useAuth();

  const isAdminEfficience = user?.perfil === PERFIL_ADMIN_EFFICIENCE;
  const podeExecutar = PERFIS_QUE_EXECUTAM.includes(user?.perfil);

  const [clientes, setClientes] = useState([]);
  const [isLoadingClientes, setIsLoadingClientes] = useState(false);
  const [erroClientes, setErroClientes] = useState('');
  const [consultaSemResultado, setConsultaSemResultado] = useState(false);

  const [clienteId, setClienteId] = useState(null);
  const [mes, setMes] = useState(() => ultimaCompetenciaFechada().mes);
  const [ano, setAno] = useState(() => ultimaCompetenciaFechada().ano);
  const [apuracao, setApuracao] = useState(null);
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState(null);
  const [valorEditado, setValorEditado] = useState('');
  const [motivo, setMotivo] = useState('');

  const [erroEdicao, setErroEdicao] = useState('');
  const [isSalvandoEdicao, setIsSalvandoEdicao] = useState(false);

  const [isRecalculando, setIsRecalculando] = useState(false);
  const [erroRecalcular, setErroRecalcular] = useState(null);

  const [showAprovarModal, setShowAprovarModal] = useState(false);
  const [cienteAprovacao, setCienteAprovacao] = useState(false);
  const [isAprovando, setIsAprovando] = useState(false);
  const [erroAprovar, setErroAprovar] = useState('');

  const [showRecalcularModal, setShowRecalcularModal] = useState(false);
  const [mensagemSucesso, setMensagemSucesso] = useState('');
  const [showExcluirModal, setShowExcluirModal] = useState(false);
  const [isExcluindo, setIsExcluindo] = useState(false);
  const [erroExcluir, setErroExcluir] = useState('');

  const clienteIdEfetivo = isAdminEfficience ? clienteId : user?.cliente_id || null;

  const ultimaFechada = useMemo(() => ultimaCompetenciaFechada(), []);
  const anosDisponiveis = useMemo(() => obterAnosDisponiveis(ultimaFechada), [ultimaFechada]);

  const clientesOrdenados = useMemo(
    () =>
      [...clientes].sort((clienteA, clienteB) =>
        obterNomeCliente(clienteA).localeCompare(obterNomeCliente(clienteB), 'pt-BR', {
          sensitivity: 'base',
        }),
      ),
    [clientes],
  );

  const clienteSelecionadoNome = useMemo(() => {
    if (apuracao?.cliente_nome) {
      return apuracao.cliente_nome;
    }

    if (isAdminEfficience) {
      const encontrado = clientesOrdenados.find(
        (cliente) => obterIdCliente(cliente) === clienteIdEfetivo,
      );
      return encontrado ? obterNomeCliente(encontrado) : '';
    }

    return user?.cliente_nome || user?.nome || '';
  }, [apuracao, clienteIdEfetivo, clientesOrdenados, isAdminEfficience, user]);

  const carregarClientes = useCallback(async () => {
    setIsLoadingClientes(true);
    setErroClientes('');

    try {
      const data = await listarClientes();
      setClientes(normalizarClientes(data));
    } catch (error) {
      // Sem conexão ou sessão expirada têm frase própria; o resto é a mesma frase,
      // sem o "Erro ao listar clientes" cru do backend.
      setErroClientes(
        !error?.response || error.response.status === 401
          ? descreverErroApuracao(error).mensagem
          : 'Não foi possível carregar a lista de clientes.',
      );
    } finally {
      setIsLoadingClientes(false);
    }
  }, []);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace('/');
    }
  }, [isAuthenticated, isLoading, router]);

  // A faixa de sucesso some sozinha; o cleanup também cobre o unmount.
  useEffect(() => {
    if (!mensagemSucesso) {
      return undefined;
    }

    const temporizador = setTimeout(() => setMensagemSucesso(''), 5000);
    return () => clearTimeout(temporizador);
  }, [mensagemSucesso]);

  // Esc fecha o modal de confirmação do recálculo (a menos que esteja recalculando).
  useEffect(() => {
    if (!showRecalcularModal) {
      return undefined;
    }

    function aoPressionarTecla(event) {
      if (event.key === 'Escape' && !isRecalculando) {
        setShowRecalcularModal(false);
      }
    }

    window.addEventListener('keydown', aoPressionarTecla);
    return () => window.removeEventListener('keydown', aoPressionarTecla);
  }, [showRecalcularModal, isRecalculando]);

  useEffect(() => {
    if (!isLoading && isAuthenticated && isAdminEfficience) {
      carregarClientes();
    }
  }, [carregarClientes, isAdminEfficience, isAuthenticated, isLoading]);

  // Perfil que só consulta (funcionario): sem "Calcular DAS", a tela abre sozinha a
  // apuração que já existe — leitura apenas (GET), nunca cria nada (FRONT-APUR-2).
  useEffect(() => {
    if (isLoading || !isAuthenticated || !user?.perfil || podeExecutar || !clienteIdEfetivo) {
      return undefined;
    }

    let cancelado = false;
    setLoading(true);
    setErro(null);

    buscarApuracaoExistente({ clienteId: clienteIdEfetivo, mes, ano })
      .then((resultado) => {
        if (cancelado) return;
        setApuracao(resultado);
        setConsultaSemResultado(!resultado);
        setValorEditado(resultado ? formatarValorInput(obterValorExibido(resultado)) : '');
      })
      .catch((error) => {
        if (cancelado) return;
        setErro(
          descreverErroApuracao(
            error,
            'Não foi possível consultar a apuração. Tente novamente; se o problema continuar, fale com o suporte.',
          ),
        );
      })
      .finally(() => {
        if (!cancelado) setLoading(false);
      });

    return () => {
      cancelado = true;
    };
  }, [ano, clienteIdEfetivo, isAuthenticated, isLoading, mes, podeExecutar, user?.perfil]);

  // Trocar cliente ou competência começa do zero: nada da apuração anterior
  // (resultado, avisos, erro do recálculo, modais) fica na tela.
  function limparCompetencia() {
    setApuracao(null);
    setMensagemSucesso('');
    setErro(null);
    setErroRecalcular(null);
    setShowRecalcularModal(false);
    setShowAprovarModal(false);
    setShowExcluirModal(false);
  }

  function handleSelecionarCliente(event) {
    setClienteId(event.target.value || null);
    limparCompetencia();
  }

  function handleSelecionarMes(event) {
    setMes(Number(event.target.value));
    limparCompetencia();
  }

  function handleSelecionarAno(event) {
    setAno(Number(event.target.value));
    limparCompetencia();
  }

  async function handleCalcular() {
    if (!clienteIdEfetivo || loading) {
      return;
    }

    setLoading(true);
    limparCompetencia();

    try {
      const buscarExistente = () =>
        buscarApuracaoExistente({ clienteId: clienteIdEfetivo, mes, ano });

      let resultado = await buscarExistente();

      if (!resultado) {
        try {
          resultado = await calcularApuracao({
            clienteId: clienteIdEfetivo,
            mes,
            ano,
            regime: REGIME_SIMPLES_NACIONAL,
          });
        } catch (error) {
          // Outra requisição pode ter criado a mesma competência entre o GET e
          // o POST. Nesse caso, abrimos o registro vencedor em vez de exibir 409.
          if (error?.response?.status !== 409) {
            throw error;
          }

          resultado = await buscarExistente();
          if (!resultado) throw error;
        }
      }

      setApuracao(resultado);
      setValorEditado(formatarValorInput(obterValorExibido(resultado)));
      setMotivo('');
      setErroEdicao('');
    } catch (error) {
      setErro(
        descreverErroApuracao(
          error,
          'Não foi possível calcular o DAS. Tente novamente; se o problema continuar, fale com o suporte.',
        ),
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleSalvarEdicao() {
    const novo = Number(valorEditado);
    const anterior = Number(obterValorExibido(apuracao));

    if (!Number.isFinite(novo) || novo < 0) {
      setErroEdicao(MENSAGEM_ERRO_EDICAO);
      return;
    }

    if (Math.round(novo * 100) / 100 !== novo) {
      setErroEdicao('Use no máximo duas casas decimais.');
      return;
    }

    if (novo === anterior) {
      setErroEdicao('Altere o valor antes de salvar uma nova edição.');
      return;
    }

    if (!motivo.trim()) {
      setErroEdicao(MENSAGEM_ERRO_EDICAO);
      return;
    }

    setIsSalvandoEdicao(true);
    setErroEdicao('');

    try {
      const atualizado = await editarApuracao(apuracao.id, {
        valor_editado: novo,
        motivo: motivo.trim(),
      });
      const resultadoCompleto = { ...apuracao, ...atualizado };
      setApuracao(resultadoCompleto);
      setValorEditado(formatarValorInput(obterValorExibido(resultadoCompleto)));
      setMotivo('');
    } catch (error) {
      setErroEdicao(obterMensagemErro(error, 'Não foi possível salvar a edição.'));
    } finally {
      setIsSalvandoEdicao(false);
    }
  }

  // Com edição manual no rascunho, recalcular a descarta — pede confirmação antes.
  function handleRecalcular() {
    if (!apuracao?.id || isRecalculando) {
      return;
    }

    if (apuracao.valor_editado != null) {
      setShowRecalcularModal(true);
      return;
    }

    executarRecalculo();
  }

  function handleFecharRecalcular() {
    if (isRecalculando) {
      return;
    }

    setShowRecalcularModal(false);
  }

  async function executarRecalculo() {
    if (!apuracao?.id || isRecalculando) {
      return;
    }

    const valorAntes = obterValorExibido(apuracao);
    const tinhaEdicao = apuracao.valor_editado != null;

    setIsRecalculando(true);
    setErroRecalcular(null);
    setMensagemSucesso('');

    try {
      const atualizado = await recalcularApuracao(apuracao.id);
      setApuracao(atualizado);
      setValorEditado(formatarValorInput(obterValorExibido(atualizado)));
      setMotivo('');
      setErroEdicao('');
      setShowRecalcularModal(false);
      setMensagemSucesso(
        `DAS recalculado: de ${formatarValor(valorAntes)} para ${formatarValor(obterValorExibido(atualizado))}.${
          tinhaEdicao ? ' A edição manual anterior foi descartada.' : ''
        }`,
      );
    } catch (error) {
      setShowRecalcularModal(false);
      const descricao = descreverErroApuracao(error, 'Não foi possível recalcular o DAS.');

      // 409 FOLHA_PENDENTE traz a pendência de agora (DAS-3): ela vai para o aviso
      // do resultado, que diz o que fazer, em vez de repetir o motivo numa faixa
      // vermelha (TELA-APUR).
      if (descricao.codigo === 'FOLHA_PENDENTE') {
        const corpo = error.response.data;
        setApuracao((anterior) => ({
          ...anterior,
          folha_status: 'pendente',
          bloqueio_folha: {
            erro: corpo.erro,
            motivo: corpo.motivo,
            mesesPendentes: Array.isArray(corpo.mesesPendentes) ? corpo.mesesPendentes : [],
          },
        }));
        setErroRecalcular({
          tom: 'ambar',
          mensagem: 'O DAS não foi recalculado: a folha de pagamento continua pendente. Veja o que falta no aviso abaixo.',
        });
      } else {
        setErroRecalcular({
          tom: 'vermelho',
          mensagem: descricao.titulo ? `${descricao.titulo}. ${descricao.mensagem}` : descricao.mensagem,
        });
      }
    } finally {
      setIsRecalculando(false);
    }
  }

  function handleAbrirAprovar() {
    setErroAprovar('');
    setCienteAprovacao(false);
    setShowAprovarModal(true);
  }

  function handleFecharAprovar() {
    if (isAprovando) {
      return;
    }

    setShowAprovarModal(false);
    setCienteAprovacao(false);
  }

  async function handleConfirmarAprovar() {
    if (!apuracao?.id) {
      return;
    }

    setIsAprovando(true);
    setErroAprovar('');

    try {
      const atualizado = await aprovarApuracao(apuracao.id);
      setApuracao((anterior) => ({ ...anterior, ...atualizado }));
      setShowAprovarModal(false);
      setCienteAprovacao(false);
    } catch (error) {
      setErroAprovar(obterMensagemErro(error, 'Não foi possível aprovar o DAS.'));
    } finally {
      setIsAprovando(false);
    }
  }

  function handleAbrirExcluir() {
    setErroExcluir('');
    setShowExcluirModal(true);
  }

  function handleFecharExcluir() {
    if (isExcluindo) {
      return;
    }

    setShowExcluirModal(false);
  }

  async function handleConfirmarExcluir() {
    if (!apuracao?.id) {
      return;
    }

    const competenciaExcluida = `${String(apuracao.periodo_mes ?? mes).padStart(2, '0')}/${apuracao.periodo_ano ?? ano}`;

    setIsExcluindo(true);
    setErroExcluir('');
    setMensagemSucesso('');

    try {
      await excluirApuracao(apuracao.id);
      // Zerar a apuração tira da tela o resultado, o card de edição e as ações:
      // a competência volta ao estado "nunca apurada" e Calcular DAS recomeça do zero.
      setShowExcluirModal(false);
      setApuracao(null);
      setMensagemSucesso(`Rascunho de ${competenciaExcluida} excluído.`);
    } catch (error) {
      setErroExcluir(obterMensagemErro(error, 'Não foi possível excluir o rascunho.'));
    } finally {
      setIsExcluindo(false);
    }
  }

  if (isLoading) {
    return (
      <p role="status" className="flex items-center gap-2 p-6 text-sm text-zinc-500">
        <Spinner />
        Carregando...
      </p>
    );
  }

  if (!isAuthenticated) {
    return null;
  }

  const aguardandoSelecaoCliente = isAdminEfficience && !clienteId;
  // Bloqueia o par mês+ano ainda em aberto antes de gastar uma ida ao backend
  // (#497) — ele recusaria com 422 COMPETENCIA_NAO_FECHADA de todo jeito.
  const competenciaEmAberto = ano * 12 + mes > ultimaFechada.ano * 12 + ultimaFechada.mes;
  const podeCalcular = Boolean(clienteIdEfetivo) && !loading && !competenciaEmAberto;
  const statusRascunho = apuracao?.status === 'rascunho';
  const statusAprovado = apuracao?.status === 'aprovado';
  const anexoEfetivo = apuracao?.anexo_efetivo || apuracao?.anexo;
  const anexoMigrado = Boolean(
    apuracao?.anexo_original && anexoEfetivo && apuracao.anexo_original !== anexoEfetivo,
  );
  // DAS provisório: fator_r sentinela sem folha12 — não mostrar "Fator R 0%"
  // nem liberar aprovação até o recálculo (#619 / review PR #633).
  const apuracaoProvisoriaSemFolha = apuracao?.fator_r != null && apuracao?.folha12 == null;
  // `bloqueio_folha` é o corpo do 409 FOLHA_PENDENTE que a aprovação devolveria
  // agora (DAS-3): vem também quando o DAS não é provisório (falha de envio do
  // agente, folha que mudou depois do cálculo). A tela trava o botão pela mesma
  // regra da API e mostra o motivo, em vez de deixar o contador levar o 409.
  const bloqueioFolha = statusRascunho ? apuracao?.bloqueio_folha ?? null : null;
  const aprovacaoBloqueada = apuracaoProvisoriaSemFolha || Boolean(bloqueioFolha);
  const orientacaoFolha = textoPendenciaFolha(bloqueioFolha);
  const mostrarFatorR =
    Boolean(apuracao) &&
    apuracao.fator_r !== null &&
    apuracao.fator_r !== undefined &&
    !apuracaoProvisoriaSemFolha;
  const dadosFolha = apuracao?.dados_folha || null;
  // Provisório reaberto cuja folha já está no sistema: o caminho é Recalcular
  // agora, não esperar a folha (TELA-APUR).
  const soFaltaRecalcular = pendenciaSoPedeRecalculo(bloqueioFolha, dadosFolha);
  // Chip FS12: gatear por fator_r != null (não por mostrarFatorR) para aparecer
  // também com folha pendente (#619 + #631 / BUG-APUR-11).
  const folhaStatusInfo =
    apuracao?.fator_r != null && apuracao?.folha_status
      ? descreverSeloFolha({
          folhaStatus: apuracao.folha_status,
          bloqueio: bloqueioFolha,
          soRecalcular: soFaltaRecalcular,
        })
      : null;
  const mesesEncontradosAgente = Number.isInteger(dadosFolha?.totalMesesEncontrados)
    ? dadosFolha.totalMesesEncontrados
    : null;
  const historicoEdicoes = Array.isArray(apuracao?.historico_edicoes) ? apuracao.historico_edicoes : [];
  const rbt12Mensal = Array.isArray(apuracao?.rbt12_mensal) ? apuracao.rbt12_mensal : [];
  const rbt12Proporcional = apuracao?.rbt12_metodo === 'proporcional_inicio_atividade';
  const mesTemReceita = (item) =>
    Number(item.receita_nfes) > 0 || Number(item.receita_historico) > 0;
  const mesesComDado = rbt12Mensal.filter(mesTemReceita).length;
  const janelaCheia = apuracao?.rbt12_metodo === 'janela_12_meses' && rbt12Mensal.length > 0;
  // O aviso de "sem data de início" só vale quando o cadastro está sem a data
  // (null). `undefined` é resposta de API antiga: sem certeza, sem aviso. Com
  // menos de 12 meses de dado, o DAS pode estar abaixo do devido se a empresa
  // for nova (BUG-APUR-08).
  const dataInicioAtividade = apuracao?.data_inicio_atividade;
  const semDataInicioComJanelaCurta = janelaCheia && dataInicioAtividade === null && mesesComDado < 12;
  // Com a data preenchida e a empresa já com 12 meses ou mais, mês sem receita
  // na janela é só mês zerado: entra como zero na RBT12 e o contador deve saber.
  const mesesSemReceita =
    janelaCheia && typeof dataInicioAtividade === 'string'
      ? rbt12Mensal.filter((item) => !mesTemReceita(item))
      : [];
  const subtituloComposicao = !rbt12Proporcional
    ? 'Receitas dos 12 meses anteriores usadas no cálculo da alíquota.'
    : apuracao.meses_atividade === 0
      ? 'Receita do 1º mês de atividade usada no cálculo da alíquota (RBT12 proporcional).'
      : `Receitas dos ${apuracao.meses_atividade} meses de atividade usadas no cálculo da alíquota (RBT12 proporcional).`;
  const notasConsideradas = Array.isArray(apuracao?.notas_fiscais?.consideradas)
    ? ordenarPorEmissao(apuracao.notas_fiscais.consideradas)
    : [];
  const notasExcluidas = Array.isArray(apuracao?.notas_fiscais?.excluidas)
    ? ordenarPorEmissao(apuracao.notas_fiscais.excluidas)
    : [];
  const competenciaLabel = `${MESES[mes - 1]?.label}/${ano}`;

  return (
    <>
      <main className="space-y-6 p-6">
        <header>
          <h1 className="text-2xl font-semibold text-zinc-900">Apuração Fiscal</h1>
          <p className="mt-1 text-sm text-zinc-500">
            Calcule, revise e aprove o DAS dos clientes no Simples Nacional.
          </p>
        </header>

        <section className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Filtros</p>

          <div className="mt-4 flex flex-wrap items-end gap-4">
            {isAdminEfficience ? (
              <label className="min-w-[220px] flex-1 space-y-2">
                <span className="text-sm font-medium text-zinc-700">Cliente</span>
                <select
                  value={clienteId || ''}
                  onChange={handleSelecionarCliente}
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

            <label className="min-w-[160px] space-y-2">
              <span className="text-sm font-medium text-zinc-700">Mês</span>
              <select
                value={mes}
                onChange={handleSelecionarMes}
                className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200"
              >
                {MESES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="min-w-[120px] space-y-2">
              <span className="text-sm font-medium text-zinc-700">Ano</span>
              <select
                value={ano}
                onChange={handleSelecionarAno}
                className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200"
              >
                {anosDisponiveis.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>

            {podeExecutar ? (
              <button
                type="button"
                onClick={handleCalcular}
                disabled={!podeCalcular}
                className="inline-flex items-center gap-2 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? <Spinner /> : null}
                {loading ? 'Calculando...' : 'Calcular DAS'}
              </button>
            ) : null}
          </div>

          {!podeExecutar ? (
            <p data-testid="aviso-somente-consulta" className="mt-3 text-sm text-zinc-600">
              Seu perfil só consulta apurações. Para calcular, editar ou aprovar o DAS, fale com um
              administrador do escritório.
            </p>
          ) : null}

          {competenciaEmAberto ? (
            <p className="mt-3 text-sm text-amber-700">
              {competenciaLabel} ainda não fechou. O DAS só pode ser apurado depois que o mês
              termina — antes disso a receita e a RBT12 do período ficariam incompletas. A última
              competência disponível é {MESES[ultimaFechada.mes - 1].label}/{ultimaFechada.ano}.
            </p>
          ) : null}
        </section>

        {mensagemSucesso ? (
          <p
            role="status"
            aria-live="polite"
            data-testid="mensagem-sucesso"
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-3 text-sm font-medium text-emerald-800 shadow-sm"
          >
            {mensagemSucesso}
          </p>
        ) : null}

        {erroClientes ? (
          <section
            role="alert"
            data-testid="erro-clientes"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-5 shadow-sm"
          >
            <p className="text-sm font-medium text-rose-800">{erroClientes}</p>
            <button
              type="button"
              onClick={carregarClientes}
              disabled={isLoadingClientes}
              className="rounded-md border border-rose-300 bg-white px-4 py-2 text-sm font-medium text-rose-800 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isLoadingClientes ? 'Carregando...' : 'Tentar de novo'}
            </button>
          </section>
        ) : null}

        {loading ? (
          <section
            role="status"
            data-testid="carregando-apuracao"
            className="flex items-center gap-3 rounded-xl border border-zinc-200 bg-white p-5 text-sm text-zinc-600 shadow-sm"
          >
            <Spinner />
            {podeExecutar
              ? `Calculando o DAS de ${competenciaLabel}...`
              : `Consultando a apuração de ${competenciaLabel}...`}
          </section>
        ) : null}

        {!podeExecutar && !loading && !apuracao && !erro && consultaSemResultado ? (
          <section
            data-testid="consulta-sem-apuracao"
            className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm"
          >
            <p className="text-sm text-zinc-700">
              Nenhuma apuração calculada para {competenciaLabel}.
            </p>
          </section>
        ) : null}

        {aguardandoSelecaoCliente && !apuracao && !erro && !erroClientes ? (
          <section className="rounded-xl border border-sky-200 bg-sky-50 p-5 shadow-sm">
            <p className="text-sm text-sky-900">Selecione um cliente para calcular o DAS.</p>
          </section>
        ) : null}

        {!aguardandoSelecaoCliente && erro ? <CartaoErroApuracao erro={erro} /> : null}

        {apuracao ? (
          <section className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
            <div className="mb-5 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-zinc-900">Resultado do cálculo</h2>
                <p className="mt-1 text-xs text-zinc-500">
                  {clienteSelecionadoNome} · {competenciaLabel}
                </p>
              </div>

              <div className="flex items-center gap-3">
                {statusAprovado ? (
                  <span className="whitespace-nowrap rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-700">
                    Aprovado
                  </span>
                ) : (
                  <span className="whitespace-nowrap rounded-full bg-zinc-200 px-3 py-1 text-xs font-semibold text-zinc-700">
                    Rascunho
                  </span>
                )}

                {statusRascunho && podeExecutar ? (
                  <button
                    type="button"
                    onClick={handleRecalcular}
                    disabled={isRecalculando}
                    className="inline-flex items-center gap-2 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isRecalculando ? <Spinner /> : null}
                    {isRecalculando ? 'Recalculando...' : 'Recalcular'}
                  </button>
                ) : null}
              </div>
            </div>

            {erroRecalcular ? (
              <p
                role="alert"
                data-testid="erro-recalcular"
                className={`mb-4 rounded-md border px-3 py-2 text-sm ${
                  erroRecalcular.tom === 'ambar'
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : 'border-rose-200 bg-rose-50 text-rose-700'
                }`}
              >
                {erroRecalcular.mensagem}
              </p>
            ) : null}

            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Regime</div>
                <div className="mt-1 text-sm font-semibold text-zinc-900">Simples Nacional</div>
              </div>

              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-zinc-400">
                  Anexo efetivo
                </div>
                <div className="mt-1 text-sm font-semibold text-zinc-900">
                  Anexo {anexoEfetivo || '-'}
                </div>
                {anexoMigrado ? (
                  <div className="mt-1 text-xs text-sky-700">
                    migrou do Anexo {apuracao.anexo_original} pelo Fator R
                  </div>
                ) : null}
              </div>

              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-zinc-400">RBT12</div>
                <div className="mt-1 font-mono text-sm font-semibold text-zinc-700">
                  {formatarValor(apuracao.rbt12 ?? apuracao.rbt12_usado)}
                </div>
              </div>

              {mostrarFatorR ? (
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-zinc-400">
                    Fator R
                  </div>
                  <div className="mt-1 font-mono text-sm font-semibold text-zinc-700">
                    {formatarPercentual(apuracao.fator_r)}
                  </div>
                  {apuracao.folha12 != null ? (
                    <div data-testid="folha12" className="mt-1 text-xs text-zinc-500">
                      Folha dos 12 meses (FS12): {formatarValor(apuracao.folha12)}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {folhaStatusInfo ? (
                <div data-testid="selo-folha">
                  <div className="text-xs font-semibold uppercase tracking-wide text-zinc-400">
                    Folha (FS12)
                  </div>
                  <div className="mt-1">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${folhaStatusInfo.className}`}
                    >
                      {folhaStatusInfo.label}
                    </span>
                  </div>
                  {folhaStatusInfo.nota ? (
                    <div className="mt-1 text-xs text-zinc-500">{folhaStatusInfo.nota}</div>
                  ) : null}
                  {mesesEncontradosAgente !== null ? (
                    <div className="mt-1 text-xs text-zinc-500">
                      O agente encontrou a folha de {mesesEncontradosAgente} dos 12 meses.
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="mt-5 grid grid-cols-2 gap-4 border-t border-zinc-100 pt-4 lg:grid-cols-5">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-zinc-400">
                  Receita da competência
                </div>
                <div className="mt-1 font-mono text-sm font-semibold text-zinc-700">
                  {formatarValor(apuracao.receita_mes)}
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-zinc-400">
                  Faixa de receita
                </div>
                <div className="mt-1 font-mono text-sm font-semibold text-zinc-700">
                  Até {formatarValor(apuracao.faixa_limite)}
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-zinc-400">
                  Alíquota nominal
                </div>
                <div className="mt-1 font-mono text-sm font-semibold text-zinc-700">
                  {formatarPercentualPreciso(apuracao.aliquota_nominal)}
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-zinc-400">
                  Parcela deduzida
                </div>
                <div className="mt-1 font-mono text-sm font-semibold text-zinc-700">
                  {formatarValor(apuracao.parcela_deduzir ?? apuracao.parcela_deduzida)}
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-zinc-400">
                  Alíquota efetiva
                </div>
                <div className="mt-1 font-mono text-sm font-semibold text-zinc-700">
                  {formatarPercentualPreciso(apuracao.aliquota_efetiva)}
                </div>
              </div>
            </div>

            <div
              className={`mt-5 flex flex-wrap items-baseline justify-between gap-3 rounded-xl border p-5 ${
                apuracaoProvisoriaSemFolha ? 'border-amber-300 bg-amber-50' : 'border-sky-200 bg-sky-50'
              }`}
            >
              <span
                className={`text-xs font-semibold ${
                  apuracaoProvisoriaSemFolha ? 'text-amber-900' : 'text-sky-800'
                }`}
              >
                Valor do DAS
                {apuracaoProvisoriaSemFolha ? (
                  <span
                    data-testid="selo-das-provisorio"
                    className="ml-2 rounded-full bg-amber-200 px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide text-amber-900"
                  >
                    Provisório
                  </span>
                ) : null}
              </span>
              <span
                className={`font-mono text-3xl font-semibold tracking-tight ${
                  apuracaoProvisoriaSemFolha ? 'text-amber-900' : 'text-sky-900'
                }`}
              >
                {formatarValor(obterValorExibido(apuracao))}
              </span>
            </div>

            {apuracaoProvisoriaSemFolha ? (
              <div
                role="status"
                data-testid="aviso-das-provisorio"
                className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
              >
                <p className="font-semibold">Este valor é provisório: não aprove nem pague.</p>
                {soFaltaRecalcular ? (
                  <>
                    <p className="mt-1">
                      Quando este DAS foi calculado, a folha de pagamento ainda não estava confirmada, então
                      o Fator R não pôde ser calculado. O sistema usou o pior caso, a tabela do Anexo V (a
                      mais alta).
                    </p>
                    <p className="mt-3 font-semibold">O que fazer</p>
                    <p className="mt-1">
                      A folha do período já está no sistema.{' '}
                      {podeExecutar ? (
                        <>
                          Clique em <strong>Recalcular</strong> para calcular o valor definitivo com o Fator
                          R (mês sem folha conta como zero).
                        </>
                      ) : (
                        'Um administrador do escritório precisa recalcular o DAS para chegar ao valor definitivo.'
                      )}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="mt-1">
                      A folha de pagamento dos 12 meses anteriores ainda não está confirmada, então o Fator
                      R não pôde ser calculado. O sistema usou o pior caso, a tabela do Anexo V (a mais
                      alta). Com a folha completa, o valor definitivo pode ser menor.
                    </p>
                    <p className="mt-3 font-semibold">O que fazer</p>
                    <p className="mt-1">{orientacaoFolha}</p>
                    <p className="mt-1">
                      {podeExecutar ? (
                        <>
                          Quando a folha estiver confirmada, clique em <strong>Recalcular</strong> para
                          refazer o DAS com o Fator R.
                        </>
                      ) : (
                        'Quando a folha estiver confirmada, um administrador do escritório recalcula o DAS.'
                      )}
                    </p>
                  </>
                )}
              </div>
            ) : bloqueioFolha ? (
              <div
                role="status"
                data-testid="aviso-pendencia-folha"
                className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
              >
                {soFaltaRecalcular ? (
                  <>
                    <p className="font-semibold">A folha de pagamento mudou depois deste cálculo.</p>
                    <p className="mt-1">
                      {podeExecutar ? (
                        <>
                          Clique em <strong>Recalcular</strong> para refazer o DAS com a folha atual. Até lá,
                          ele não pode ser aprovado.
                        </>
                      ) : (
                        'Um administrador do escritório precisa recalcular o DAS com a folha atual antes de aprová-lo.'
                      )}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="font-semibold">Folha de pagamento pendente: este DAS ainda não pode ser aprovado.</p>
                    <p className="mt-1">{orientacaoFolha}</p>
                  </>
                )}
              </div>
            ) : null}
          </section>
        ) : null}

        {/* No 1º mês de atividade a API devolve rbt12_mensal vazio: o aviso e o total continuam. */}
        {apuracao && (rbt12Mensal.length > 0 || rbt12Proporcional) ? (
          <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
            <header className="border-b border-zinc-100 px-6 py-4">
              <h2 className="text-base font-bold text-zinc-900">Composição da RBT12</h2>
              <p className="mt-1 text-xs text-zinc-500">
                {subtituloComposicao}
              </p>
            </header>

            {rbt12Proporcional ? (
              <div
                role="status"
                data-testid="aviso-rbt12-proporcional"
                className="border-b border-sky-200 bg-sky-50 px-6 py-3 text-xs text-sky-900"
              >
                {apuracao.meses_atividade === 0
                  ? 'RBT12 proporcional: 1º mês de atividade, receita do mês × 12 (Res. CGSN 140/2018, art. 22).'
                  : `RBT12 proporcional: média dos ${apuracao.meses_atividade} meses de atividade × 12 (Res. CGSN 140/2018, art. 22).`}
              </div>
            ) : null}

            {semDataInicioComJanelaCurta ? (
              <div
                role="status"
                data-testid="aviso-sem-data-inicio"
                className="border-b border-amber-200 bg-amber-50 px-6 py-3 text-xs text-amber-900"
              >
                Este cliente não tem data de início de atividade. Se a empresa tem menos de 13 meses, o
                DAS pode estar abaixo do devido — informe a data em Clientes.
              </div>
            ) : null}
            {mesesSemReceita.length > 0 ? (
              <div
                role="status"
                data-testid="aviso-meses-sem-receita"
                className="border-b border-sky-200 bg-sky-50 px-6 py-3 text-xs text-sky-900"
              >
                {mesesSemReceita.length === 1
                  ? '1 mês da janela sem receita'
                  : `${mesesSemReceita.length} meses da janela sem receita`}{' '}
                ({mesesSemReceita.map((item) => formatarReferencia(item)).join(', ')}): entram como zero na
                RBT12. Se a empresa teve receita nesses meses, lance as notas ou o histórico em Clientes.
              </div>
            ) : null}

            {apuracao.breakdown_desatualizado ? (
              <div
                role="alert"
                data-testid="aviso-breakdown-desatualizado"
                className="border-b border-amber-200 bg-amber-50 px-6 py-3 text-xs text-amber-900"
              >
                <p className="font-semibold">Composição desatualizada em relação ao valor apurado.</p>
                <p className="mt-1">
                  As linhas abaixo refletem os lançamentos atuais
                  ({formatarValor(apuracao.breakdown_divergencia?.rbt12_reconstruido)}), mas o RBT12 e o DAS
                  foram apurados com {formatarValor(apuracao.breakdown_divergencia?.rbt12_persistido)}. Alguma
                  NF-e da janela mudou depois do cálculo.
                </p>
              </div>
            ) : null}

            {/* Mobile: um cartão por competência, para Histórico e Total não ficarem
                atrás de rolagem lateral. A tabela segue igual de sm: em diante. */}
            <div className="divide-y divide-zinc-100 sm:hidden" data-testid="composicao-rbt12-cartoes">
              {rbt12Mensal.map((item) => (
                <dl key={item.referencia} className="px-4 py-3 text-sm">
                  <dt className="font-semibold text-zinc-800">{formatarReferencia(item)}</dt>
                  <dd className="mt-2 flex items-baseline justify-between gap-3">
                    <span className="text-xs text-zinc-500">NF-e</span>
                    <span className="font-mono text-zinc-600">{formatarValor(item.receita_nfes)}</span>
                  </dd>
                  <dd className="mt-1 flex items-baseline justify-between gap-3">
                    <span className="text-xs text-zinc-500">Histórico informado</span>
                    <span className="font-mono text-zinc-600">{formatarValor(item.receita_historico)}</span>
                  </dd>
                  <dd className="mt-1 flex items-baseline justify-between gap-3">
                    <span className="text-xs font-semibold text-zinc-500">Total</span>
                    <span className="font-mono font-semibold text-zinc-900">{formatarValor(item.total)}</span>
                  </dd>
                </dl>
              ))}
              <div className="flex items-baseline justify-between gap-3 bg-zinc-50 px-4 py-3">
                <span className="text-xs font-semibold uppercase text-zinc-500">RBT12</span>
                <span className="font-mono font-bold text-zinc-900">
                  {formatarValor(apuracao.rbt12 ?? apuracao.rbt12_usado)}
                </span>
              </div>
            </div>

            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500">
                  <tr>
                    <th className="px-6 py-3 font-semibold">Competência</th>
                    <th className="px-6 py-3 text-right font-semibold">NF-e</th>
                    <th className="px-6 py-3 text-right font-semibold">Histórico informado</th>
                    <th className="px-6 py-3 text-right font-semibold">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {rbt12Mensal.map((item) => (
                    <tr key={item.referencia}>
                      <td className="px-6 py-3 font-medium text-zinc-700">{formatarReferencia(item)}</td>
                      <td className="px-6 py-3 text-right font-mono text-zinc-600">
                        {formatarValor(item.receita_nfes)}
                      </td>
                      <td className="px-6 py-3 text-right font-mono text-zinc-600">
                        {formatarValor(item.receita_historico)}
                      </td>
                      <td className="px-6 py-3 text-right font-mono font-semibold text-zinc-900">
                        {formatarValor(item.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t border-zinc-200 bg-zinc-50">
                  <tr>
                    <td colSpan={3} className="px-6 py-3 text-right text-xs font-semibold uppercase text-zinc-500">
                      RBT12
                    </td>
                    <td className="px-6 py-3 text-right font-mono font-bold text-zinc-900">
                      {formatarValor(apuracao.rbt12 ?? apuracao.rbt12_usado)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
        ) : null}

        {apuracao ? (
          <section className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-bold text-zinc-900">Notas fiscais auditadas</h2>
            <p className="mt-1 text-xs text-zinc-500">
              Confira quais NF-e foram consideradas ou excluídas e o motivo.
            </p>

            <div className="mt-5 grid gap-6 lg:grid-cols-2">
              <div>
                <h3 className="text-sm font-semibold text-emerald-700">
                  Consideradas ({notasConsideradas.length})
                </h3>
                <div className="mt-2 divide-y divide-zinc-100 rounded-lg border border-zinc-200">
                  {notasConsideradas.length > 0 ? notasConsideradas.map((nota, index) => (
                    <div key={nota.id || nota.chave_nfe || index} className="p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-zinc-800">{identificarNota(nota)}</span>
                        <span className="font-mono font-semibold text-zinc-700">
                          {formatarValor(nota.valor_total)}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-zinc-500">
                        {formatarDataIso(nota.data_emissao) || 'Data não informada'} · {nota.motivo}
                      </p>
                    </div>
                  )) : (
                    <p className="p-3 text-sm text-zinc-500">Nenhuma NF-e de saída encontrada.</p>
                  )}
                </div>
              </div>

              <div>
                <h3 className="text-sm font-semibold text-rose-700">
                  Excluídas ({notasExcluidas.length})
                </h3>
                <div className="mt-2 divide-y divide-zinc-100 rounded-lg border border-zinc-200">
                  {notasExcluidas.length > 0 ? notasExcluidas.map((nota, index) => (
                    <div key={nota.id || nota.chave_nfe || index} className="p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-zinc-800">{identificarNota(nota)}</span>
                        <span className="font-mono font-semibold text-zinc-700">
                          {formatarValor(nota.valor_total)}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-zinc-500">
                        {formatarDataIso(nota.data_emissao) || 'Data não informada'} · {nota.motivo}
                      </p>
                    </div>
                  )) : (
                    <p className="p-3 text-sm text-zinc-500">Nenhuma NF-e foi excluída.</p>
                  )}
                </div>
              </div>
            </div>
          </section>
        ) : null}

        {apuracao && statusRascunho && podeExecutar ? (
          <section className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-bold text-zinc-900">Editar valor</h2>
            <p className="mt-1 text-xs text-zinc-500">
              Ajuste o valor do DAS caso discorde do cálculo automático.
            </p>

            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <label className="space-y-2">
                <span className="text-sm font-medium text-zinc-700">Valor final</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={valorEditado}
                  onChange={(event) => {
                    setValorEditado(event.target.value);
                    setErroEdicao('');
                  }}
                  disabled={isSalvandoEdicao}
                  className="w-full rounded-md border border-zinc-300 px-3 py-2 font-mono text-sm text-zinc-900 outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 disabled:cursor-not-allowed disabled:opacity-60"
                />
              </label>

              <label className="space-y-2 sm:col-span-2">
                <span className="text-sm font-medium text-zinc-700">Motivo da edição</span>
                <textarea
                  rows={1}
                  value={motivo}
                  onChange={(event) => {
                    setMotivo(event.target.value);
                    setErroEdicao('');
                  }}
                  disabled={isSalvandoEdicao}
                  placeholder="Obrigatório para registrar a alteração"
                  className="w-full resize-y rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 disabled:cursor-not-allowed disabled:opacity-60"
                />
              </label>
            </div>

            {erroEdicao ? (
              <p className="mt-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                {erroEdicao}
              </p>
            ) : null}

            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={handleSalvarEdicao}
                disabled={isSalvandoEdicao}
                className="inline-flex items-center gap-2 rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSalvandoEdicao ? <Spinner /> : null}
                {isSalvandoEdicao ? 'Salvando...' : 'Salvar edição'}
              </button>
            </div>
          </section>
        ) : null}

        {historicoEdicoes.length > 0 ? (
          <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
            <header className="border-b border-zinc-100 px-6 py-4">
              <h2 className="text-base font-bold text-zinc-900">Histórico de edições</h2>
            </header>

            <div className="divide-y divide-zinc-100">
              {historicoEdicoes.map((item, index) => (
                <div
                  key={`${item?.editado_em || item?.data || index}`}
                  className="flex flex-wrap items-center justify-between gap-4 px-6 py-3.5"
                >
                  <div className="flex items-center gap-2 font-mono text-sm text-zinc-700">
                    <span className="text-zinc-400 line-through">
                      {formatarValor(item?.valor_anterior)}
                    </span>
                    <span>→</span>
                    <span className="font-semibold text-zinc-900">
                      {formatarValor(item?.valor_novo)}
                    </span>
                  </div>
                  <div className="flex-1 text-sm text-zinc-600">
                    {/* O motivo do recálculo já começa com "Recálculo" (backend, #609). */}
                    {item?.tipo === 'recalculo' && !/^rec[aá]lculo/i.test(String(item?.motivo || '')) ? (
                      <span className="mr-1.5 font-medium text-zinc-800">Recálculo —</span>
                    ) : null}
                    {item?.motivo}
                  </div>
                  <div className="text-right text-xs text-zinc-500">
                    <div>{formatarDataHora(item?.editado_em || item?.data)}</div>
                    {item?.editado_por ? <div className="mt-0.5">por {item.editado_por}</div> : null}
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {apuracao ? (
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
            {statusAprovado ? (
              <p className="text-sm font-semibold text-emerald-700">
                Aprovado por {obterNomeAprovador(apuracao, user)} em {formatarDataHora(apuracao.aprovado_em)}
              </p>
            ) : podeExecutar && aprovacaoBloqueada ? (
              <p
                role="status"
                data-testid="aviso-aprovacao-bloqueada"
                className="min-w-0 flex-1 basis-64 text-sm text-amber-800"
              >
                <strong>Aprovação bloqueada.</strong>{' '}
                {apuracaoProvisoriaSemFolha
                  ? 'Enquanto o DAS for provisório ele não pode ser aprovado. Veja o que fazer no aviso do resultado.'
                  : 'A folha de pagamento está pendente. Veja o que fazer no aviso do resultado.'}
              </p>
            ) : podeExecutar ? (
              <p className="text-sm text-zinc-500">Revise os dados acima antes de aprovar este DAS.</p>
            ) : (
              <p className="text-sm text-zinc-500">
                Rascunho: a aprovação é feita por um administrador do escritório.
              </p>
            )}

            {/* DAS aprovado não tem mais ação: sem botão desabilitado sobrando (TELA-APUR). */}
            {podeExecutar && statusRascunho ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleAbrirExcluir}
                className="rounded-md border border-rose-200 bg-white px-5 py-2 text-sm font-medium text-rose-700 transition hover:bg-rose-50"
              >
                Excluir rascunho
              </button>

              <button
                type="button"
                onClick={handleAbrirAprovar}
                disabled={aprovacaoBloqueada}
                title={aprovacaoBloqueada ? 'Aprovação bloqueada: veja o motivo ao lado.' : undefined}
                className="rounded-md bg-zinc-900 px-5 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:bg-zinc-200 disabled:text-zinc-500 disabled:opacity-70"
              >
                Aprovar DAS
              </button>
            </div>
            ) : null}
          </section>
        ) : null}
      </main>

      {showAprovarModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4">
          <section className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-zinc-900">Confirmar aprovação</h2>
            <p className="mt-3 text-sm leading-relaxed text-zinc-700">
              Confirmar aprovação do DAS de <strong>{formatarValor(obterValorExibido(apuracao))}</strong>{' '}
              para <strong>{clienteSelecionadoNome}</strong> referente a{' '}
              <strong>{competenciaLabel}</strong>?
            </p>

            <dl
              data-testid="resumo-conferencia"
              className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 rounded-md border border-zinc-200 bg-zinc-50 p-3 text-sm"
            >
              <dt className="text-zinc-500">RBT12</dt>
              <dd className="text-right font-mono font-semibold text-zinc-900">
                {formatarValor(apuracao?.rbt12 ?? apuracao?.rbt12_usado)}
              </dd>
              <dt className="text-zinc-500">Anexo efetivo</dt>
              <dd className="text-right font-semibold text-zinc-900">{anexoEfetivo ? `Anexo ${anexoEfetivo}` : '-'}</dd>
              <dt className="text-zinc-500">Receita do mês</dt>
              <dd className="text-right font-mono font-semibold text-zinc-900">
                {formatarValor(apuracao?.receita_mes)}
              </dd>
              <dt className="text-zinc-500">Alíquota efetiva</dt>
              <dd className="text-right font-mono font-semibold text-zinc-900">
                {formatarPercentualPreciso(apuracao?.aliquota_efetiva)}
              </dd>
              <dt className="text-zinc-500">Valor do DAS</dt>
              <dd className="text-right font-mono font-semibold text-zinc-900">
                {formatarValor(obterValorExibido(apuracao))}
              </dd>
            </dl>

            <div className="mt-4 rounded-md border border-amber-300 bg-amber-50 p-3">
              <p className="text-sm leading-relaxed text-amber-900">
                O valor do DAS é calculado automaticamente a partir das notas fiscais e do cadastro do
                cliente. Confira RBT12, anexo e alíquota antes de aprovar. A aprovação é de
                responsabilidade do contador.
              </p>
              <label className="mt-3 flex items-center gap-2 text-sm font-medium text-amber-900">
                <input
                  type="checkbox"
                  checked={cienteAprovacao}
                  onChange={(event) => setCienteAprovacao(event.target.checked)}
                  disabled={isAprovando}
                  className="h-4 w-4 rounded border-amber-400"
                />
                Conferi os valores acima
              </label>
            </div>

            {erroAprovar ? (
              <p className="mt-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                {erroAprovar}
              </p>
            ) : null}

            <footer className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={handleFecharAprovar}
                disabled={isAprovando}
                className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Cancelar
              </button>

              <button
                type="button"
                onClick={handleConfirmarAprovar}
                disabled={isAprovando || !cienteAprovacao}
                className="inline-flex items-center gap-2 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isAprovando ? <Spinner /> : null}
                {isAprovando ? 'Aprovando...' : 'Confirmar aprovação'}
              </button>
            </footer>
          </section>
        </div>
      ) : null}

      {showRecalcularModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="titulo-recalcular"
            className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-6 shadow-xl"
          >
            <h2 id="titulo-recalcular" className="text-lg font-semibold text-zinc-900">
              Recalcular apuração
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-zinc-700">
              Este rascunho tem um valor editado manualmente ({formatarValor(apuracao?.valor_editado)}).
              Recalcular descarta a edição e usa o valor calculado. Continuar?
            </p>

            <footer className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                autoFocus
                onClick={handleFecharRecalcular}
                disabled={isRecalculando}
                className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Cancelar
              </button>

              <button
                type="button"
                onClick={executarRecalculo}
                disabled={isRecalculando}
                className="inline-flex items-center gap-2 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isRecalculando ? <Spinner /> : null}
                {isRecalculando ? 'Recalculando...' : 'Recalcular'}
              </button>
            </footer>
          </section>
        </div>
      ) : null}

      {showExcluirModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4">
          <section className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-zinc-900">Excluir rascunho</h2>
            <p className="mt-3 text-sm leading-relaxed text-zinc-700">
              Excluir o rascunho do DAS de <strong>{formatarValor(obterValorExibido(apuracao))}</strong>{' '}
              para <strong>{clienteSelecionadoNome}</strong> referente a{' '}
              <strong>{competenciaLabel}</strong>? O cálculo e o histórico de edições serão perdidos —
              esta ação não pode ser desfeita.
            </p>

            {erroExcluir ? (
              <p className="mt-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                {erroExcluir}
              </p>
            ) : null}

            <footer className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={handleFecharExcluir}
                disabled={isExcluindo}
                className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Cancelar
              </button>

              <button
                type="button"
                onClick={handleConfirmarExcluir}
                disabled={isExcluindo}
                className="inline-flex items-center gap-2 rounded-md bg-rose-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isExcluindo ? <Spinner /> : null}
                {isExcluindo ? 'Excluindo...' : 'Confirmar exclusão'}
              </button>
            </footer>
          </section>
        </div>
      ) : null}
    </>
  );
}
