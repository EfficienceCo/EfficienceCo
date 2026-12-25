"""#799 — atestado médico no agente. Pessoas, CPF e CID são fictícios."""

import os
from unittest.mock import patch

import pytest

from automacoes import atestado, monitorar_pasta
from automacoes.atestado import EnvioAdiadoError
from automacoes.organizar_arquivo import organizar_arquivo
from comunicacao.api_client import ApiError
from core.estrutura_pastas import PASTA_NAO_CLASSIFICADO
from core.identificar_tipo import identificar_tipo_no_nome
from core.ler_atestado import eh_texto_atestado, ja_arquivado, ler_atestado, montar_nome, nome_de_atestado, nome_para_log

TEXTO = """ATESTADO MÉDICO
Atesto para os devidos fins que o(a) paciente Joana Fictícia da Silva, CPF 123.456.789-09,
necessita de 5 (cinco) dias de afastamento de suas atividades a partir de 10/12/2026.
CID: Z99.9
São Paulo, 10 de dezembro de 2026. Dr. Médico Inventado - CRM 00000/SP"""


# --- leitura ---

def test_le_atestado_completo():
    assert eh_texto_atestado(TEXTO)
    assert ler_atestado(TEXTO) == {
        "nome": "Joana Fictícia da Silva", "cpf": "12345678909",
        "data_inicio": "2026-12-10", "dias": 5, "incertezas": [],
    }
    assert "z99" not in str(ler_atestado(TEXTO)).lower()


@pytest.mark.parametrize("frase, inicio, dias", [
    ("3 dias a partir desta data. São Paulo, 10/12/2026", "2026-12-10", 3),
    ("três dias a contar de 01.12.26", "2026-12-01", 3),
    ("vinte e cinco dias a partir de 10/12/2026", "2026-12-10", 25),
    ("35 (trinta e cinco) dias a partir de 10/12/2026", "2026-12-10", 35),
    ("cento e vinte dias a partir de 10/12/2026", "2026-12-10", 120),
    ("vinte e um (21) dias a partir de 10/12/2026", "2026-12-10", 21),
    ("15 dias, desde 1º de dezembro de 2026", "2026-12-01", 15),
    ("afastado de 10/12/2026 a 12/12/2026", "2026-12-10", 3),
    ("afastado por 3 dias, de 10/12/2026 até 12/12/2026", "2026-12-10", 3),
    ("nascido em 01/02/1990, 2 dias a partir de hoje, 10/12/2026", "2026-12-10", 2),
])
def test_formatos_de_data_e_dias(frase, inicio, dias):
    lido = ler_atestado(frase)
    assert (lido["data_inicio"], lido["dias"]) == (inicio, dias)


@pytest.mark.parametrize("frase, campo", [
    ("necessita de 3 dias de repouso. São Paulo, 10/12/2026", "data_inicio"),      # início não dito
    ("3 dias a partir desta data. Consulta 09/12/2026. Emitido 10/12/2026", "data_inicio"),
    ("3 dias a partir de 31/02/2026", "data_inicio"),
    ("a partir de 10/12/2026 e a partir de 11/12/2026, 3 dias", "data_inicio"),
    ("3 (cinco) dias a partir de 10/12/2026", "dias"),
    ("5 dias, de 10/12/2026 a 12/12/2026", "dias"),
    ("l5 dias a partir de 10/12/2026", "dias"),       # OCR trocou 15 por l5
    ("1 5 dias a partir de 10/12/2026", "dias"),
    ("0 dias a partir de 10/12/2026", "dias"),
    ("400 dias a partir de 10/12/2026", "dias"),
    ("de 12/12/2026 a 10/12/2026", "dias"),
    ("___ dias a partir de 10/12/2026", "dias"),
    ("duzentos e dez dias a partir de 10/12/2026", "dias"),
    ("dois e três dias a partir de 10/12/2026", "dias"),
    ("25 (vinte e seis) dias a partir de 10/12/2026", "dias"),
])
def test_leitura_duvidosa_volta_vazia_e_marcada(frase, campo):
    lido = ler_atestado(frase)
    assert lido[campo] is None
    assert campo in lido["incertezas"]


def test_texto_ilegivel_marca_tudo():
    assert ler_atestado("")["incertezas"] == ["nome", "data_inicio", "dias", "texto_ilegivel"]


@pytest.mark.parametrize("texto", [
    TEXTO.replace("ATESTADO MÉDICO", "ATESTADO DE SAÚDE OCUPACIONAL - ASO"),
    "Atestado de óbito. CRM 0. dias afastamento",
    "Atestado de capacidade técnica: serviço em 30 dias, sem dispensa. CRO",
    "Comunicado: licença do software vence em 5 dias",
    "",
])
def test_outros_documentos_nao_sao_atestado(texto):
    assert not eh_texto_atestado(texto)


def test_tipo_pelo_nome():
    assert identificar_tipo_no_nome("Atestado Médico João.pdf") == "atestado"
    for outro in ("atestado_ASO.pdf", "atestado de óbito.pdf", "Atestado Capacidade Técnica.pdf"):
        assert not nome_de_atestado(outro)
        assert identificar_tipo_no_nome(outro) is None
    assert identificar_tipo_no_nome("declaracao_atestado.pdf") == "declaracao"  # regra por tipo não muda


def test_nome_do_arquivo_e_guarda_de_reprocessamento():
    completo = montar_nome(ler_atestado(TEXTO), ".PDF")
    assert completo == "20261210_atestado_joana_ficticia_da_silva_5dias.pdf"
    vazio = montar_nome(ler_atestado(""), ".jpg")
    assert vazio == "a_conferir_atestado_a_conferir_a_conferir.jpg"
    for nome in (completo, vazio, completo.replace(".pdf", "_2026-12-10T10-00-00-123456.pdf")):
        assert ja_arquivado(os.path.join("ATIVO", "Empresa", "Atestados", nome), "ATIVO")
        assert not ja_arquivado(os.path.join("ENTRADA", "Atestados", nome), "ATIVO")
    assert not ja_arquivado(os.path.join("ATIVO", "Empresa", "Atestados", "foto do joao.jpg"), "ATIVO")


# --- envio e arquivamento ---

@pytest.fixture
def pastas(tmp_path, monkeypatch):
    monkeypatch.setattr(atestado, "ESPERA_SEGUNDOS", 0)
    entrada, base = tmp_path / "ENTRADA", tmp_path / "ATIVO"
    entrada.mkdir()
    (base / "Padaria Modelo").mkdir(parents=True)
    regra = {"ativa": True, "acao": "organizar_arquivo", "condicao": {},
             "pasta_origem": str(entrada), "pasta_destino": str(base)}
    return entrada, base, regra


def _criar(pasta, nome):
    pasta.mkdir(parents=True, exist_ok=True)
    arquivo = pasta / nome
    arquivo.write_bytes(b"%PDF-1.4 ficticio")
    return arquivo


@pytest.fixture
def texto_lido():
    with patch("automacoes.atestado.extrair_texto", return_value=TEXTO) as m, \
         patch("core.identificar_empresa.extrair_texto", return_value=TEXTO):
        yield m


@pytest.fixture
def post():
    with patch("comunicacao.api_client.postFile") as m:
        yield m


def test_registra_e_arquiva_na_empresa(pastas, texto_lido, post):
    entrada, base, regra = pastas
    arquivo = _criar(entrada, "padaria modelo documento.pdf")
    post.side_effect = lambda *a, **k: assert_existe(arquivo)  # envia antes de mover

    destino = organizar_arquivo(str(arquivo), regra)

    nome = "20261210_atestado_joana_ficticia_da_silva_5dias.pdf"
    assert destino == str(base / "Padaria Modelo" / "Atestados" / nome)
    assert os.path.isfile(destino) and not arquivo.exists()
    assert post.call_args.args[0] == "/atestados/agente"
    assert post.call_args.kwargs["campo_arquivo"] == "arquivo"
    assert post.call_args.kwargs["nome_arquivo"] == nome
    campos = post.call_args.kwargs["campos"]
    assert campos == {"arquivo_nome": nome, "empresa_pasta": "Padaria Modelo", "nome": "Joana Fictícia da Silva",
                      "cpf": "12345678909", "data_inicio": "2026-12-10", "dias": 5, "incertezas": ""}


def assert_existe(arquivo):
    assert arquivo.exists()


def test_pasta_atestados_vale_mesmo_sem_ocr(pastas, texto_lido, post):
    """Medida provisória: sem OCR, a pasta diz que é atestado e tudo vai para a conferência."""
    texto_lido.return_value = ""
    _, base, regra = pastas
    regra["pasta_origem"] = str(base)
    arquivo = _criar(base / "Padaria Modelo" / "Atestados", "IMG_0001.jpg")

    destino = organizar_arquivo(str(arquivo), regra)

    assert os.path.basename(destino) == "a_conferir_atestado_a_conferir_a_conferir.jpg"
    assert post.call_args.kwargs["campos"]["empresa_pasta"] == "Padaria Modelo"
    assert "texto_ilegivel" in post.call_args.kwargs["campos"]["incertezas"]
    # O arquivado não volta a ser processado na varredura.
    post.reset_mock()
    with patch("automacoes.monitorar_pasta.reportar_evento"):
        monitorar_pasta._varredura_inicial([regra], str(base))
    post.assert_not_called()
    assert os.path.isfile(destino)


def test_sem_empresa_registra_e_vai_para_quarentena(pastas, texto_lido, post):
    entrada, _, regra = pastas
    destino = organizar_arquivo(str(_criar(entrada, "atestado.pdf")), regra)
    assert os.path.dirname(destino) == str(entrada / PASTA_NAO_CLASSIFICADO)
    assert post.call_args.kwargs["campos"]["empresa_pasta"] is None
    assert post.call_args.kwargs["campos"]["incertezas"] == "empresa"


@pytest.mark.parametrize("erro", [RuntimeError("Falha de conexão"), ApiError(500, "x"), ApiError(401, "x")])
def test_falha_de_envio_deixa_o_arquivo_e_agenda_nova_tentativa(pastas, texto_lido, post, erro, monkeypatch, capsys):
    entrada, _, regra = pastas
    arquivo = _criar(entrada, "atestado Joana.pdf")
    post.side_effect = erro
    with pytest.raises(EnvioAdiadoError):
        organizar_arquivo(str(arquivo), regra)
    assert arquivo.exists()

    monkeypatch.setattr(monitorar_pasta, "_reenvios", {})
    controlador = monitorar_pasta.MonitorController([regra], set())
    monkeypatch.setattr(monitorar_pasta, "_controlador_global", controlador)
    with patch("automacoes.monitorar_pasta.threading.Timer") as timer, \
         patch("automacoes.monitorar_pasta.reportar_evento") as reportar:
        controlador.processar(str(arquivo))
        controlador.processar(str(arquivo))
        assert timer.call_args.args[0] == 300
        assert timer.call_args.kwargs["args"] == [str(arquivo)]
        assert reportar.call_count == 1  # não enche o painel enquanto a rede não volta
        post.side_effect = None
        controlador.processar(str(arquivo))
    assert not arquivo.exists()
    assert "joana" not in (capsys.readouterr().out + str(reportar.call_args_list)).lower()


def test_recusado_pelo_servidor_vai_para_quarentena(pastas, texto_lido, post):
    entrada, _, regra = pastas
    arquivo = _criar(entrada, "atestado.pdf")
    post.side_effect = ApiError(400, "Arquivo excede 10 MB")
    with pytest.raises(RuntimeError, match="recusado"):
        organizar_arquivo(str(arquivo), regra)
    assert not arquivo.exists()
    assert len(list((entrada / PASTA_NAO_CLASSIFICADO).iterdir())) == 1


def test_outro_tipo_no_nome_nao_abre_o_arquivo(pastas, texto_lido, post):
    entrada, base, regra = pastas
    destino = organizar_arquivo(str(_criar(entrada, "holerite padaria modelo.pdf")), regra)
    assert os.path.join("Padaria Modelo", "Folha") in destino
    texto_lido.assert_not_called()
    post.assert_not_called()


def test_nome_da_pessoa_nao_aparece_em_log_nem_evento(pastas, texto_lido, post, capsys):
    entrada, base, regra = pastas
    arquivo = _criar(entrada, "padaria modelo - atestado Joana.pdf")
    with patch("automacoes.monitorar_pasta.reportar_evento") as reportar:
        monitorar_pasta._varredura_inicial([regra], str(entrada))
    assert not arquivo.exists()
    saida = capsys.readouterr().out + str(reportar.call_args_list)
    assert "atestado médico.pdf" in saida
    assert "joana" not in saida.lower()
    assert nome_para_log("holerite Joana.pdf") == "holerite Joana.pdf"


def test_copia_em_andamento_espera_terminar(tmp_path, monkeypatch):
    arquivo = _criar(tmp_path, "atestado.pdf")
    tamanhos = iter([0, 10, 50, 50])
    monkeypatch.setattr(atestado.os.path, "getsize", lambda _: next(tamanhos))
    monkeypatch.setattr(atestado.time, "sleep", lambda _: None)
    atestado._aguardar_copia_terminar(str(arquivo))
    assert next(tamanhos, None) is None


def _varrer(regra, pasta):
    with patch("automacoes.monitorar_pasta.reportar_evento") as reportar:
        monitorar_pasta._varredura_inicial([regra], str(pasta))
    return str(reportar.call_args_list)


def test_arquivo_que_some_na_espera_nao_derruba_o_monitor(pastas, monkeypatch):
    entrada, _, regra = pastas
    arquivo = _criar(entrada, "scan.pdf")
    monkeypatch.setattr(atestado.time, "sleep", lambda _: arquivo.unlink())
    assert "Falha ao processar scan.pdf" in _varrer(regra, entrada)  # erro tratado, sem exceção solta


def test_arquivo_aberto_em_outro_programa_nao_deixa_copias(pastas, texto_lido, post, monkeypatch):
    entrada, base, regra = pastas
    arquivo = _criar(entrada, "padaria modelo atestado.pdf")

    def copia_e_nao_apaga(origem, destino):
        with open(origem, "rb") as o, open(destino, "wb") as d:
            d.write(o.read())
        raise PermissionError("em uso")

    monkeypatch.setattr(atestado.shutil, "move", copia_e_nao_apaga)
    for _ in range(3):
        with pytest.raises(EnvioAdiadoError):
            organizar_arquivo(str(arquivo), regra)
    assert arquivo.exists()
    assert list((base / "Padaria Modelo" / "Atestados").iterdir()) == []


def test_nome_padrao_na_entrada_e_arquivo_novo(pastas, texto_lido, post):
    entrada, _, regra = pastas
    arquivo = _criar(entrada / "Atestados", "20261210_atestado_joana_ficticia_5dias.pdf")
    _varrer(regra, entrada)
    post.assert_called_once()
    assert not arquivo.exists()


@pytest.mark.parametrize("nome, recusa", [("Joana Ficticia.jpg", True), ("Joana Ficticia.jpg", False)])
def test_pasta_atestados_tambem_esconde_o_nome(pastas, texto_lido, post, capsys, nome, recusa):
    entrada, _, regra = pastas
    _criar(entrada / "Atestados", nome)
    if recusa:
        post.side_effect = ApiError(400, "Arquivo excede 10 MB")
    eventos = _varrer(regra, entrada)
    assert "joana" not in (eventos + capsys.readouterr().out).lower()


def test_recusado_reconhecido_so_pelo_texto_nao_expoe_o_nome(pastas, texto_lido, post):
    entrada, _, regra = pastas
    _criar(entrada, "Joana Ficticia.pdf")
    post.side_effect = ApiError(400, "Arquivo excede 10 MB")
    eventos = _varrer(regra, entrada)
    assert "recusado" in eventos and "joana" not in eventos.lower()


def test_varredura_durante_a_espera_nao_duplica_o_reenvio(monkeypatch):
    monkeypatch.setattr(monitorar_pasta, "_reenvios", {})
    monkeypatch.setattr(monitorar_pasta, "_controlador_global", monitorar_pasta.MonitorController([], set()))
    try:
        assert monitorar_pasta._reagendar_envio("a.pdf") is True
        timer = monitorar_pasta._reenvios["a.pdf"]
        assert monitorar_pasta._reagendar_envio("a.pdf") is False
        assert monitorar_pasta._reenvios["a.pdf"] is timer
    finally:
        timer.cancel()
