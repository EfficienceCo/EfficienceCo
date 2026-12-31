// S-1200 (remuneração do mês ou 13º): valores iniciais, validação e payload. Espelha
// gerarXmlS1200 (backend/src/utils/esocial-xml.util.js). Sem React.
import {
  CATEGORIAS_S2200,
  hojeIso,
  soDigitos,
} from '../../../../../lib/esocial-tabelas.js';
import {
  ESTABELECIMENTO_VAZIO,
  RUBRICA_VAZIA,
  comIndices,
  montarEstabelecimento,
  montarRubricas,
  rotuloDoDemonstrativo,
  temApuracaoIR,
  validarDias,
  validarEstabelecimento,
  validarIdentificadores,
  validarRubricas,
} from './demonstrativos.js';
import {
  INTERMITENTE_INICIAL,
  montarIntermitente,
  rotuloDoIntermitente,
  validarIntermitente,
} from './intermitente.js';
import { limparVazios } from './limpar-vazios.js';
import { valoresDe } from './preenchimento.js';
import {
  FONTES_DO_VINCULO,
  ROTULOS_VINCULO,
  montarVinculo,
  preencherVinculo,
  validarData,
  validarVinculo,
} from './vinculo.js';

// Da última remuneração vem só a estrutura: demonstrativos, lotações e rubricas, sem valores.
export const FONTES = [...FONTES_DO_VINCULO, 'S-1200'];

const ROTULOS = {
  ...ROTULOS_VINCULO,
  cpf: 'CPF do trabalhador',
  indApuracao: 'Tipo de apuração',
  perApur: 'Competência',
  nome: 'Nome do trabalhador',
  dataNascimento: 'Data de nascimento',
};

export const rotulo = (caminho) =>
  ROTULOS[caminho] ?? rotuloDoIntermitente(caminho) ?? rotuloDoDemonstrativo(caminho);

/** Nome do campo no 422 do gerador → rótulo da tela. */
export function rotuloDoCaminho(caminho) {
  return rotulo(comIndices(caminho).replace(/^dadosRemuneracao\.((empregador|infoComplementar)\.)?/, ''));
}

export const novaRemuneracao = () => ({ matricula: '', indSimples: '', grauExp: '', rubricas: [RUBRICA_VAZIA] });
export const novoEstabelecimento = () => ({
  ...ESTABELECIMENTO_VAZIO,
  qtdDiasAvulso: '',
  remuneracoes: [novaRemuneracao()],
});
const OCUPACAO_VAZIA = { codCBO: '', natAtividade: '', qtdDiasTrab: '' };
export const novoDemonstrativo = (ideDmDev = 'FOLHA') => ({
  ideDmDev,
  codCateg: '',
  estabelecimentos: [novoEstabelecimento()],
  infoComplCont: OCUPACAO_VAZIA,
});

export function formInicial() {
  return {
    tpInsc: '1',
    nrInsc: '',
    cpf: '',
    indApuracao: '1',
    perApur: '',
    semCadastro: false,
    nome: '',
    dataNascimento: '',
    intermitente: INTERMITENTE_INICIAL,
    demonstrativos: [novoDemonstrativo()],
  };
}

export function preencher(fontes) {
  const { funcionario, admissao, contratual, remuneracao } = fontes;
  const { matricula, codCateg, ...vinculo } = preencherVinculo(fontes);
  const local = contratual?.contrato?.localTrabalho ?? admissao?.dadosAdmissao?.localTrabalho;
  const complementar = remuneracao?.infoComplementar;

  let demonstrativos;
  if (remuneracao && String(remuneracao.indApuracao) === '1') {
    demonstrativos = estruturaDe(remuneracao.demonstrativos, { matricula, codCateg });
  } else if (codCateg) {
    const base = novoDemonstrativo();
    const [estabelecimento] = base.estabelecimentos;
    demonstrativos = [{
      ...base,
      codCateg,
      estabelecimentos: [{
        ...estabelecimento,
        ...valoresDe({ tpInsc: '', nrInsc: '' }, local),
        remuneracoes: [{ ...novaRemuneracao(), matricula: matricula ?? '' }],
      }],
    }];
  }

  return {
    ...valoresDe({ tpInsc: '', nrInsc: '' }, remuneracao?.empregador),
    ...vinculo,
    semCadastro: Boolean(complementar) || undefined,
    nome: funcionario?.nome ?? '',
    ...valoresDe({ nome: '', dataNascimento: '' }, complementar),
    demonstrativos,
  };
}

/** Valores e quantidades ficam em branco: os do mês passado não podem ir por engano. */
function estruturaDe(demonstrativos, { matricula, codCateg }) {
  return demonstrativos.map((dm) => {
    // A categoria do vínculo pode ter mudado depois da última remuneração.
    const doVinculo = dm.estabelecimentos.some((e) => e.remuneracoes.some((r) => r.matricula === matricula));
    return {
      ideDmDev: dm.ideDmDev,
      codCateg: (doVinculo && codCateg) || String(dm.codCateg),
      infoComplCont: { ...OCUPACAO_VAZIA, ...valoresDe({ codCBO: '', natAtividade: '' }, dm.infoComplCont) },
      estabelecimentos: dm.estabelecimentos.map((e) => ({
        ...novoEstabelecimento(),
        ...valoresDe(ESTABELECIMENTO_VAZIO, e),
        remuneracoes: e.remuneracoes.map((r) => ({
          ...novaRemuneracao(),
          ...valoresDe({ matricula: '', indSimples: '', grauExp: '' }, r),
          rubricas: r.rubricas.map((rubrica) => ({
            ...RUBRICA_VAZIA,
            ...valoresDe({ codigo: '', tabela: '', indApurIR: '' }, rubrica),
          })),
        })),
      })),
    };
  });
}

/** Competência da tela ("mm/aaaa" ou, no 13º, "aaaa") no formato do eSocial. Vazia se inválida. */
export function competenciaIso({ indApuracao, perApur }) {
  const texto = perApur.trim();
  if (indApuracao === '2') return /^2\d{3}$/.test(texto) ? texto : '';
  const [, mes, ano] = /^(0[1-9]|1[0-2])\/(2\d{3})$/.exec(texto) ?? [];
  return mes ? `${ano}-${mes}` : '';
}

const CATEGORIAS_COM_VINCULO = new Set(CATEGORIAS_S2200.map((c) => c.value));

export function camposVisiveis(form) {
  const mensal = form.indApuracao !== '2';
  return {
    mensal,
    intermitente: mensal && form.demonstrativos.some((dm) => dm.codCateg === '111'),
    apuracaoIR: temApuracaoIR(competenciaIso(form)),
  };
}

/** O que a categoria do demonstrativo pede. */
export function camposDaCategoria(codCateg, { indApuracao, semCadastro, tpInsc }) {
  const grauObrigatorio = /^([123]\d\d|731|734|738)$/.test(codCateg);
  const ocupacaoObrigatoria = semCadastro && /^(2\d\d|304|305|[457]\d\d|902)$/.test(codCateg);
  return {
    comVinculo: CATEGORIAS_COM_VINCULO.has(codCateg),
    matricula: !semCadastro,
    diasAvulso: indApuracao !== '2' && codCateg.startsWith('2'),
    grauObrigatorio,
    grauExposicao: grauObrigatorio || codCateg.startsWith('4'),
    ocupacaoObrigatoria,
    ocupacao: ocupacaoObrigatoria || (semCadastro && ['901', '903', '904'].includes(codCateg)),
    // Só o segurado especial, que é pessoa física, informa os dias do contribuinte individual.
    diasTrabalhados: indApuracao !== '2' && tpInsc === '2',
  };
}

// Só o que está na tela vai no payload: o gerador recusa grupo de outra categoria.
export function montarPayload(form) {
  const v = camposVisiveis(form);
  return {
    ...montarVinculo(form),
    indApuracao: form.indApuracao,
    perApur: competenciaIso(form),
    ...(form.semCadastro
      ? { infoComplementar: { nome: form.nome.trim(), dataNascimento: form.dataNascimento } }
      : {}),
    ...(v.intermitente ? { infoInterm: montarIntermitente(form) } : {}),
    demonstrativos: form.demonstrativos.map((dm) => {
      const c = camposDaCategoria(dm.codCateg, form);
      return limparVazios({
        ideDmDev: dm.ideDmDev.trim(),
        codCateg: dm.codCateg,
        estabelecimentos: dm.estabelecimentos.map((e) => ({
          ...montarEstabelecimento(e),
          ...(c.diasAvulso ? limparVazios({ qtdDiasAvulso: e.qtdDiasAvulso }) : {}),
          remuneracoes: e.remuneracoes.map((r) => ({
            ...limparVazios({
              matricula: c.matricula ? r.matricula.trim() : '',
              indSimples: r.indSimples,
              grauExp: c.grauExposicao ? r.grauExp : '',
            }),
            rubricas: montarRubricas(r.rubricas, { comApuracaoIR: v.apuracaoIR }),
          })),
        })),
        infoComplCont: c.ocupacao ? montarOcupacao(dm.infoComplCont, c) : undefined,
      });
    }),
  };
}

const montarOcupacao = ({ codCBO, natAtividade, qtdDiasTrab }, c) =>
  limparVazios({
    codCBO: soDigitos(codCBO),
    natAtividade: codCBO ? natAtividade : '',
    qtdDiasTrab: codCBO && c.diasTrabalhados && natAtividade === '2' ? qtdDiasTrab : '',
  });

export function validarFormulario(form) {
  const erros = {};
  const erro = (caminho, mensagem) => {
    erros[rotulo(caminho)] ??= mensagem;
  };
  const v = camposVisiveis(form);
  validarVinculo(form, erro);
  validarCompetencia(form, erro);

  if (form.semCadastro) {
    const nome = form.nome.trim();
    if (!nome) erro('nome', 'Obrigatório.');
    else if (nome.length < 2 || nome.length > 70) erro('nome', 'De 2 a 70 caracteres.');
    const nascimento = validarData(form.dataNascimento, 'dataNascimento', erro);
    if (nascimento && (nascimento < '1890-01-01' || nascimento > hojeIso())) {
      erro('dataNascimento', 'Data de nascimento inválida.');
    }
  }
  if (v.intermitente) validarIntermitente(form, erro, { mes: competenciaIso(form) });

  validarIdentificadores(form.demonstrativos, erro);
  form.demonstrativos.forEach((dm, i) => validarDemonstrativo(dm, `demonstrativos.${i}`, form, v, erro));
  return erros;
}

function validarCompetencia(form, erro) {
  const mensal = form.indApuracao !== '2';
  const competencia = competenciaIso(form);
  const hoje = hojeIso();
  if (!form.indApuracao) erro('indApuracao', 'Escolha o tipo.');
  if (!competencia) {
    erro('perApur', mensal ? 'Informe o mês e o ano (mm/aaaa).' : 'Informe o ano (aaaa).');
  } else if (competencia > hoje.slice(0, competencia.length)) erro('perApur', 'Não pode ser no futuro.');
  else if (!mensal && hoje < `${competencia}-12-01`) {
    erro('perApur', 'O 13º só pode ser enviado a partir de 1º de dezembro.');
  }
}

function validarDemonstrativo(dm, base, form, v, erro) {
  const c = camposDaCategoria(dm.codCateg, form);
  if (!dm.codCateg) erro(`${base}.codCateg`, 'Escolha a categoria.');
  else if (form.semCadastro && c.comVinculo) {
    erro(`${base}.codCateg`, 'Esta categoria precisa da admissão (S-2200) antes da remuneração.');
  }

  dm.estabelecimentos.forEach((e, j) => {
    const doEstabelecimento = `${base}.estabelecimentos.${j}`;
    validarEstabelecimento(e, doEstabelecimento, erro);
    if (c.diasAvulso) {
      validarDias(`${doEstabelecimento}.qtdDiasAvulso`, e.qtdDiasAvulso, erro, { obrigatorio: true });
    }
    e.remuneracoes.forEach((r, k) => {
      const daRemuneracao = `${doEstabelecimento}.remuneracoes.${k}`;
      const matricula = r.matricula.trim();
      if (c.matricula && c.comVinculo && !matricula) {
        erro(`${daRemuneracao}.matricula`, 'Obrigatória: a mesma informada na admissão.');
      } else if (c.matricula && matricula.length > 30) {
        erro(`${daRemuneracao}.matricula`, 'Máximo de 30 caracteres.');
      }
      if (c.grauObrigatorio && !r.grauExp) erro(`${daRemuneracao}.grauExp`, 'Escolha o grau.');
      validarRubricas(r.rubricas, daRemuneracao, erro, { comApuracaoIR: v.apuracaoIR });
    });
  });

  if (!c.ocupacao) return;
  const { codCBO, natAtividade, qtdDiasTrab } = dm.infoComplCont;
  if ((codCBO || natAtividade || c.ocupacaoObrigatoria) && soDigitos(codCBO).length !== 6) {
    erro(`${base}.infoComplCont.codCBO`, 'O CBO tem 6 dígitos.');
  }
  if (c.diasTrabalhados && natAtividade === '2') {
    validarDias(`${base}.infoComplCont.qtdDiasTrab`, qtdDiasTrab, erro);
  }
}
