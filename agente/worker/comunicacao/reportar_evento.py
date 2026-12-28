import comunicacao.api_client as client
from comunicacao.fila_eventos import (
    enfileirar_evento,
    enfileirar_recebimento,
    recusa_definitiva,
    reenviar_fila,
)

def reportar_recebimento(dados: dict):
    """DOC-PEND (#803): avisa o backend que um documento chegou. Sem resposta, vai para a fila."""
    try:
        client.post("/cobranca-documentos/recebimentos", dados, timeout=5,
                    addToHeaders={"x-licenca-token": client.LICENSE_TOKEN})
        reenviar_fila()
    except Exception as e:
        print(f"[reportar_recebimento] Falha ao avisar o recebimento: {e}")
        if not recusa_definitiva(e):
            enfileirar_recebimento(dados)


def reportar_evento(descricao: str, sucesso: bool):
    evento = {
        "cliente_id": client.CLIENTE_ID,
        "descricao": descricao,
        "sucesso": sucesso
    }
    try:
        client.post("/eventos", evento, timeout=5, addToHeaders={"x-licenca-token": client.LICENSE_TOKEN})
        reenviar_fila()  # aproveitou o sucesso — tenta esvaziar a fila
    except Exception as e:
        print(f"[reportar_evento] Falha ao reportar evento: {e}")
        enfileirar_evento(descricao, sucesso)
