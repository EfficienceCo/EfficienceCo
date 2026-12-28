import json
import os
import threading
from datetime import datetime
from pathlib import Path

FILA_PATH = os.getenv("PASTA_FILA", str(Path.home() / ".config" / "efficience" / "fila_eventos.json"))
INTERVALO_RETRY_MINUTOS = 30

_lock = threading.Lock()

def _ler_fila():
    try:
        with open(FILA_PATH, "r") as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return []

def _salvar_fila(fila):
    os.makedirs(os.path.dirname(FILA_PATH), exist_ok=True)
    with open(FILA_PATH, "w") as f:
        json.dump(fila, f, indent=2)

def enfileirar_evento(descricao, sucesso):
    with _lock:
        fila = _ler_fila()
        fila.append({
            "descricao": descricao,
            "sucesso": sucesso,
            "timestamp_original": datetime.now().isoformat()
        })
        _salvar_fila(fila)
        print(f"[fila] Evento salvo na fila ({len(fila)} pendente(s))")

def enfileirar_recebimento(dados):
    """DOC-PEND (#803): aviso de documento recebido que o backend ainda não confirmou."""
    with _lock:
        fila = _ler_fila()
        fila.append({"recebimento": dados, "timestamp_original": datetime.now().isoformat()})
        _salvar_fila(fila)
        print(f"[fila] Recebimento salvo na fila ({len(fila)} pendente(s))")


def recusa_definitiva(erro):
    """4xx que repetir não resolve. Licença (401), tempo esgotado e excesso de pedidos voltam a tentar,
    e 404 também: é o backend que ainda não tem a rota (ela nunca responde 404 pelo conteúdo)."""
    status = getattr(erro, "status_code", 0)
    return 400 <= status < 500 and status not in (401, 404, 408, 429)


def reenviar_fila():
    import comunicacao.api_client as client

    with _lock:
        fila = _ler_fila()
        if not fila:
            return
        _salvar_fila([])  # ← limpa a fila antes de começar — novos eventos chegam numa fila limpa

    print(f"[fila] Tentando reenviar {len(fila)} evento(s)...")
    pendentes = []

    for evento in fila:
        try:
            if "recebimento" in evento:
                client.post(
                    "/cobranca-documentos/recebimentos",
                    evento["recebimento"],
                    timeout=5,
                    addToHeaders={"x-licenca-token": client.LICENSE_TOKEN},
                )
                continue
            client.post(
                "/eventos",
                {
                    "cliente_id": client.CLIENTE_ID,
                    "descricao": evento["descricao"],
                    "sucesso": evento["sucesso"]
                },
                timeout=5,
                addToHeaders={"x-licenca-token": client.LICENSE_TOKEN}
            )
        except Exception as e:
            if "recebimento" in evento and recusa_definitiva(e):
                print(f"[fila] Recebimento recusado pelo servidor, descartado: {e}")
                continue
            pendentes.append(evento)

    with _lock:
        novos = _ler_fila()  # ← agora só tem eventos que chegaram DURANTE o reenvio
        _salvar_fila(pendentes + novos)

    reenviados = len(fila) - len(pendentes)
    if reenviados:
        print(f"[fila] {reenviados} evento(s) reenviado(s), {len(pendentes + novos)} ainda pendente(s)")
        