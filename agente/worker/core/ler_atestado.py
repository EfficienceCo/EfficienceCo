"""Reconhece e lê atestado médico (#799). Lógica pura: não acessa disco nem rede.

Regra de ouro: na dúvida, o campo volta vazio e entra em `incertezas`. O backend só usa a leitura como
sugestão; quem decide é a pessoa que confere. O CID não é lido, devolvido nem registrado em log.
"""

import os
import re
import unicodedata
from datetime import date

PASTA_ATESTADOS = "Atestados"
EXTENSOES_ATESTADO = {".pdf", ".jpg", ".jpeg", ".png"}
A_CONFERIR = "a_conferir"
MAX_DIAS = 365

# Também evita reprocessar o que o próprio agente arquivou.
_NOME_ARQUIVADO = re.compile(
    rf"^(\d{{8}}|{A_CONFERIR})_atestado_.+_(\d+dias|{A_CONFERIR})(_[\dT-]+)?\.(pdf|jpe?g|png)$", re.IGNORECASE
)
_OUTRO_ATESTADO_NO_NOME = re.compile(
    r"\baso\b|ocupacional|obito|capacidade|tecnic|antecedente|residencia|matricula|vacina"
)
_OUTRO_ATESTADO_NO_TEXTO = re.compile(
    r"saude ocupacional|\baso\b|atestado de (?:obito|capacidade|antecedentes|residencia|matricula|vacina)"
)

_MESES = {m: i for i, m in enumerate(
    "janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro".split(), 1)}
_EXTENSO = {p: i for i, p in enumerate(
    "um dois tres quatro cinco seis sete oito nove dez onze doze treze quatorze quinze dezesseis "
    "dezessete dezoito dezenove vinte".split(), 1)}
_DEZENAS = {"vinte": 20, "trinta": 30, "quarenta": 40, "cinquenta": 50, "sessenta": 60, "setenta": 70,
            "oitenta": 80, "noventa": 90, "cento": 100}
_EXTENSO.update({"uma": 1, "catorze": 14, "cem": 100, **_DEZENAS})
_NUMERO_EXTENSO = rf"(?:{'|'.join(_EXTENSO)})(?:\s+e\s+(?:{'|'.join(_EXTENSO)}))*"

_DATA = re.compile(
    rf"(?<![\d/.-])(\d{{1,2}})(?:\s?[/.-]\s?(\d{{1,2}})\s?[/.-]\s?|o?\s+de\s+({'|'.join(_MESES)})\s+de\s+)(\d{{4}}|\d{{2}})(?![\d/-])"
)
_ISO = r"(\d{4}-\d{2}-\d{2})"
_NASCIMENTO = re.compile(rf"(?:nascid[oa]|nascimento|nasc\.?|\bd\.?n\.?)[^\d]{{0,15}}{_ISO}")
_PERIODO = re.compile(rf"{_ISO}\s*(?:a|ate|ao)\s*(?:o\s+)?(?:dia\s+)?{_ISO}")
_INICIO = re.compile(
    rf"(?:a partir d[eoa]|a contar d[eoa]|desde|inicio(?:\s+em)?|iniciando(?:-se)?(?:\s+em)?)\s*:?\s*(?:o\s+)?(?:dia\s+|data\s+(?:de\s+)?)?{_ISO}"
)
_INICIO_HOJE = re.compile(r"(?:a partir|a contar) (?:d[ea] )?(?:hoje|desta data|data de hoje|presente data|esta data)")
# "1 5 dias" e "l5 dias" são erro comum de OCR: número colado em outro caractere não é lido.
_DIAS_NUMERO = re.compile(r"(?<![\w.,/-])(?<!\d\s)(\d{1,3})\s*(?:\(\s*([a-z ]+?)\s*\)\s*)?dias?\b")
_DIAS_EXTENSO = re.compile(rf"(?<!\be )\b({_NUMERO_EXTENSO})\s*(?:\(\s*(\d{{1,3}})\s*\)\s*)?dias?\b")

_CPF = re.compile(r"(?<!\d)\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)")
_PALAVRA = r"[A-ZÀ-Ý][A-Za-zÀ-ÿ']+"
_NOME = re.compile(
    r"(?i:paciente|\bsr\.?\s?\(?a?\)?\.?|senhor\s?\(?a?\)?|\bnome|fins,?\s+que)[ \t]*:?[ \t]*(?:[oa][ \t]+)?"
    rf"({_PALAVRA}(?:[ \t]+(?:d[aeo]s?|D[AEO]S?|e|E|{_PALAVRA})){{1,8}})"
)
_FIM_DO_NOME = re.compile(
    r"\s+(?:portador|inscrit|cpf|rg\b|necessit|esteve|encontra|foi\b|compareceu|nascid|data\b|idade|brasileir|deve|precis).*",
    re.IGNORECASE,
)


def _sem_acento(texto):
    decomposto = unicodedata.normalize("NFKD", str(texto or ""))
    return "".join(c for c in decomposto if not unicodedata.combining(c)).lower()


def nome_de_atestado(nome_arquivo):
    """True se o nome do arquivo diz que é atestado médico (e não ASO, óbito, capacidade técnica...)."""
    nome = re.sub(r"[^a-z0-9]+", " ", _sem_acento(os.path.splitext(nome_arquivo)[0]))
    return "atestado" in nome and not _OUTRO_ATESTADO_NO_NOME.search(nome)


def em_pasta_atestados(caminho):
    return os.path.basename(os.path.dirname(os.path.abspath(caminho))).casefold() == PASTA_ATESTADOS.casefold()


def ja_arquivado(caminho, pasta_destino):
    """True para o que o agente já registrou: nome padrão em pasta_destino/<Empresa>/Atestados.
    Fora dali o mesmo nome é arquivo novo (o escritório também usa o padrão)."""
    base = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(caminho))))
    return (
        em_pasta_atestados(caminho)
        and os.path.normcase(base) == os.path.normcase(os.path.abspath(pasta_destino))
        and bool(_NOME_ARQUIVADO.match(os.path.basename(caminho)))
    )


def nome_para_log(caminho):
    """Caminho sem o nome do arquivo quando é atestado: nome de pessoa + atestado é dado de saúde (LGPD)."""
    pasta, nome = os.path.split(str(caminho))
    if not nome_de_atestado(nome) and not em_pasta_atestados(caminho):
        return caminho
    return os.path.join(pasta, f"atestado médico{os.path.splitext(nome)[1]}")


def eh_texto_atestado(texto):
    t = " ".join(_sem_acento(texto).split())
    return bool(
        re.search(r"\batest(?:o|ado|amos)\b", t)
        and re.search(r"\bdias?\b", t)
        and re.search(r"afasta|repouso|licenca|dispensa|incapa|impossibilitad", t)
        and re.search(r"\b(?:crm|cro)\b", t)
        and not _OUTRO_ATESTADO_NO_TEXTO.search(t)
    )


def _datas_em_iso(texto):
    def trocar(m):
        dia, mes, mes_nome, ano = m.groups()
        ano = int(ano) + (2000 if len(ano) == 2 else 0)
        try:
            return date(ano, int(mes) if mes else _MESES[mes_nome], int(dia)).isoformat()
        except ValueError:
            return m.group(0)

    return _DATA.sub(trocar, texto)


def _unico(valores):
    """O valor, se houver um só; leituras diferentes no mesmo documento não são desempatadas."""
    distintos = set(valores)
    return distintos.pop() if len(distintos) == 1 else None


def _valor_extenso(frase):
    """25 para "vinte e cinco"; None se não é um número simples ("dois e tres")."""
    palavras = frase.split(" e ")
    valores = [_EXTENSO.get(p.strip()) for p in palavras]
    composto = all(p in _DEZENAS for p in palavras[:-1]) and valores == sorted(set(valores), reverse=True)
    return sum(valores) if None not in valores and composto else None


def _ler_dias(t):
    lidos = []
    for numero, extenso in _DIAS_NUMERO.findall(t):
        lidos.append(int(numero))
        if extenso:
            lidos.append(_valor_extenso(extenso))
    for extenso, numero in _DIAS_EXTENSO.findall(t):
        lidos.append(_valor_extenso(extenso))
        if numero:
            lidos.append(int(numero))
    return lidos


def _ler_inicio_e_dias(t):
    dias = _ler_dias(t)
    inicios = _INICIO.findall(t)
    for inicio, fim in _PERIODO.findall(t):
        inicios.append(inicio)
        dias.append((date.fromisoformat(fim) - date.fromisoformat(inicio)).days + 1)
    if not inicios and _INICIO_HOJE.search(t):
        # "a partir desta data": só vale se o documento tem uma data só (fora a de nascimento).
        inicios = [_unico(re.findall(_ISO, _NASCIMENTO.sub("", t)))]
    dias_lidos = _unico(dias)
    return _unico(inicios), dias_lidos if dias_lidos and 1 <= dias_lidos <= MAX_DIAS else None


def _ler_nome(texto):
    return _unico(_FIM_DO_NOME.sub("", n).strip() for n in _NOME.findall(texto))


def ler_atestado(texto):
    """{nome, cpf, data_inicio (ISO), dias, incertezas}; campo ausente ou ambíguo volta None."""
    t = _datas_em_iso(" ".join(_sem_acento(texto).split()))
    inicio, dias = _ler_inicio_e_dias(t)
    leitura = {"nome": _ler_nome(texto or ""), "data_inicio": inicio, "dias": dias}
    incertezas = [campo for campo, valor in leitura.items() if valor is None]
    if not (texto or "").strip():
        incertezas.append("texto_ilegivel")
    return {**leitura, "cpf": _unico(re.sub(r"\D", "", c) for c in _CPF.findall(texto or "")), "incertezas": incertezas}


def montar_nome(leitura, extensao):
    """AAAAMMDD_atestado_<funcionario>_<N>dias.ext, com a_conferir no lugar do que não foi lido."""
    inicio = (leitura["data_inicio"] or A_CONFERIR).replace("-", "")
    pessoa = re.sub(r"[^a-z0-9]+", "_", _sem_acento(leitura["nome"])).strip("_")[:80] or A_CONFERIR
    dias = f"{leitura['dias']}dias" if leitura["dias"] else A_CONFERIR
    return f"{inicio}_atestado_{pessoa}_{dias}{extensao.lower()}"
