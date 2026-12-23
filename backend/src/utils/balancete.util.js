import { arredondar } from "./comum.util.js";

const centavos = (valor) => Math.round(Number(valor) * 100);

// Primeiro dia do mês `deslocamento` meses depois da competência (AAAA-MM-DD).
export function inicioMes(ano, mes, deslocamento = 0) {
  return new Date(Date.UTC(ano, mes - 1 + deslocamento, 1)).toISOString().slice(0, 10);
}

/**
 * Balancete de verificação. Saldo positivo é devedor, negativo é credor.
 * A comparação com o mês anterior usa o saldo nas contas patrimoniais (grupos 1 e 2)
 * e o movimento do mês nas de resultado (grupo 3), cujo saldo só acumula.
 * Variação positiva = o valor cresceu na própria natureza (dividida pela base com sinal).
 */
export function calcularBalancete({ contas, lancamentos, ano, mes, percentual }) {
  const inicio = inicioMes(ano, mes);
  const fim = inicioMes(ano, mes, 1);
  const inicioAnterior = inicioMes(ano, mes, -1);
  const temAnterior = lancamentos.some((l) => l.data_lancamento < inicio);

  const porId = new Map(
    contas.map((c) => [c.id, { conta: c, anterior: 0, debitos: 0, creditos: 0, movimentoAnterior: 0, usada: false }]),
  );
  const somar = (id, data, sinal, valor) => {
    const acumulado = porId.get(id);
    if (!acumulado) throw new Error("Lançamento sem conta do plano do cliente");
    acumulado.usada = true;
    if (data >= inicio) acumulado[sinal > 0 ? "debitos" : "creditos"] += valor;
    else {
      acumulado.anterior += sinal * valor;
      if (data >= inicioAnterior) acumulado.movimentoAnterior += sinal * valor;
    }
  };
  for (const l of lancamentos) {
    if (l.data_lancamento >= fim) continue;
    somar(l.conta_debito_id, l.data_lancamento, 1, centavos(l.valor));
    somar(l.conta_credito_id, l.data_lancamento, -1, centavos(l.valor));
  }

  const analiticas = [...porId.values()].filter((a) => a.usada);
  const linhas = [];
  for (const { conta } of porId.values()) {
    const filhas = analiticas.filter(
      (a) => a.conta.codigo === conta.codigo || a.conta.codigo.startsWith(`${conta.codigo}.`),
    );
    if (!filhas.length) continue;
    const total = (campo) => filhas.reduce((soma, a) => soma + a[campo], 0);
    const anterior = total("anterior");
    const debitos = total("debitos");
    const creditos = total("creditos");
    const atual = anterior + debitos - creditos;

    const resultado = conta.codigo.startsWith("3");
    const valor = resultado ? debitos - creditos : atual;
    const base = resultado ? total("movimentoAnterior") : anterior;
    const variacao = temAnterior && base !== 0 ? arredondar(((valor - base) / base) * 100) || 0 : null;
    const destaque = temAnterior && (base === 0 ? valor !== 0 : Math.abs(variacao) > percentual);

    linhas.push({
      conta_id: conta.id,
      codigo: conta.codigo,
      nome: conta.nome,
      analitica: conta.analitica,
      saldo_anterior: anterior / 100,
      debitos: debitos / 100,
      creditos: creditos / 100,
      saldo_atual: atual / 100,
      variacao_percentual: variacao,
      destaque,
    });
  }
  linhas.sort((a, b) => a.codigo.localeCompare(b.codigo, "pt-BR", { numeric: true }));

  const somaDe = (valores) => valores.reduce((soma, v) => soma + v, 0) / 100;
  const saldos = analiticas.map((a) => a.anterior + a.debitos - a.creditos);
  return {
    linhas,
    totais: {
      debitos: somaDe(analiticas.map((a) => a.debitos)),
      creditos: somaDe(analiticas.map((a) => a.creditos)),
      saldo_devedor: somaDe(saldos.filter((s) => s > 0)),
      saldo_credor: somaDe(saldos.filter((s) => s < 0).map((s) => -s)),
    },
  };
}
