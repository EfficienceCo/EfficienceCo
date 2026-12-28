import os


def somente_digitos(valor: str) -> str:
    """Extrai apenas dígitos ASCII 0-9 (não usa str.isdigit — evita Unicode)."""
    return "".join(c for c in valor if c in "0123456789")


def criar_pastas_regras(regras, origem):
    """Cria as pastas de origem e destino das regras. `origem` é o prefixo do log."""
    pastas = {
        regra[campo]
        for regra in regras
        for campo in ("pasta_origem", "pasta_destino")
        if regra.get(campo)
    }

    for pasta in pastas:
        try:
            if not os.path.exists(pasta):
                os.makedirs(pasta)
                print(f"[{origem}] Pasta criada: {pasta}")
        except PermissionError:
            print(f"[{origem}] Sem permissão para criar: {pasta}")
        except Exception as e:
            print(f"[{origem}] Erro ao criar {pasta}: {e}")


def resolver_pasta_base(pasta_base=None):
    """Resolve a raiz local do agente sem permitir override remoto.

    PASTA_BASE é configurada na máquina onde o agente grava os arquivos e,
    quando presente, sempre prevalece sobre o valor recebido da API. O valor
    explícito fica apenas como compatibilidade para instalações antigas que
    ainda não injetam a variável local.
    """
    pasta_base_local = os.getenv("PASTA_BASE", "").strip()
    if pasta_base_local:
        return pasta_base_local

    if isinstance(pasta_base, str):
        return pasta_base.strip()

    return ""


def validar_caminho(caminho):
    pasta_base = os.getenv("PASTA_BASE", "")
    if not pasta_base:
        return

    # normcase: no Windows C:\Souza e c:\souza são o mesmo path (#638 / QA-A A1).
    # commonpath: evita falso positivo de startswith (ex.: C:\Souza vs C:\SouzaExtra).
    caminho_abs = os.path.normcase(os.path.abspath(caminho))
    base_abs = os.path.normcase(os.path.abspath(pasta_base))

    try:
        dentro = os.path.commonpath([caminho_abs, base_abs]) == base_abs
    except ValueError:
        dentro = False

    if not dentro:
        raise ValueError(f"Caminho fora da PASTA_BASE: {caminho}")

def validar_nome(nome):
    import re

    texto = nome.strip() if isinstance(nome, str) else ""
    if texto in {"", ".", ".."} or not re.fullmatch(r'[\w\s\-\.,&]+', texto):
        raise ValueError(f"Nome inválido: {nome}")
