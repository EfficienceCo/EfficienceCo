// S-2205 (alteração de dados cadastrais): valores iniciais, validação e payload. Espelha
// gerarXmlS2205 (backend/src/utils/esocial-xml.util.js). Sem React.
import { dataParaIso, hojeIso } from '../../../../../lib/esocial-tabelas.js';
import {
  DEPENDENTE_VAZIO,
  ENDERECO_VAZIO,
  montarDependentes,
  rotuloDoBloco,
  validarContato,
  validarDependentes,
  validarEndereco,
  validarImigrante,
  validarPessoais,
} from './blocos.js';
import { limparVazios } from './limpar-vazios.js';
import { valoresDe } from './preenchimento.js';
import {
  ROTULOS_VINCULO,
  montarVinculo,
  preencherVinculo,
  validarData,
  validarVinculo,
} from './vinculo.js';

export const FONTES = ['S-2200', 'S-2205', 'S-2206'];

const ROTULOS = { ...ROTULOS_VINCULO, dataAlteracao: 'Data da alteração' };
export const rotulo = (caminho) => ROTULOS[caminho] ?? rotuloDoBloco(caminho);

/** Nome do campo no 422 do gerador → rótulo da tela. */
export function rotuloDoCaminho(caminho) {
  return rotulo(caminho.replace(/^dadosAlteracao\.(empregador\.)?/, '').replace(/^funcionario\./, ''));
}

export const DEFICIENCIAS = {
  fisica: 'Física',
  visual: 'Visual',
  auditiva: 'Auditiva',
  mental: 'Mental',
  intelectual: 'Intelectual',
  reabilitado: 'Reabilitado ou readaptado',
};
const NOMES_DEFICIENCIAS = Object.keys(DEFICIENCIAS);

export function formInicial() {
  return {
    tpInsc: '1',
    nrInsc: '',
    cpf: '',
    tpRegTrab: '1',
    tpRegPrev: '1',
    dataAlteracao: '',
    funcionario: {
      nome: '',
      nomeSocial: '',
      sexo: '',
      racaCor: '',
      grauInstr: '',
      estadoCivil: '',
      paisNacionalidade: '105',
      endereco: ENDERECO_VAZIO,
      imigrante: { condicaoIngresso: '', tempoResidencia: '' },
      deficiencia: {
        ...Object.fromEntries(NOMES_DEFICIENCIAS.map((campo) => [campo, 'N'])),
        cota: '',
        observacao: '',
      },
      dependentes: [],
      contato: { telefone: '', email: '' },
    },
    // Grupos opcionais (não vão no payload).
    incluiDeficiencia: false,
    incluiContato: false,
  };
}

export function preencher(fontes) {
  const { funcionario, admissao, cadastral, contratual } = fontes;
  const pessoais = cadastral?.funcionario ?? admissao?.funcionario ?? {
    nome: funcionario?.nome,
    endereco: funcionario?.endereco,
  };
  return {
    ...preencherVinculo(fontes),
    ...valoresDe({ tpRegTrab: '', tpRegPrev: '' }, contratual ?? admissao?.dadosAdmissao ?? cadastral),
    funcionario: {
      ...valoresDe(formInicial().funcionario, { ...pessoais, dependentes: undefined }),
      dependentes: (pessoais.dependentes ?? []).map((dependente) => ({
        ...DEPENDENTE_VAZIO,
        ...valoresDe(DEPENDENTE_VAZIO, dependente),
      })),
    },
    incluiDeficiencia: Boolean(pessoais.deficiencia),
    incluiContato: Boolean(pessoais.contato),
  };
}

export function camposVisiveis({ tpRegPrev, tpRegTrab, dataAlteracao, funcionario, ...form }) {
  // Militar das Forças Armadas (regime 4) não informa contato nem deficiência.
  const militar = tpRegPrev === '4';
  const deficiencia = !militar && form.incluiDeficiencia;
  const alteracao = dataParaIso(dataAlteracao);
  return {
    contato: !militar && form.incluiContato,
    deficiencia,
    cota: deficiencia && tpRegTrab === '1' && Boolean(alteracao) && alteracao < '2026-10-26',
    imigrante: Boolean(funcionario.paisNacionalidade) && funcionario.paisNacionalidade !== '105',
    militar,
  };
}

export function montarPayload(form) {
  const v = camposVisiveis(form);
  const f = form.funcionario;
  const { deficiencia } = f;
  return {
    ...montarVinculo(form),
    tpRegTrab: form.tpRegTrab,
    tpRegPrev: form.tpRegPrev,
    dataAlteracao: form.dataAlteracao,
    funcionario: limparVazios({
      nome: f.nome.trim(),
      nomeSocial: f.nomeSocial.trim(),
      sexo: f.sexo,
      racaCor: f.racaCor,
      grauInstr: f.grauInstr,
      estadoCivil: f.estadoCivil,
      paisNacionalidade: f.paisNacionalidade || '105',
      endereco: limparVazios(f.endereco),
      imigrante: v.imigrante ? limparVazios(f.imigrante) : undefined,
      deficiencia: v.deficiencia
        ? limparVazios({
            ...deficiencia,
            cota: v.cota ? deficiencia.cota : '',
            observacao: deficiencia.observacao.trim(),
          })
        : undefined,
      dependentes: montarDependentes(f.dependentes, form),
      contato: v.contato ? limparVazios(f.contato) : undefined,
    }),
  };
}

export function validarFormulario(form) {
  const erros = {};
  const erro = (caminho, mensagem) => {
    erros[rotulo(caminho)] ??= mensagem;
  };
  const v = camposVisiveis(form);
  const f = form.funcionario;

  validarVinculo(form, erro);
  if (!form.tpRegTrab) erro('tpRegTrab', 'Escolha o regime.');
  if (!form.tpRegPrev) erro('tpRegPrev', 'Escolha o regime.');
  const alteracao = validarData(form.dataAlteracao, 'dataAlteracao', erro);
  if (alteracao > hojeIso(180)) erro('dataAlteracao', 'No máximo 180 dias no futuro.');

  validarPessoais(f, erro, { data: alteracao });
  if (f.nome.trim().length === 1) erro('nome', 'Informe o nome completo.');
  if (!v.militar || limparVazios(f.endereco)) validarEndereco(f.endereco, erro);
  if (v.imigrante) validarImigrante(f.imigrante, erro);
  if (v.contato) validarContato(f.contato, erro);
  validarDependentes(f.dependentes, erro, form);

  if (v.deficiencia) {
    const { cota, observacao } = f.deficiencia;
    for (const campo of NOMES_DEFICIENCIAS) {
      if (!f.deficiencia[campo]) erro(`deficiencia.${campo}`, 'Escolha Sim ou Não.');
    }
    if (v.cota && !cota) erro('deficiencia.cota', 'Escolha Sim ou Não.');
    if (v.cota && cota === 'S' && !NOMES_DEFICIENCIAS.some((campo) => f.deficiencia[campo] === 'S')) {
      erro('deficiencia.cota', 'Só conta para a cota quem tem alguma deficiência ou é reabilitado.');
    }
    if (observacao.trim().length > 255) erro('deficiencia.observacao', 'Máximo de 255 caracteres.');
  }
  return erros;
}
