"""DOC-PEND (#803): sinais de competência e conta, aviso ao backend e fila."""

import json

import pytest

from automacoes import organizar_arquivo as modulo
from comunicacao import api_client, fila_eventos
from core.sinais_documento import extrair_competencia, extrair_contas


@pytest.mark.parametrize("nome,texto,esperado", [
    ("extrato_2026-11.pdf", "", "2026-11"),
    ("Extrato 11-2026.pdf", "", "2026-11"),
    ("extrato_novembro_2026.pdf", "", "2026-11"),
    ("extrato nov2026.pdf", "", "2026-11"),
    ("extrato.pdf", "Período de 01/11/2026 a 30/11/2026", "2026-11"),
    ("extrato.pdf", "Período: 01/11/2026 até 30/11/2026", "2026-11"),
    ("guia.pdf", "Competência: 11/2026", "2026-11"),
    ("guia.pdf", "COMPETÊNCIA novembro/2026", "2026-11"),
    # Na dúvida, nada.
    ("extrato.pdf", "", None),
    ("extrato_2026-11-15.pdf", "", None),
    ("extrato_15-11-2026.pdf", "", None),
    ("20261115_103000_extrato.pdf", "", None),
    ("extrato.pdf", "Emitido em 02/12/2026", None),
    ("extrato.pdf", "Período de 01/10/2026 a 30/11/2026", None),
    ("extrato_2026-10.pdf", "Competência: 11/2026", None),
])
def test_competencia_so_com_sinal_explicito(nome, texto, esperado):
    assert extrair_competencia(nome, texto) == esperado


def test_contas_do_nome_e_do_texto():
    assert extrair_contas("extrato_conta_12345-6.pdf") == ["12345-6"]
    assert extrair_contas("a.pdf", "Agência 0001 Conta Corrente: 98.765-X") == ["98.765-x"]
    assert extrair_contas("a.pdf", "C/C nº 0001/55555-1") == ["55555-1"]
    assert extrair_contas("a.pdf", "Saldo 12345,00 em 2026. Contato 90000-0000") == []


def test_conta_poupanca_e_c_corrente_contam_junto_da_ted():
    texto = "Conta Poupança 98765-4\nTED CONTA 12345-6"
    assert extrair_contas("a.pdf", texto) == ["98765-4", "12345-6"]
    assert extrair_contas("a.pdf", "C. Corrente: 11111-1") == ["11111-1"]


@pytest.mark.parametrize("cabecalho", [
    "Conta número: 98765-4", "Conta Corrente Número 98765-4", "Conta Nr. 98765-4", "Conta.: 98765-4",
    "C.C.: 98765-4", "Cta:98765-4", "Cta.98765-4", "Conta/DV: 98765-4", "Conta Corrente | 98765-4",
    "Cta: 0001/98765-4",
])
def test_conta_de_cabecalho_desconhecido_aparece_junto_da_ted(cabecalho):
    contas = extrair_contas("a.pdf", f"{cabecalho}\nTED recebida conta 12345-6")
    assert sorted(contas) == ["12345-6", "98765-4"]


def test_documentos_telefone_cep_data_e_agencia_nao_sao_conta():
    texto = ("CNPJ 12.345.678/0001-95 CPF 123.456.789-09 Fone (11) 3333-4444 CEP 01310-100 2026-11-15\n"
             "Agência 1234-5 Conta 98765-4\nAg. Nº 4321-0 Cooperativa: 3210-9 Saldo 1.234,56-")
    assert extrair_contas("a.pdf", texto) == ["98765-4"]


def test_mesma_conta_de_dois_jeitos_nao_enche_o_corte():
    iguais = " ".join("0" * i + "12345-6" for i in range(25))
    assert extrair_contas("a.pdf", iguais + " 98765-4") == ["12345-6", "98765-4"]


@pytest.mark.parametrize("nome,esperado", [
    ("extrato conta corrente 2026-11.pdf", []),
    ("extrato_cc_2026_11.pdf", []),
    ("extrato conta 11-2026.pdf", []),
    ("conta 12345-6 2026-11.pdf", ["12345-6"]),
    ("extrato conta 20264-1.pdf", ["20264-1"]),
])
def test_ano_e_mes_no_nome_nao_sao_conta(nome, esperado):
    assert extrair_contas(nome) == esperado


@pytest.mark.parametrize("texto,esperado", [
    ("Período de 01/11/2026 a 10/11/2026", None),
    ("Período: 02/11/2026 a 30/11/2026", None),
    ("De: 01/11/2026 Até: 10/11/2026", None),
    ("Extrato de 01/10/2026 a 31/10/2026", None),  # o nome diz novembro
    ("Extrato de 01/10/26 a 31/10/26", None),
    ("Período de 31/11/2026 a 31/13/2026", None),
    ("Extrato de 01/11/26 a 30/11/26", "2026-11"),
    ("Período de 01/11/2026 - 30/11/2026", "2026-11"),
])
def test_periodo_so_vale_se_for_o_mes_inteiro(texto, esperado):
    assert extrair_competencia("extrato_2026-11.pdf", texto) == esperado


@pytest.fixture
def fila(tmp_path, monkeypatch):
    caminho = tmp_path / "fila.json"
    monkeypatch.setattr(fila_eventos, "FILA_PATH", str(caminho))
    return lambda: json.loads(caminho.read_text()) if caminho.exists() else []


def _organizar(tmp_path, monkeypatch, nome="extrato_bancario_2026-11_Padaria.pdf"):
    entrada, base = tmp_path / "entrada", tmp_path / "clientes"
    entrada.mkdir()
    (base / "Padaria").mkdir(parents=True)
    arquivo = entrada / nome
    arquivo.write_bytes(b"sintetico")
    monkeypatch.delenv("PASTA_BASE", raising=False)
    monkeypatch.setattr(modulo, "extrair_texto", lambda caminho: "Conta: 12345-6 SALDO SIGILOSO")
    return modulo.organizar_arquivo(str(arquivo), {"pasta_destino": str(base), "pasta_origem": str(entrada)})


def test_organizar_avisa_o_backend_sem_mandar_o_texto(tmp_path, monkeypatch, fila):
    enviados = []
    monkeypatch.setattr(api_client, "post", lambda rota, dados, **kw: enviados.append((rota, dados)))
    _organizar(tmp_path, monkeypatch)
    assert enviados == [("/cobranca-documentos/recebimentos", {
        "tipo": "extrato_bancario",
        "empresa": "Padaria",
        "arquivo": "extrato_bancario_2026-11_Padaria.pdf",
        "competencia": "2026-11",
        "contas": ["12345-6"],
        # sha256 de b"sintetico"
        "sha256": "50dd677b1c706a880d411c638a1a62b6cfd3515a9e9cbda9910ea55afb92b08a",
    })]
    assert fila() == []


def test_backend_fora_guarda_na_fila_e_reenvia_junto_dos_eventos_antigos(tmp_path, monkeypatch, fila):
    def fora(*args, **kwargs):
        raise RuntimeError("Falha de conexão")

    monkeypatch.setattr(api_client, "post", fora)
    fila_eventos.enfileirar_evento("evento antigo", True)
    destino = _organizar(tmp_path, monkeypatch)
    assert destino.endswith("extrato_bancario_2026-11_Padaria.pdf")
    assert [sorted(e) for e in fila()] == [
        ["descricao", "sucesso", "timestamp_original"], ["recebimento", "timestamp_original"]]

    enviados = []
    monkeypatch.setattr(api_client, "post", lambda rota, dados, **kw: enviados.append(rota))
    fila_eventos.reenviar_fila()
    assert enviados == ["/eventos", "/cobranca-documentos/recebimentos"]
    assert fila() == []


@pytest.mark.parametrize("status,fica", [(400, False), (401, True), (404, True), (429, True), (500, True)])
def test_recusa_definitiva_nao_fica_na_fila(monkeypatch, fila, status, fica):
    def recusa(*args, **kwargs):
        raise api_client.ApiError(status, "recusado")

    monkeypatch.setattr(api_client, "post", recusa)
    fila_eventos.enfileirar_recebimento({"tipo": "nf"})
    fila_eventos.reenviar_fila()
    assert bool(fila()) is fica


def test_falha_no_aviso_nao_impede_organizar(tmp_path, monkeypatch, fila):
    def quebra(*args):
        raise ValueError("boom")

    monkeypatch.setattr(modulo, "reportar_recebimento", quebra)
    assert _organizar(tmp_path, monkeypatch).endswith(".pdf")
