import os
import time
import threading
import schedule
from comunicacao.fila_eventos import reenviar_fila, INTERVALO_RETRY_MINUTOS
from core.configuracao import gerenciar_configuracoes, extrair_pastas, verificar_atualizacao, INTERVALO_POLLING_SEGUNDOS
from core.licenca import validar_licenca
from core.utils import criar_pastas_regras
from automacoes.monitorar_pasta import iniciar_monitoramento, aplicar_regras_no_monitor
from automacoes.gerar_relatorio import gerar_relatorio
from automacoes.executar_etapas import processar_etapas_pendentes

INTERVALO_LICENCA_HORAS = 24
HORARIO_RELATORIO = "18:00"
INTERVALO_POLLING_ETAPAS_SEGUNDOS = INTERVALO_POLLING_SEGUNDOS


def _retry_fila():
    while True:
        time.sleep(INTERVALO_RETRY_MINUTOS * 60)
        reenviar_fila()


def _revalidar_licenca():
    while True:
        time.sleep(INTERVALO_LICENCA_HORAS * 3600)
        licenca = validar_licenca()
        if licenca != "ativa":
            print("[agendador] Licença inválida. Encerrando agente.")
            os._exit(1)
        print("[agendador] Licença revalidada.")


def _polling_regras():
    pendentes = None
    while True:
        time.sleep(INTERVALO_POLLING_SEGUNDOS)
        try:
            regras = verificar_atualizacao()
            if regras is not None:
                pendentes = regras
            if pendentes is not None and aplicar_regras_no_monitor(pendentes):
                pendentes = None
        except Exception as e:
            print(f"[agendador] Erro no polling de regras: {e}")


def _polling_etapas():
    while True:
        try:
            processar_etapas_pendentes()
        except Exception as e:
            print(f"[agendador] Erro no polling de etapas: {e}")
        time.sleep(INTERVALO_POLLING_ETAPAS_SEGUNDOS)


def _monitorar_nfe():
    from automacoes.processar_nfe import processar_pasta_nfe
    from core.configuracao import obter_pasta_nfe

    while True:
        try:
            pasta = obter_pasta_nfe()
            if pasta:
                processar_pasta_nfe(pasta)
        except Exception as e:
            print(f"[agendador] Erro no monitor NFe: {e}")
        time.sleep(INTERVALO_POLLING_SEGUNDOS)


def _monitorar_folha_fator_r():
    from automacoes.verificar_folha_fator_r import processar_folha_fator_r

    while True:
        try:
            processar_folha_fator_r()
        except Exception as e:
            print(f"[agendador] Erro no polling Fator R / folha: {e}")
        time.sleep(INTERVALO_POLLING_SEGUNDOS)


def _agendar_tarefas_diarias():
    def _gerar_relatorio_seguro():
        try:
            gerar_relatorio()
        except Exception as e:
            print(f"[agendador] Erro ao gerar relatório: {e}")

    schedule.every().day.at(HORARIO_RELATORIO).do(_gerar_relatorio_seguro)
    print(f"[agendador] Relatório agendado para {HORARIO_RELATORIO}")


def _loop_schedule():
    while True:
        schedule.run_pending()
        time.sleep(30)


def iniciar_agendador():
    regras = gerenciar_configuracoes()
    criar_pastas_regras(regras, "agendador")
    pastas = extrair_pastas(regras)
    print(f"[configuracao] {len(regras)} regra(s) carregada(s)")

    _agendar_tarefas_diarias()

    threading.Thread(target=_revalidar_licenca, daemon=True).start()
    threading.Thread(target=_polling_regras, daemon=True).start()
    threading.Thread(target=_polling_etapas, daemon=True).start()
    threading.Thread(target=_monitorar_nfe, daemon=True).start()
    threading.Thread(target=_monitorar_folha_fator_r, daemon=True).start()
    threading.Thread(target=_loop_schedule, daemon=True).start()
    threading.Thread(target=_retry_fila, daemon=True).start()

    iniciar_monitoramento(regras, pastas)
