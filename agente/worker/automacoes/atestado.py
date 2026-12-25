"""Atestado médico (#799): reconhecer, registrar no backend como "a conferir" e arquivar na empresa."""

import contextlib
import os
import shutil
import time
from datetime import datetime

import comunicacao.api_client as client
from core.estrutura_pastas import PASTA_NAO_CLASSIFICADO, criar_estrutura_empresa_em
from core.extrair_texto import extrair_texto
from core.identificar_empresa import identificar_empresa
from core.identificar_tipo import identificar_tipo_no_nome
from core.ler_atestado import (
    EXTENSOES_ATESTADO, PASTA_ATESTADOS, em_pasta_atestados, eh_texto_atestado, ler_atestado, montar_nome, nome_de_atestado,
)

ESPERA_SEGUNDOS = 1
MAX_ESPERAS = 30


class AtestadoError(RuntimeError):
    """Mensagem sem nome de arquivo: pode ir para log e evento."""


class EnvioAdiadoError(AtestadoError):
    """O backend não recebeu; o arquivo ficou onde estava e o envio deve ser repetido."""


def _aguardar_copia_terminar(caminho):
    """O watchdog avisa quando o arquivo é criado, às vezes antes de a cópia acabar."""
    try:
        if time.time() - max(os.path.getmtime(caminho), os.path.getctime(caminho)) > MAX_ESPERAS:
            return
        tamanho = -1
        for _ in range(MAX_ESPERAS):
            atual = os.path.getsize(caminho)
            if atual and atual == tamanho:
                return
            tamanho = atual
            time.sleep(ESPERA_SEGUNDOS)
    except OSError as e:  # apagado ou renomeado durante a espera; sem isto a thread do watchdog morre
        raise RuntimeError(f"Arquivo indisponível ({type(e).__name__})") from e


def texto_se_atestado(caminho):
    """Texto do atestado ("" se ilegível), ou None quando o arquivo não é atestado."""
    nome = os.path.basename(caminho)
    if os.path.splitext(nome)[1].lower() not in EXTENSOES_ATESTADO:
        return None

    # Medida provisória até a rede neural reconhecer atestado: o que a pessoa põe numa pasta
    # "Atestados" é atestado, mesmo sem OCR e com qualquer nome.
    certo = em_pasta_atestados(caminho) or nome_de_atestado(nome)
    # Outro tipo no nome basta para não abrir o arquivo; "declaracao" é nome comum de atestado.
    if not certo and identificar_tipo_no_nome(nome) not in (None, "atestado", "declaracao"):
        return None

    _aguardar_copia_terminar(caminho)
    texto = extrair_texto(caminho)
    return texto if certo or eh_texto_atestado(texto) else None


def _empresa_pela_pasta(caminho, pasta_base):
    """Empresa quando o arquivo já está em pasta_base/<Empresa>/...; None fora disso."""
    try:
        relativo = os.path.relpath(os.path.abspath(caminho), os.path.abspath(pasta_base))
    except ValueError:  # outra unidade no Windows
        return None
    partes = relativo.split(os.sep)
    if len(partes) < 2 or partes[0] in (os.pardir, PASTA_ATESTADOS, PASTA_NAO_CLASSIFICADO):
        return None
    return partes[0]


def _mover(origem, pasta_destino, nome):
    destino = os.path.join(pasta_destino, nome)
    if os.path.exists(destino):
        base, ext = os.path.splitext(nome)
        destino = os.path.join(pasta_destino, f"{base}_{datetime.now():%Y-%m-%dT%H-%M-%S-%f}{ext}")
    try:
        os.makedirs(pasta_destino, exist_ok=True)
        shutil.move(origem, destino)
    except OSError as e:
        # Arquivo aberto em outro programa: o move copia, não consegue apagar e deixaria uma cópia por tentativa.
        if os.path.exists(origem) and os.path.exists(destino):
            with contextlib.suppress(OSError):
                os.remove(destino)
        # O registro já existe; na próxima tentativa o backend devolve o mesmo e só falta mover.
        raise EnvioAdiadoError(f"Atestado registrado, mas o arquivo não pôde ser movido ({type(e).__name__})") from e
    return destino


def processar_atestado(caminho, regra, texto):
    """Registra ANTES de mover: arquivo já arquivado é sinal de atestado registrado."""
    pasta_base = regra["pasta_destino"]
    quarentena = os.path.join(regra.get("pasta_origem") or os.path.dirname(caminho), PASTA_NAO_CLASSIFICADO)

    condicao = regra.get("condicao")
    empresa_propria = condicao.get("empresa_propria") if isinstance(condicao, dict) else None

    leitura = ler_atestado(texto)
    empresa = _empresa_pela_pasta(caminho, pasta_base) or identificar_empresa(
        caminho, pasta_base, empresa_propria=empresa_propria,
    )
    if not empresa:
        leitura["incertezas"].append("empresa")
    nome = montar_nome(leitura, os.path.splitext(caminho)[1])

    try:
        client.postFile(
            "/atestados/agente",
            caminho,
            campos={
                "arquivo_nome": nome,
                "empresa_pasta": empresa,
                "nome": leitura["nome"],
                "cpf": leitura["cpf"],
                "data_inicio": leitura["data_inicio"],
                "dias": leitura["dias"],
                "incertezas": ",".join(leitura["incertezas"]),
            },
            timeout=60,
            addToHeaders={"x-licenca-token": client.LICENSE_TOKEN},
            campo_arquivo="arquivo",
            nome_arquivo=nome,
            mime="application/octet-stream",  # o backend confere o conteúdo
        )
    except client.ApiError as e:
        if e.status_code != 400:
            raise EnvioAdiadoError(f"Atestado não registrado (erro {e.status_code})") from e
        # Recusado (formato ou tamanho): repetir não resolve.
        _mover(caminho, quarentena, nome)
        raise AtestadoError(f"Atestado recusado pelo servidor e movido para {PASTA_NAO_CLASSIFICADO}: {e}") from e
    except RuntimeError as e:
        raise EnvioAdiadoError("Atestado não registrado: sem conexão com o servidor") from e

    if not empresa:
        print(f"[atestado] Registrado sem empresa identificada — enviando para {PASTA_NAO_CLASSIFICADO}")
        return _mover(caminho, quarentena, nome)

    pasta_empresa = os.path.join(pasta_base, empresa)
    criar_estrutura_empresa_em(pasta_empresa)
    print(f"[atestado] Registrado para conferência e arquivado em {empresa}/{PASTA_ATESTADOS}")
    return _mover(caminho, os.path.join(pasta_empresa, PASTA_ATESTADOS), nome)
