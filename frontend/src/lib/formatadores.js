// "2026-12-31" (com ou sem hora) vira o dia 31 no fuso do navegador. new Date() leria a
// data pura como meia-noite UTC, que no Brasil ainda é o dia 30.
export function lerDataLocal(data) {
  if (!data) {
    return null;
  }

  if (!(data instanceof Date)) {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(data).trim());
    if (match) {
      return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    }
  }

  const valor = new Date(data);
  return Number.isNaN(valor.getTime()) ? null : valor;
}

export function formatarData(data, vazio = '-') {
  const valor = lerDataLocal(data);
  return valor ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' }).format(valor) : vazio;
}

export function formatarDataHora(data, { segundos = false, vazio = '-' } = {}) {
  const valor = data ? new Date(data) : null;

  if (!valor || Number.isNaN(valor.getTime())) {
    return vazio;
  }

  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: segundos ? 'medium' : 'short',
  }).format(valor);
}

export function formatarValor(valor) {
  const numero = Number(valor);

  if (!Number.isFinite(numero)) {
    return '-';
  }

  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(numero);
}

// Mês corrente em "AAAA-MM", o formato do <input type="month">.
export function obterMesAtual() {
  const hoje = new Date();
  return `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}`;
}
