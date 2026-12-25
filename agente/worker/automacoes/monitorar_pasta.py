from watchdog.observers import Observer
from watchdog.events import FileSystemEventHandler
from automacoes.mover_arquivo import mover_arquivo
from comunicacao.reportar_evento import reportar_evento
from core.configuracao import extrair_pastas, normalizar_regras
from automacoes.atestado import AtestadoError, EnvioAdiadoError
from automacoes.renomear_arquivo import renomear_arquivo
from automacoes.abertura_empresa import criar_estrutura_empresa
from automacoes.organizar_arquivo import organizar_arquivo
from automacoes.upload_folha import (
    eh_planilha_folha,
    enviar_planilha_folha,
    PlanilhaRejeitadaError,
)
from core.identificar_tipo import identificar_tipo_no_nome
from core.estrutura_pastas import PASTA_NAO_CLASSIFICADO
from core.ler_atestado import ja_arquivado, nome_para_log
from datetime import datetime

import threading
import time
import os


def _caminho_em_nao_classificado(caminho):
    """True se o path está sob (ou é) a pasta de quarentena NAO_CLASSIFICADO."""
    partes = os.path.normpath(caminho).split(os.sep)
    return any(p.casefold() == PASTA_NAO_CLASSIFICADO.casefold() for p in partes)


class MonitorPasta(FileSystemEventHandler):
    def __init__(self, controlador):
        self.controlador = controlador

    def on_created(self, event):
        if event.is_directory:
            return

        nome = os.path.basename(event.src_path)
        if nome == "desktop.ini":
            return

        # evita loop ao mover para NAO_CLASSIFICADO sob a pasta monitorada
        if _caminho_em_nao_classificado(event.src_path):
            return

        timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        print(f"\n[{timestamp}] Arquivo detectado em {os.path.dirname(event.src_path)}: {_nome_seguro(event.src_path)}")

        self.controlador.processar(event.src_path)


def _nome_seguro(caminho):
    return os.path.basename(nome_para_log(caminho))


_REENVIO_SEGUNDOS = 300
_reenvios = {}  # caminho → Timer (None sem monitor ativo)


def _reagendar_envio(caminho):
    """Repete em 5 min o arquivo que o backend não recebeu. True na primeira vez que ele falha."""
    primeira = caminho not in _reenvios
    anterior = _reenvios.setdefault(caminho, None)
    # Varredura no meio da espera não abre uma segunda sequência; o próprio timer, ao falhar, abre a próxima.
    agendado = anterior is not None and anterior.is_alive() and anterior is not threading.current_thread()
    controlador = obter_controlador()
    if controlador is not None and not agendado:
        timer = threading.Timer(_REENVIO_SEGUNDOS, controlador.processar, args=[caminho])
        timer.daemon = True
        timer.start()
        _reenvios[caminho] = timer
    return primeira


def _processar_arquivo(caminho, regras):
    nome = _nome_seguro(caminho)
    for regra in regras:
        if not regra.get("ativa"):
            continue
        pasta_origem = regra.get("pasta_origem")
        if not pasta_origem:
            continue
        if _arquivo_pertence_origem(caminho, pasta_origem):
            if _bate_condicao(caminho, regra.get("condicao")):
                acao = regra.get("acao")
                if acao == "organizar_arquivo" and ja_arquivado(caminho, regra.get("pasta_destino") or ""):
                    print("[monitor] Atestado já registrado e arquivado — ignorando")
                    return
                try:
                    if acao == "mover":
                        nome_final = mover_arquivo(caminho, regra)
                    elif acao == "renomear":
                        nome_final = renomear_arquivo(caminho)
                    elif acao == "organizar_arquivo":
                        nome_final = organizar_arquivo(caminho, regra)
                    elif acao == "abertura_empresa":
                        nome_final = criar_estrutura_empresa(regra)
                    elif acao == "upload_folha":
                        if not eh_planilha_folha(caminho):
                            print(
                                f"[monitor] Ignorando {nome}: upload_folha exige "
                                f".xlsx diretamente em Folha/YYYY-MM (não em subpastas)"
                            )
                            return
                        try:
                            mes, nome_final = enviar_planilha_folha(
                                caminho,
                                pasta_destino=regra.get("pasta_destino") or None,
                            )
                        except PlanilhaRejeitadaError as e:
                            destino = e.caminho_arquivado or caminho
                            print(f"[monitor] Planilha de folha rejeitada: {nome} — {e}")
                            reportar_evento(
                                f"Planilha {os.path.basename(destino)} rejeitada pelo servidor: {e}",
                                False,
                            )
                            return
                        print(f"[monitor] Planilha de folha enviada: {nome} (mês {mes}) → {nome_final}")
                        reportar_evento(
                            f"Planilha {os.path.basename(nome_final)} enviada para folha ({mes})",
                            True,
                        )
                        return
                    else:
                        print(f"[monitor] Ação desconhecida: {acao}")
                        return
                    _reenvios.pop(caminho, None)
                    if nome != os.path.basename(caminho) or nome_para_log(nome_final) != nome_final:
                        nome = f"atestado médico{os.path.splitext(caminho)[1]}"
                        nome_final = os.path.join(os.path.dirname(nome_final), nome)
                    print(f"[monitor] Arquivo {acao}: {nome} → {nome_final}")
                    reportar_evento(
                        f"Arquivo {nome_final} processado ({acao}) em {regra['pasta_origem']}",
                        True
                    )
                except EnvioAdiadoError as e:
                    print(f"[monitor] {e}. Nova tentativa em {_REENVIO_SEGUNDOS // 60} min.")
                    if _reagendar_envio(caminho):
                        reportar_evento(f"{e}. O agente vai tentar de novo.", False)
                except AtestadoError as e:
                    print(f"[monitor] {e}")
                    reportar_evento(str(e), False)
                except (RuntimeError, ValueError) as e:
                    print(f"[monitor] Falha ao processar: {nome} — {e}")
                    reportar_evento(f"Falha ao processar {nome}: {e}", False)
                return

    print(f"[monitor] Nenhuma regra casou para: {nome}")


def _arquivo_pertence_origem(caminho, pasta_origem):
    caminho = os.path.normcase(os.path.abspath(caminho))
    origem = os.path.normcase(os.path.abspath(pasta_origem))
    try:
        return os.path.commonpath([caminho, origem]) == origem
    except ValueError:
        return False


def _bate_condicao(caminho, condicao):
    # condicao pode ser string (legado) ou dict (novo formato JSONB)
    if not condicao:
        return True
    if isinstance(condicao, str):
        return _bate_condicao_legado(caminho, condicao)
    return _bate_condicao_estruturada(caminho, condicao)


def _bate_condicao_legado(caminho, condicao):
    if condicao.startswith("extensao="):
        ext = condicao.split("=")[1]
        return caminho.endswith(ext)
    return False


def _bate_condicao_estruturada(caminho, condicao):

    # tipo
    if condicao.get("tipo"):
        nome = os.path.basename(caminho)
        tipo_no_nome = identificar_tipo_no_nome(nome)
        if tipo_no_nome != condicao["tipo"].lower():
            return False

    # extensao
    if condicao.get("extensao"):
        if not caminho.endswith(f".{condicao['extensao']}"):
            return False

    # in_name
    if condicao.get("in_name"):
        nome = os.path.basename(caminho).lower()
        if condicao["in_name"].lower() not in nome:
            return False

    # tamanho
    if condicao.get("tamanho"):
        tamanho = os.path.getsize(caminho)
        if "min" in condicao["tamanho"] and tamanho < condicao["tamanho"]["min"]:
            return False
        if "max" in condicao["tamanho"] and tamanho > condicao["tamanho"]["max"]:
            return False

    # criado_em
    if condicao.get("criado_em"):
        criado = datetime.fromtimestamp(os.path.getctime(caminho))
        if "antes" in condicao["criado_em"] and criado > datetime.fromisoformat(condicao["criado_em"]["antes"]):
            return False
        if "depois" in condicao["criado_em"] and criado < datetime.fromisoformat(condicao["criado_em"]["depois"]):
            return False

    # recebido_em — usa mtime (data de modificação/recebimento)
    if condicao.get("recebido_em"):
        recebido = datetime.fromtimestamp(os.path.getmtime(caminho))
        if "antes" in condicao["recebido_em"] and recebido > datetime.fromisoformat(condicao["recebido_em"]["antes"]):
            return False
        if "depois" in condicao["recebido_em"] and recebido < datetime.fromisoformat(condicao["recebido_em"]["depois"]):
            return False

    return True


def _varredura_inicial(regras, pasta):
    pastas_origem = set(
        r["pasta_origem"] for r in regras
        if r.get("ativa") and r.get("pasta_origem")
    )
    for p in pastas_origem:
        print(f"[monitor] Varrendo arquivos existentes em: {p}")

    for raiz, dirs, arquivos in os.walk(pasta):
        # mesmo critério do on_created: não reprocessar quarentena (BUG-ORG-07 / #485)
        dirs[:] = [d for d in dirs if d.casefold() != PASTA_NAO_CLASSIFICADO.casefold()]
        if _caminho_em_nao_classificado(raiz):
            continue
        for nome in arquivos:
            if nome == "desktop.ini":
                continue
            caminho = os.path.join(raiz, nome)
            if not os.path.isfile(caminho):
                continue
            if _caminho_em_nao_classificado(caminho):
                continue
            print(f"[monitor] Arquivo encontrado na varredura: {_nome_seguro(caminho)}")
            _processar_arquivo(caminho, regras)


def _criar_pastas_regras(regras):
    pastas = set()
    for regra in regras:
        if regra.get("pasta_origem"):
            pastas.add(regra["pasta_origem"])
        if regra.get("pasta_destino"):
            pastas.add(regra["pasta_destino"])

    for pasta in pastas:
        try:
            if not os.path.exists(pasta):
                os.makedirs(pasta)
                print(f"[monitor] Pasta criada: {pasta}")
        except PermissionError:
            print(f"[monitor] Sem permissão para criar: {pasta}")
        except Exception as e:
            print(f"[monitor] Erro ao criar {pasta}: {e}")


def _pastas_para_monitorar(regras, pastas):
    """Resolve o conjunto de pastas a observar (inclui fallback PASTA_PADRAO)."""
    resultado = set()
    if pastas:
        for pasta in pastas:
            resultado.add(pasta)
    if not resultado:
        pasta_padrao = (os.getenv("PASTA_PADRAO") or "").strip()
        if pasta_padrao:
            resultado.add(pasta_padrao)
    resultado = {os.path.normcase(os.path.abspath(p)) for p in resultado}
    # Uma única observação por árvore evita eventos duplicados de raízes sobrepostas.
    return {p for p in resultado if not any(
        p != outra and _arquivo_pertence_origem(p, outra) for outra in resultado
    )}


class MonitorController:
    """Estado compartilhado do watchdog — hot-reload de regras sem restart."""

    def __init__(self, regras, pastas):
        self._lock = threading.RLock()
        self._process_lock = threading.RLock()
        self.regras = list(regras or [])
        self.pastas = set(pastas or [])
        self.observer = None

    def processar(self, caminho):
        with self._process_lock:
            if os.path.isfile(caminho):
                _processar_arquivo(caminho, self.regras)

    def aplicar_regras(self, regras_brutas):
        """Aplica regras novas: pastas, observer, fallback e revarredura."""
        regras = normalizar_regras(regras_brutas)
        with self._lock:
            with self._process_lock:
                self.regras = regras
            _criar_pastas_regras(regras)
            novas_pastas = _pastas_para_monitorar(regras, extrair_pastas(regras))

            if novas_pastas != self.pastas or self.observer is None:
                print("[monitor] Pastas monitoradas mudaram — reagendando observer")
                self._reagendar(novas_pastas)
                if self.pastas != novas_pastas:
                    raise RuntimeError("Nem todas as pastas foram registradas; atualização será repetida")
            else:
                with self._process_lock:
                    for pasta in self.pastas:
                        _varredura_inicial(self.regras, pasta)

            print(f"[monitor] Regras aplicadas ({len(self.regras)} regra(s))")

    def _reagendar(self, pastas):
        if self.observer is not None:
            # Não segura _process_lock durante join: o handler pode estar terminando.
            self.observer.stop()
            self.observer.join(timeout=5)
            if self.observer.is_alive():
                raise RuntimeError("Observer anterior ainda encerrando; atualização será repetida")

        self.pastas = set()
        self.observer = None

        if not pastas:
            print("[monitor] Nenhuma pasta disponível — agente idle (aguardando regras/pastas)")
            return

        observer = Observer()
        registradas = 0

        for pasta in pastas:
            if not os.path.exists(pasta):
                try:
                    os.makedirs(pasta)
                    print(f"[monitor] Pasta criada: {pasta}")
                except PermissionError:
                    print(f"[monitor] Sem permissão para criar: {pasta}")
                    continue
                except Exception as e:
                    print(f"[monitor] Erro ao criar pasta {pasta}: {e}")
                    continue

            try:
                handler = MonitorPasta(self)
                observer.schedule(handler, path=pasta, recursive=True)
                self.pastas.add(pasta)
                print(f"[monitor] Monitorando: {pasta}")

                subpastas = set(
                    r["pasta_origem"] for r in self.regras
                    if r.get("ativa") and r.get("pasta_origem") and
                    os.path.abspath(r["pasta_origem"]).startswith(os.path.abspath(pasta))
                )
                for sub in subpastas:
                    print(f"[monitor] ↳ {sub}")

                registradas += 1
            except PermissionError:
                print(f"[monitor] Sem permissão para acessar: {pasta}")
            except Exception as e:
                print(f"[monitor] Erro ao registrar pasta {pasta}: {e}")

        if registradas == 0:
            print("[monitor] Nenhuma pasta disponível — agente idle (aguardando regras/pastas)")
            return

        try:
            observer.start()
        except Exception:
            observer.stop()
            self.pastas = set()
            raise
        self.observer = observer
        # Observar antes de varrer evita perder arquivos criados durante a varredura.
        with self._process_lock:
            for pasta in self.pastas:
                _varredura_inicial(self.regras, pasta)

    def iniciar(self):
        with self._lock:
            pastas = _pastas_para_monitorar(self.regras, self.pastas)
            if pastas:
                self._reagendar(pastas)
            else:
                print("[monitor] Nenhuma pasta disponível — agente idle (aguardando regras/pastas)")

        try:
            while True:
                time.sleep(1)
        except KeyboardInterrupt:
            with self._lock:
                if self.observer is not None:
                    self.observer.stop()
                    self.observer.join()


_controlador_global = None
_controlador_lock = threading.Lock()


def obter_controlador():
    return _controlador_global


def aplicar_regras_no_monitor(regras_brutas):
    """Hot-reload chamado pelo poll de regras do agendador."""
    ctrl = obter_controlador()
    if ctrl is None:
        return False
    ctrl.aplicar_regras(regras_brutas)
    return True


def iniciar_monitoramento(regras, pastas):
    global _controlador_global
    with _controlador_lock:
        _controlador_global = MonitorController(regras, pastas or set())
    _controlador_global.iniciar()
