"""Contrato de pastas compartilhado entre abertura_empresa e organizar_arquivo."""

from datetime import datetime
import os

SUBPASTAS = [
    "Documentos",
    "Contratos",
    "Requerimentos",
    "Comprovantes",
    "Correspondencias",
    "Folha",
    "Notas Fiscais",
    "Declaracoes",
    "Atestados",
]

TIPO_PARA_SUBPASTA = {
    "cartao_cnpj": "Documentos",
    "contrato_social": "Contratos",
    "extrato_bancario": "Comprovantes",
    "holerite": "Folha",
    "folha_pagamento": "Folha",
    "nota_fiscal": "Notas Fiscais",
    "nf": "Notas Fiscais",
    "declaracao": "Declaracoes",
    "recibo": "Declaracoes",
}

SUBPASTAS_COM_MES = frozenset({"Folha", "Declaracoes", "Notas Fiscais", "Comprovantes"})

PASTA_NAO_CLASSIFICADO = "NAO_CLASSIFICADO"

# Destino canônico de empresas em abertura (#490): {PASTA_BASE}/CLIENTES/EM_ABERTURA/{empresa}.
# Ao obter o CNPJ a pasta migra para CLIENTES/ATIVO (fora do escopo da #490).
PASTA_CLIENTES = "CLIENTES"
PASTA_EM_ABERTURA = "EM_ABERTURA"


def pasta_empresa_em_abertura(pasta_base, nome_empresa):
    return os.path.join(pasta_base, PASTA_CLIENTES, PASTA_EM_ABERTURA, nome_empresa)


def criar_estrutura_empresa_em(pasta_empresa):
    """Cria as subpastas canônicas sob pasta_empresa. Retorna as que foram criadas."""
    criadas = []
    for subpasta in SUBPASTAS:
        caminho = os.path.join(pasta_empresa, subpasta)
        if not os.path.exists(caminho):
            os.makedirs(caminho)
            criadas.append(subpasta)
    return criadas


def subpasta_para_tipo(tipo):
    if not tipo or tipo == "nao_identificado":
        return None
    return TIPO_PARA_SUBPASTA.get(tipo.lower())


def resolver_destino(tipo, nome_empresa, pasta_base, mes=None):
    """
    Resolve o caminho final para um arquivo organizado.
    Retorna None se o tipo não mapeia para subpasta (ex.: nao_identificado).
    """
    subpasta = subpasta_para_tipo(tipo)
    if not subpasta or not nome_empresa:
        return None

    destino = os.path.join(pasta_base, nome_empresa, subpasta)
    if subpasta in SUBPASTAS_COM_MES:
        destino = os.path.join(destino, mes or datetime.now().strftime("%Y-%m"))
    return destino
