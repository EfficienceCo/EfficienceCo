"""DOC-PEND (#803): competência e conta bancária de um documento, só a partir de sinal explícito.

Na dúvida devolve nada: o backend avisa o contador em vez de marcar o item errado. A pasta
AAAA-MM para onde o arquivo é movido é o mês de hoje, não a competência, e não entra aqui.
"""

import calendar
import re
import unicodedata

_NOMES = [
    "janeiro", "fevereiro", "marco", "abril", "maio", "junho",
    "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
]
_MESES = {nome: i for i, nome in enumerate(_NOMES, 1)}
_MESES.update({nome[:3]: i for i, nome in enumerate(_NOMES, 1)})
_MES = "(" + "|".join(sorted(_MESES, key=len, reverse=True)) + ")"

# No nome do arquivo, data completa (15-11-2026, 2026-11-15) costuma ser a de emissão ou
# de download: não diz a competência.
_SEM_DIA_ANTES = r"(?<!(?<!\d)\d{2}[-_. ])"
_SEM_DIA_DEPOIS = r"(?![-_. ]?\d{1,2}(?!\d))(?!\d)"
_NOME_ANO_MES = re.compile(
    rf"(?<!\d){_SEM_DIA_ANTES}(20\d{{2}})[-_. ]?(0[1-9]|1[0-2]){_SEM_DIA_DEPOIS}")
_NOME_MES_ANO = re.compile(
    rf"(?<!\d){_SEM_DIA_ANTES}(0[1-9]|1[0-2])[-_. ](20\d{{2}}){_SEM_DIA_DEPOIS}")
_NOME_EXTENSO = re.compile(
    rf"(?<![a-z]){_SEM_DIA_ANTES}(?<!\d de )(?<!\d[-_]de[-_]){_MES}[-_. ]?(?:de[-_. ])?(20\d{{2}})(?!\d)")

# Intervalo de datas, com ou sem a palavra "período".
_DATA = r"(?<!\d)(\d{2})/(\d{2})/(\d{4}|\d{2})(?!\d)"
_PERIODO = re.compile(rf"{_DATA}\s*(?:a|ate|-|–)\s*:?\s*{_DATA}")
_COMPETENCIA = re.compile(
    rf"competencia\s*:?\s*(?:(0[1-9]|1[0-2])\s*/\s*(20\d{{2}})|{_MES}\s*(?:/|de|-)?\s*(20\d{{2}}))")

_CONTA = re.compile(
    r"(?<![a-z])(?:conta(?:[\s_-]*(?:corrente|poupanca))?|c\.[\s_]*corrente|c/c|cc)[\s_]*(?:n[o.°]*(?![a-z]))?[\s_]*[:#-]?[\s_]*"
    r"(?:\d{3,5}\s*/\s*)?(\d[\d.]*(?:-[\dx](?![a-z\d]))?)")
# Cabeçalho que a regex acima não conhece: no texto, todo número com cara de conta também conta.
# CNPJ, CPF, telefone, CEP e data não têm exatamente um dígito depois do hífen.
_FORMATO_CONTA = re.compile(r"(?<!\d)(?<!\d[.,-])\d[\d.]{2,}\d-[\dx](?![\da-z-])")
# "2026-11" ou "11-2026" no nome do arquivo é o mês, não uma conta (com DV depois, é conta).
_ANO_MES_NAO_E_CONTA = re.compile(
    r"(?<!\d)(?:20\d{2}[-_. ](?:0[1-9]|1[0-2])|(?:0[1-9]|1[0-2])[-_. ]20\d{2})(?!\d)(?!-[\dx](?![a-z\d]))")
_ROTULO_AGENCIA = re.compile(
    r"(?<![a-z])(?:ag(?:encia)?|coop(?:erativa)?)(?![a-z])[\s.:#|-]*(?:(?:numero|nr|no|n°)(?![a-z])[\s.:#|-]*)?$")


def _normalizar(texto):
    decomposto = unicodedata.normalize("NFKD", str(texto or ""))
    return "".join(c for c in decomposto if not unicodedata.combining(c)).lower()


def extrair_competencia(nome_arquivo, texto=""):
    """'AAAA-MM' se todos os sinais apontam o mesmo mês; senão None."""
    nome = _normalizar(nome_arquivo).rsplit(".", 1)[0]
    corpo = _normalizar(texto)
    meses = set()
    meses.update((int(a), int(m)) for a, m in _NOME_ANO_MES.findall(nome))
    meses.update((int(a), int(m)) for m, a in _NOME_MES_ANO.findall(nome))
    meses.update((int(a), _MESES[m]) for m, a in _NOME_EXTENSO.findall(nome))
    for d1, m1, a1, d2, m2, a2 in _PERIODO.findall(corpo):
        (ano, mes), fim = ((int(a) % 2000 + 2000, int(m)) for a, m in ((a1, m1), (a2, m2)))
        # Só o mês inteiro diz a competência; parcial ou de vários meses vale mais que o nome.
        if fim != (ano, mes) or not 1 <= mes <= 12 or (int(d1), int(d2)) != (1, calendar.monthrange(ano, mes)[1]):
            return None
        meses.add((ano, mes))
    for m, a, extenso, a_extenso in _COMPETENCIA.findall(corpo):
        meses.add((int(a), int(m)) if m else (int(a_extenso), _MESES[extenso]))

    if len(meses) != 1:
        return None
    ano, mes = meses.pop()
    return f"{ano}-{mes:02d}" if 1 <= mes <= 12 else None


def extrair_contas(nome_arquivo, texto=""):
    """Números precedidos de "conta" ou "c/c" (nome e texto) e os com formato de conta no texto."""
    nome = _ANO_MES_NAO_E_CONTA.sub(" ", _normalizar(nome_arquivo))
    corpo = _normalizar(texto)
    achados = _CONTA.findall(nome) + _CONTA.findall(corpo)
    achados += [m.group() for m in _FORMATO_CONTA.finditer(corpo)
                if not _ROTULO_AGENCIA.search(corpo[max(0, m.start() - 30):m.start()])]
    # A mesma conta escrita de dois jeitos é uma só (como numeroConta no backend): assim o
    # corte em 20 nunca troca várias contas por uma.
    contas = {}
    for conta in achados:
        if sum(c.isdigit() for c in conta) >= 4:
            contas.setdefault(re.sub(r"[.-]", "", conta).lstrip("0"), conta)
    return list(contas.values())[:20]
