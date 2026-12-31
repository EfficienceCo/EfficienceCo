'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../../../context/AuthContext';
import { atualizarCliente, listarClientes } from '../../../../services/clientes.service';
import {
  aprovarEventoEsocial,
  baixarXmlEventoEsocial,
  buscarEventoEsocial,
  criarEventoEsocial,
  listarEventosEsocial,
  listarFuncionarios,
} from '../../../../services/esocial.service';
import { CATALOGO_ESOCIAL } from '../../../../lib/esocial-catalogo';
import { obterMensagemErro } from '../../../../lib/erros';
import { normalizarLista, obterIdCliente, obterNomeCliente } from '../../../../lib/respostas';
import { EVENTOS_COM_FORMULARIO } from './eventos';
import PassoFormulario from './PassoFormulario';
import PassoRevisao from './PassoRevisao';
import PassoSelecionarEvento from './PassoSelecionarEvento';

const PERFIL_ADMIN_EFFICIENCE = 'admin_efficience';
const TIPO_REFERENCIA = 'S-2200';

function obterCodigoErro(error) {
  return error?.response?.data?.codigo || null;
}

function obterCamposFaltando(error) {
  const campos = error?.response?.data?.camposFaltando;
  return Array.isArray(campos) ? campos : [];
}

export default function EsocialPage() {
  const router = useRouter();
  const { isAuthenticated, isLoading, user } = useAuth();
  const isAdminEfficience = user?.perfil === PERFIL_ADMIN_EFFICIENCE;

  const [clientes, setClientes] = useState([]);
  const [isLoadingClientes, setIsLoadingClientes] = useState(false);
  const [erroClientes, setErroClientes] = useState('');
  const [clienteId, setClienteId] = useState(null);
  const clienteIdEfetivo = isAdminEfficience ? clienteId : user?.cliente_id || null;

  const [passo, setPasso] = useState(1);
  const [tipoEvento, setTipoEvento] = useState(TIPO_REFERENCIA);
  const [funcionarioId, setFuncionarioId] = useState('');
  const [funcionarios, setFuncionarios] = useState([]);
  const [erroFuncionarios, setErroFuncionarios] = useState('');

  const [form, setForm] = useState(EVENTOS_COM_FORMULARIO[TIPO_REFERENCIA].formInicial);
  const [tentouRevisar, setTentouRevisar] = useState(false);

  const [historico, setHistorico] = useState([]);
  const [isLoadingHistorico, setIsLoadingHistorico] = useState(false);
  const [erroHistorico, setErroHistorico] = useState('');

  const [eventoAtual, setEventoAtual] = useState(null);
  const [erroSubmit, setErroSubmit] = useState(null);
  const [isConfigurandoEsocial, setIsConfigurandoEsocial] = useState(false);
  const [isSubmetendo, setIsSubmetendo] = useState(false);
  const [isAprovando, setIsAprovando] = useState(false);
  const [erroAprovar, setErroAprovar] = useState('');
  const [avisoAprovacao, setAvisoAprovacao] = useState('');
  const [isBaixando, setIsBaixando] = useState(false);
  const [erroDownload, setErroDownload] = useState('');

  const metaEvento = CATALOGO_ESOCIAL[tipoEvento];
  const exigeFuncionario = Boolean(metaEvento?.requerFuncionario);
  const geradorDisponivel = Boolean(metaEvento?.geradorDisponivel);

  const { titulo, validarFormulario, montarPayload, Formulario } = EVENTOS_COM_FORMULARIO[TIPO_REFERENCIA];
  const errosValidacao = useMemo(() => validarFormulario(form), [form, validarFormulario]);
  const formValido = Object.keys(errosValidacao).length === 0;

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace('/');
    }
  }, [isAuthenticated, isLoading, router]);

  const carregarClientes = useCallback(async () => {
    setIsLoadingClientes(true);
    setErroClientes('');
    try {
      const data = await listarClientes();
      setClientes(normalizarLista(data, 'clientes'));
    } catch (error) {
      setErroClientes(obterMensagemErro(error, 'Não foi possível carregar os clientes.'));
    } finally {
      setIsLoadingClientes(false);
    }
  }, []);

  useEffect(() => {
    if (!isLoading && isAuthenticated && isAdminEfficience) {
      carregarClientes();
    }
  }, [carregarClientes, isAdminEfficience, isAuthenticated, isLoading]);

  const carregarHistorico = useCallback(async () => {
    if (!clienteIdEfetivo) {
      setHistorico([]);
      return;
    }
    setIsLoadingHistorico(true);
    setErroHistorico('');
    try {
      const data = await listarEventosEsocial({ clienteId: clienteIdEfetivo });
      setHistorico(normalizarLista(data));
    } catch (error) {
      setErroHistorico(obterMensagemErro(error, 'Não foi possível carregar o histórico.'));
    } finally {
      setIsLoadingHistorico(false);
    }
  }, [clienteIdEfetivo]);

  useEffect(() => {
    carregarHistorico();
  }, [carregarHistorico]);

  // Funcionários só são necessários para eventos que exigem (S-2200 não exige).
  useEffect(() => {
    if (!clienteIdEfetivo || !exigeFuncionario) {
      setFuncionarios([]);
      setErroFuncionarios('');
      return;
    }
    let ativo = true;
    (async () => {
      try {
        const data = await listarFuncionarios({ clienteId: clienteIdEfetivo });
        if (ativo) setFuncionarios(normalizarLista(data));
      } catch (error) {
        if (ativo) {
          setFuncionarios([]);
          setErroFuncionarios(
            obterMensagemErro(error, 'Cadastro de funcionários ainda não disponível (ES-5).'),
          );
        }
      }
    })();
    return () => {
      ativo = false;
    };
  }, [clienteIdEfetivo, exigeFuncionario]);

  // -- navegação do wizard --------------------------------------------
  function irParaFormulario() {
    setErroSubmit(null);
    setPasso(2);
  }

  async function handleRevisar() {
    setTentouRevisar(true);
    if (!formValido) return;
    setErroSubmit(null);
    setIsSubmetendo(true);
    try {
      const evento = await criarEventoEsocial({
        clienteId: clienteIdEfetivo,
        funcionarioId: exigeFuncionario ? funcionarioId || undefined : undefined,
        tipoEvento,
        dadosFormulario: montarPayload(form),
      });
      setEventoAtual(evento);
      setAvisoAprovacao('');
      setErroAprovar('');
      setErroDownload('');
      setPasso(3);
      carregarHistorico();
    } catch (error) {
      setErroSubmit({
        codigo: obterCodigoErro(error),
        mensagem: obterMensagemErro(error, 'Não foi possível gerar o rascunho do evento.'),
        camposFaltando: obterCamposFaltando(error),
      });
    } finally {
      setIsSubmetendo(false);
    }
  }

  // Atalho pro admin resolver o bloqueio ESOCIAL_NAO_CONFIGURADO sem sair do
  // wizard: liga a flag (mesmo PATCH da tela admin/clientes) e refaz a
  // criação do rascunho que acabou de falhar.
  async function handleConfirmarEsocialConfigurado() {
    if (!clienteIdEfetivo) return;
    setIsConfigurandoEsocial(true);
    try {
      await atualizarCliente(clienteIdEfetivo, { esocial_configurado: true });
      setClientes((prev) =>
        prev.map((c) =>
          c.id === clienteIdEfetivo ? { ...c, esocial_configurado: true } : c,
        ),
      );
      await handleRevisar();
    } catch (error) {
      setErroSubmit({
        codigo: obterCodigoErro(error),
        mensagem: obterMensagemErro(error, 'Não foi possível marcar o eSocial como configurado.'),
        camposFaltando: [],
      });
    } finally {
      setIsConfigurandoEsocial(false);
    }
  }

  async function handleAprovar() {
    if (!eventoAtual?.id) return;
    setIsAprovando(true);
    setErroAprovar('');
    try {
      const atualizado = await aprovarEventoEsocial(eventoAtual.id);
      setEventoAtual((anterior) => ({ ...anterior, ...atualizado }));
      setAvisoAprovacao(atualizado?.aviso || '');
      setPasso('pos-aprovacao');
      carregarHistorico();
    } catch (error) {
      setErroAprovar(obterMensagemErro(error, 'Não foi possível aprovar o evento.'));
    } finally {
      setIsAprovando(false);
    }
  }

  async function handleBaixar() {
    if (!eventoAtual?.id) return;
    setIsBaixando(true);
    setErroDownload('');
    try {
      const { blob } = await baixarXmlEventoEsocial(eventoAtual.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${eventoAtual.tipo_evento || tipoEvento}-${eventoAtual.id}.xml`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Deixa o navegador iniciar o download antes de invalidar o blob.
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (error) {
      setErroDownload(obterMensagemErro(error, 'Não foi possível baixar o XML.'));
    } finally {
      setIsBaixando(false);
    }
  }

  async function abrirEventoDoHistorico(evento) {
    setErroSubmit(null);
    setErroAprovar('');
    setErroDownload('');
    try {
      const detalhe = await buscarEventoEsocial(evento.id);
      setEventoAtual(detalhe);
      setTipoEvento(detalhe.tipo_evento || evento.tipo_evento || TIPO_REFERENCIA);
      setAvisoAprovacao('');
      setPasso(detalhe.status === 'rascunho' ? 3 : 'pos-aprovacao');
    } catch (error) {
      setErroHistorico(obterMensagemErro(error, 'Não foi possível abrir o evento.'));
    }
  }

  function reiniciarWizard() {
    setForm(EVENTOS_COM_FORMULARIO[TIPO_REFERENCIA].formInicial());
    setTentouRevisar(false);
    setTipoEvento(TIPO_REFERENCIA);
    setFuncionarioId('');
    setEventoAtual(null);
    setErroSubmit(null);
    setErroAprovar('');
    setErroDownload('');
    setAvisoAprovacao('');
    setPasso(1);
  }

  if (isLoading) return <p className="p-6">Carregando...</p>;
  if (!isAuthenticated) return null;

  const aguardandoCliente = isAdminEfficience && !clienteIdEfetivo;
  const xmlDoEvento = eventoAtual?.xml_gerado || '';
  const jaAprovado =
    eventoAtual && eventoAtual.status && eventoAtual.status !== 'rascunho';

  return (
    <main className="space-y-6 p-6">
      <header>
        <h1 className="text-2xl font-semibold text-zinc-900">eSocial</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Gere, revise e aprove os eventos do eSocial. A aprovação humana é obrigatória antes de
          qualquer download ou transmissão.
        </p>
      </header>

      {/* Passos */}
      <ol className="flex flex-wrap gap-2 text-xs font-medium">
        {[
          { n: 1, label: '1. Selecionar evento' },
          { n: 2, label: '2. Preencher formulário' },
          { n: 3, label: '3. Revisão e aprovação' },
        ].map((item) => {
          const ativo =
            passo === item.n || (item.n === 3 && passo === 'pos-aprovacao');
          return (
            <li
              key={item.n}
              className={`rounded-full px-3 py-1 ring-1 ${
                ativo
                  ? 'bg-zinc-900 text-white ring-zinc-900'
                  : 'bg-white text-zinc-500 ring-zinc-200'
              }`}
            >
              {item.label}
            </li>
          );
        })}
      </ol>

      {/* Seletor de cliente (admin_efficience) */}
      {isAdminEfficience ? (
        <section className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <label className="min-w-[240px] max-w-md space-y-2">
            <span className="text-sm font-medium text-zinc-700">Cliente</span>
            <select
              value={clienteId || ''}
              onChange={(evento) => {
                setClienteId(evento.target.value || null);
                reiniciarWizard();
              }}
              disabled={isLoadingClientes || Boolean(erroClientes)}
              className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <option value="">
                {isLoadingClientes ? 'Carregando clientes...' : 'Selecione um cliente'}
              </option>
              {[...clientes]
                .sort((a, b) => obterNomeCliente(a).localeCompare(obterNomeCliente(b), 'pt-BR'))
                .map((cliente) => {
                  const id = obterIdCliente(cliente);
                  return (
                    <option key={id} value={id}>
                      {obterNomeCliente(cliente)}
                    </option>
                  );
                })}
            </select>
          </label>
          {erroClientes ? <p className="mt-2 text-sm text-rose-700">{erroClientes}</p> : null}
        </section>
      ) : null}

      {aguardandoCliente ? (
        <section className="rounded-xl border border-sky-200 bg-sky-50 p-5 shadow-sm">
          <p className="text-sm text-sky-900">Selecione um cliente para começar.</p>
        </section>
      ) : (
        <>
          {passo === 1 ? (
            <PassoSelecionarEvento
              tipoEvento={tipoEvento}
              onSelecionar={setTipoEvento}
              exigeFuncionario={exigeFuncionario}
              geradorDisponivel={geradorDisponivel}
              funcionarios={funcionarios}
              funcionarioId={funcionarioId}
              onSelecionarFuncionario={setFuncionarioId}
              erroFuncionarios={erroFuncionarios}
              onAvancar={irParaFormulario}
              historico={historico}
              isLoadingHistorico={isLoadingHistorico}
              erroHistorico={erroHistorico}
              onAbrirEvento={abrirEventoDoHistorico}
            />
          ) : null}

          {passo === 2 ? (
            <PassoFormulario
              titulo={titulo}
              erros={errosValidacao}
              mostrarErros={tentouRevisar}
              onVoltar={() => setPasso(1)}
              onRevisar={handleRevisar}
              isSubmetendo={isSubmetendo}
              erroSubmit={erroSubmit}
              isAdminEfficience={isAdminEfficience}
              onConfirmarEsocialConfigurado={handleConfirmarEsocialConfigurado}
              isConfigurandoEsocial={isConfigurandoEsocial}
            >
              <Formulario form={form} setForm={setForm} />
            </PassoFormulario>
          ) : null}

          {(passo === 3 || passo === 'pos-aprovacao') && eventoAtual ? (
            <PassoRevisao
              evento={eventoAtual}
              xml={xmlDoEvento}
              jaAprovado={jaAprovado}
              posAprovacao={passo === 'pos-aprovacao'}
              onAprovar={handleAprovar}
              isAprovando={isAprovando}
              erroAprovar={erroAprovar}
              avisoAprovacao={avisoAprovacao}
              onBaixar={handleBaixar}
              isBaixando={isBaixando}
              erroDownload={erroDownload}
              onNovoEvento={reiniciarWizard}
            />
          ) : null}
        </>
      )}
    </main>
  );
}
