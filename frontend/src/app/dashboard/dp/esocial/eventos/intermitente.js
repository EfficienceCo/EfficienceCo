// Dias trabalhados no mês pelo intermitente (categoria 111), no S-2299 e no S-1200. Sem React.
import { soDigitos } from '../../../../../lib/esocial-tabelas.js';

// `dias`: dia → horas trabalhadas ("HH:MM" ou vazio).
export const INTERMITENTE_INICIAL = { semTrabalho: false, dias: {} };

export function rotuloDoIntermitente(caminho) {
  if (caminho === 'intermitente' || caminho === 'infoInterm') return 'Dias trabalhados no mês';
  const dia = /^intermitente\.dias\.(\d+)$/.exec(caminho)?.[1];
  return dia ? `Dia ${dia} — horas trabalhadas` : undefined;
}

/** `mes`: "AAAA-MM", para saber quantos dias tem. */
export function diasDoMes(mes) {
  if (!mes) return 31;
  const [ano, numero] = mes.split('-').map(Number);
  return new Date(ano, numero, 0).getDate();
}

/** Só o segurado especial, que é pessoa física, informa as horas de cada dia. */
export const temHorasPorDia = ({ tpInsc }) => tpInsc === '2';

export function validarIntermitente(form, erro, { mes }) {
  const { semTrabalho, dias } = form.intermitente;
  if (semTrabalho) return;
  const marcados = Object.keys(dias);
  if (!marcados.length) erro('intermitente', 'Marque os dias ou "Não trabalhou no mês".');
  if (marcados.some((dia) => Number(dia) > diasDoMes(mes))) {
    erro('intermitente', `O mês informado tem ${diasDoMes(mes)} dias.`);
  }
  if (!temHorasPorDia(form)) return;
  const algumaHora = Object.values(dias).some(Boolean);
  for (const [dia, horas] of Object.entries(dias)) {
    if (horas ? !/^([01]\d|2[0-3]):?[0-5]\d$/.test(horas) : algumaHora) {
      erro(`intermitente.dias.${dia}`, 'Informe horas e minutos (ex.: 08:00).');
    }
  }
}

export function montarIntermitente(form) {
  const { semTrabalho, dias } = form.intermitente;
  if (semTrabalho) return [{ dia: 0 }];
  return Object.entries(dias).map(([dia, horas]) => ({
    dia: Number(dia),
    ...(temHorasPorDia(form) && horas ? { horasTrabalhadas: soDigitos(horas) } : {}),
  }));
}
