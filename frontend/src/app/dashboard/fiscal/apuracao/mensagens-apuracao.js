// Mensagens da tela de Apuração do Simples (FRONT-APUR-1).
//
// Regra do produto: o contador nunca vê código interno (FATOR_R_SEM_FOLHA,
// snake_case) nem texto em inglês do axios. A API devolve `{ erro }` com um
// código em MAIÚSCULAS (os 422 do cálculo e o 409 FOLHA_PENDENTE) ou com uma
// frase em português (os demais). Aqui o código vira texto; a frase passa como
// vem; e qualquer código que a tela ainda não conheça cai numa mensagem
// genérica, nunca no próprio código.

export const MESES = [
  { value: 1, label: 'Janeiro' },
  { value: 2, label: 'Fevereiro' },
  { value: 3, label: 'Março' },
  { value: 4, label: 'Abril' },
  { value: 5, label: 'Maio' },
  { value: 6, label: 'Junho' },
  { value: 7, label: 'Julho' },
  { value: 8, label: 'Agosto' },
  { value: 9, label: 'Setembro' },
  { value: 10, label: 'Outubro' },
  { value: 11, label: 'Novembro' },
  { value: 12, label: 'Dezembro' },
];

export const MENSAGEM_ERRO_GENERICA =
  'Não foi possível concluir a operação. Tente novamente; se o problema continuar, fale com o suporte.';
export const MENSAGEM_SESSAO_EXPIRADA = 'Sua sessão expirou. Entre novamente no sistema para continuar.';
export const MENSAGEM_SEM_CONEXAO =
  'Não foi possível falar com o servidor. Confira sua conexão e tente novamente.';

// Código em MAIÚSCULAS ou frase que cita campo da API (snake_case, ex.: "valor_editado").
const CODIGO_INTERNO = /^[A-Z][A-Z0-9_]{2,}$|[a-z]+(_[a-z0-9]+)+/;

// "2026-06-15" -> "15/06/2026". Sem Date: evita virar o dia anterior por fuso.
export function formatarDataIso(data) {
  const partes = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(data ?? ''));
  return partes ? `${partes[3]}/${partes[2]}/${partes[1]}` : '';
}

// "2026-06-15" ou "2026-06" -> "Junho/2026".
export function formatarCompetenciaIso(data) {
  const partes = /^(\d{4})-(\d{2})/.exec(String(data ?? ''));
  const rotulo = partes ? MESES[Number(partes[2]) - 1]?.label : null;
  return rotulo ? `${rotulo}/${partes[1]}` : '';
}

// O motivo da pendência da folha (DAS-3) lista os meses como AAAA-MM. Na tela
// vira MM/AAAA, menos os nomes de pasta ("Folha/2026-05"), que o contador
// procura no computador do escritório exatamente assim.
export function formatarMotivoFolha(motivo) {
  return String(motivo ?? '').replace(
    /(Folha\/)?(\d{4})-(\d{2})(?!\d)/g,
    (trecho, pasta, ano, mes) => (pasta ? trecho : `${mes}/${ano}`),
  );
}

export const TEXTO_FOLHA_PENDENTE_PADRAO =
  'A folha de pagamento dos 12 meses anteriores ainda não está confirmada. Confira na tela de Folha se todas as planilhas foram enviadas e processadas.';

// Texto da pendência da folha (corpo do 409 FOLHA_PENDENTE e `bloqueio_folha`).
export function textoPendenciaFolha(corpo) {
  const motivo = formatarMotivoFolha(corpo?.motivo).trim();
  return motivo || TEXTO_FOLHA_PENDENTE_PADRAO;
}

// Cada entrada: titulo (cartão com título) ou só a mensagem (faixa simples).
// `tom`: 'ambar' é o que o contador resolve; 'vermelho' é o que o sistema recusa.
const ERROS_CONHECIDOS = {
  FATOR_R_SEM_FOLHA: () => ({
    titulo: 'Não foi possível calcular o Fator R',
    mensagem:
      'Importe as folhas de pagamento dos 12 meses anteriores à competência e tente calcular novamente.',
    tom: 'ambar',
    icone: 'alerta',
  }),
  REGIME_NAO_SUPORTADO: () => ({
    titulo: 'Regime não suportado',
    mensagem: 'Este cliente não está no Simples Nacional.',
    tom: 'vermelho',
    icone: 'recusa',
  }),
  COMPETENCIA_NAO_FECHADA: (corpo) => ({
    titulo: 'Competência ainda não fechou',
    mensagem: `O DAS só pode ser apurado depois que o mês termina — a receita e a RBT12 de um período em aberto ficariam incompletas. Escolha uma competência até ${
      formatarCompetenciaIso(corpo?.competencia_maxima) || 'o mês passado'
    }.`,
    tom: 'ambar',
    icone: 'relogio',
  }),
  RBT12_ACIMA_DO_LIMITE: () => ({
    titulo: 'Receita acima do limite do Simples Nacional',
    mensagem:
      'A receita bruta dos últimos 12 meses (RBT12) passou de R$ 4,8 milhões, o teto do Simples Nacional. O sistema não calcula o DAS acima do teto: verifique se o cliente precisa ser desenquadrado do Simples.',
    tom: 'vermelho',
    icone: 'recusa',
  }),
  PERIODO_ANTERIOR_AO_INICIO_ATIVIDADE: (corpo) => {
    const data = formatarDataIso(corpo?.data_inicio_atividade);
    const primeira = formatarCompetenciaIso(corpo?.data_inicio_atividade);
    return {
      titulo: 'Competência anterior ao início de atividade',
      mensagem: `A competência escolhida é anterior ao início de atividade do cliente${
        data ? ` (${data})` : ''
      }, então não há DAS a apurar.${primeira ? ` Escolha uma competência a partir de ${primeira}.` : ''}`,
      tom: 'ambar',
      icone: 'relogio',
    };
  },
  ANEXO_INVALIDO: () => ({
    titulo: 'Cliente sem Anexo do Simples definido',
    mensagem:
      'O cadastro deste cliente não tem um Anexo do Simples Nacional válido. Informe o Anexo em Clientes e calcule novamente.',
    tom: 'ambar',
    icone: 'alerta',
  }),
  RBT12_INVALIDO: () => ({
    titulo: 'Receita dos 12 meses inválida',
    mensagem:
      'A receita dos últimos 12 meses (RBT12) calculada para este cliente é inválida. Confira as notas fiscais e o histórico de receita do cadastro e calcule novamente.',
    tom: 'vermelho',
    icone: 'recusa',
  }),
  RECEITA_MES_INVALIDA: () => ({
    titulo: 'Receita da competência inválida',
    mensagem:
      'A receita da competência calculada para este cliente é inválida. Confira as notas fiscais do mês e calcule novamente.',
    tom: 'vermelho',
    icone: 'recusa',
  }),
  FOLHA12_INVALIDA: () => ({
    titulo: 'Folha dos 12 meses inválida',
    mensagem:
      'A folha dos últimos 12 meses, usada no Fator R, calculada para este cliente é inválida. Confira as folhas de pagamento importadas e calcule novamente.',
    tom: 'vermelho',
    icone: 'recusa',
  }),
  FOLHA_PENDENTE: (corpo) => ({
    titulo: 'Folha de pagamento pendente',
    mensagem: textoPendenciaFolha(corpo),
    tom: 'ambar',
    icone: 'alerta',
  }),
};

// Traduz o erro de uma chamada da API para o que a tela mostra.
// Devolve { codigo, titulo, mensagem, tom, icone }: `titulo` só existe nos erros
// conhecidos (a tela os mostra como cartão); `mensagem` sempre é português.
export function descreverErroApuracao(error, fallback = MENSAGEM_ERRO_GENERICA) {
  const resposta = error?.response;

  // Sem resposta é rede fora do ar ou timeout: o axios só traz inglês.
  if (!resposta) {
    return { codigo: null, mensagem: MENSAGEM_SEM_CONEXAO, tom: 'vermelho' };
  }

  // O middleware de autenticação responde "Token invalido" (sem acento) em 401.
  if (resposta.status === 401) {
    return { codigo: null, mensagem: MENSAGEM_SESSAO_EXPIRADA, tom: 'vermelho' };
  }

  const corpo = resposta.data && typeof resposta.data === 'object' ? resposta.data : {};
  const erro = typeof corpo.erro === 'string' ? corpo.erro.trim() : '';

  if (ERROS_CONHECIDOS[erro]) {
    return { codigo: erro, tom: 'vermelho', ...ERROS_CONHECIDOS[erro](corpo) };
  }

  // O backend escreve as demais recusas em português ("Apuração já aprovada não
  // pode ser editada"). Código em MAIÚSCULAS que a tela não conhece, ou frase
  // com nome de campo da API, nunca vai para o contador.
  if (erro && !CODIGO_INTERNO.test(erro)) {
    return { codigo: null, mensagem: erro, tom: 'vermelho' };
  }

  return { codigo: null, mensagem: fallback, tom: 'vermelho' };
}

// Versão em uma linha, para as faixas dentro de cartões e modais.
export function obterMensagemErro(error, fallback) {
  const { titulo, mensagem } = descreverErroApuracao(error, fallback);
  return titulo ? `${titulo}. ${mensagem}` : mensagem;
}
