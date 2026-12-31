import { PAISES } from '../../../../lib/esocial-paises';
import {
  CATEGORIAS_ESTATUTARIAS,
  CATEGORIAS_S2200,
  ESTADO_CIVIL,
  HIPOTESE_TEMPORARIO,
  IND_ADMISSAO,
  MOTIVOS_AFASTAMENTO,
  MOTIVOS_DESLIGAMENTO,
  SIM_NAO,
  TP_ADMISSAO,
  TP_INSC,
  TP_PLANO_RP,
  TP_PROVIMENTO,
  TP_REG_PREV,
  TP_REG_TRAB,
  dataParaIso,
} from '../../../../lib/esocial-tabelas';
import {
  CamposCeletista,
  CamposEndereco,
  CamposPessoais,
  SecaoAprendiz,
  SecaoContato,
  SecaoDependentes,
  SecaoDuracao,
  SecaoFuncao,
  SecaoHorario,
  SecaoLocal,
  SecaoObservacoes,
  SecaoRemuneracao,
  TP_INSC_CNPJ_CPF,
} from './blocos';
import { Campo, CampoSelect, Fieldset, ToggleGrupo, ligarCampos } from './campos';
import { DEPENDENTE_VAZIO, rotuloDoBloco } from './eventos/blocos';

const DATA = 'dd/mm/aaaa';

export default function FormularioS2200(props) {
  const { form, setForm } = props;
  const pessoal = ligarCampos({ ...props, rotulo: rotuloDoBloco, raiz: 'funcionario' });
  const contrato = ligarCampos({ ...props, rotulo: rotuloDoBloco, raiz: 'dadosAdmissao' });
  const alternar = (campo) => (valor) => setForm((atual) => ({ ...atual, [campo]: valor }));

  const { dependentes } = form.funcionario;
  const { onChange: alterarDependentes } = pessoal('dependentes');
  const a = form.dadosAdmissao;
  const estatutaria = CATEGORIAS_ESTATUTARIAS.has(a.codCateg);

  function handleSelecionarCategoria(valor) {
    setForm((atual) => ({
      ...atual,
      dadosAdmissao: {
        ...atual.dadosAdmissao,
        codCateg: valor,
        // deriva o regime trabalhista da categoria (o gerador rejeita divergência)
        tpRegTrab: CATEGORIAS_ESTATUTARIAS.has(valor) ? '2' : '1',
      },
    }));
  }

  return (
    <>
      <Fieldset titulo="Trabalhador">
        <Campo {...pessoal('cpf')} obrigatorio placeholder="Somente números" />
        <CamposPessoais campo={pessoal} />
        <Campo {...pessoal('dataNascimento')} obrigatorio placeholder={DATA} />
        <CampoSelect {...pessoal('estadoCivil')} opcoes={ESTADO_CIVIL} />
        <CampoSelect
          {...pessoal('paisNascimento')}
          opcoes={PAISES}
          placeholder="105 — Brasil"
          ajuda="Nesta versão só é possível admitir trabalhador nascido no Brasil."
        />
        <CampoSelect {...pessoal('paisNacionalidade')} opcoes={PAISES} placeholder="105 — Brasil" />
      </Fieldset>

      <Fieldset titulo="Endereço">
        <CamposEndereco campo={pessoal} />
      </Fieldset>

      <SecaoContato campo={pessoal} ativo={form.incluiContato} onToggle={alternar('incluiContato')} />

      <SecaoDependentes
        campo={pessoal}
        dependentes={dependentes}
        comSexo={a.tpRegPrev === '2'}
        onAdicionar={() => alterarDependentes([...dependentes, DEPENDENTE_VAZIO])}
        onRemover={(indice) => alterarDependentes(dependentes.filter((_, i) => i !== indice))}
      />

      <Fieldset titulo="Vínculo">
        <CampoSelect {...contrato('empregador.tpInsc')} obrigatorio opcoes={TP_INSC} />
        <Campo {...contrato('empregador.nrInsc')} obrigatorio placeholder="CNPJ/CPF" />
        <Campo {...contrato('matricula')} obrigatorio />
        <CampoSelect
          {...contrato('codCateg')}
          obrigatorio
          opcoes={CATEGORIAS_S2200}
          onChange={handleSelecionarCategoria}
        />
        <CampoSelect
          {...contrato('tpRegTrab')}
          obrigatorio
          disabled
          opcoes={TP_REG_TRAB}
          ajuda="Definido automaticamente pela categoria selecionada."
        />
        <Campo {...contrato('dataAdmissao')} obrigatorio placeholder={DATA} />
        <CampoSelect {...contrato('tpRegPrev')} obrigatorio opcoes={TP_REG_PREV} />
        <CampoSelect {...contrato('cadIni')} obrigatorio opcoes={SIM_NAO} />
      </Fieldset>

      {!estatutaria ? (
        <Fieldset titulo="Regime CLT (infoCeletista)">
          <CampoSelect {...contrato('tpAdmissao', 'Tipo de admissão')} obrigatorio opcoes={TP_ADMISSAO} />
          <CampoSelect {...contrato('indAdmissao', 'Indicativo de admissão')} obrigatorio opcoes={IND_ADMISSAO} />
          {a.indAdmissao === '3' ? (
            <Campo {...contrato('nrProcTrab', 'Processo trabalhista')} obrigatorio placeholder="20 dígitos" />
          ) : null}
          <CamposCeletista campo={contrato} />
        </Fieldset>
      ) : (
        <Fieldset titulo="Regime estatutário (infoEstatutario)">
          <CampoSelect {...contrato('estatutario.tpProv', 'Tipo de provimento')} obrigatorio opcoes={TP_PROVIMENTO} />
          <Campo {...contrato('estatutario.dataExercicio', 'Data de exercício')} obrigatorio placeholder={DATA} />
          {a.tpRegPrev === '2' ? (
            <>
              <CampoSelect {...contrato('estatutario.indTetoRGPS', 'Indicador de teto do RGPS')} obrigatorio opcoes={SIM_NAO} />
              <CampoSelect {...contrato('estatutario.tpPlanRP', 'Tipo de plano de RP')} opcoes={TP_PLANO_RP} />
              <CampoSelect {...contrato('estatutario.indAbonoPerm', 'Indicador de abono permanência')} opcoes={SIM_NAO} />
              <Campo {...contrato('estatutario.dataInicioAbono', 'Data de início do abono')} placeholder={DATA} />
            </>
          ) : null}
        </Fieldset>
      )}

      {!estatutaria ? (
        <>
          <ToggleGrupo titulo="Opção pelo FGTS" ativo={form.incluiFgts} onToggle={alternar('incluiFgts')}>
            <Fieldset titulo="FGTS">
              <Campo {...contrato('fgts.dataOpcao', 'Data de opção pelo FGTS')} placeholder={DATA} />
            </Fieldset>
          </ToggleGrupo>

          {a.codCateg === '103' ? <SecaoAprendiz campo={contrato} /> : null}
          {a.codCateg === '106' ? <SecaoTemporario campo={contrato} /> : null}
        </>
      ) : null}

      <Fieldset titulo="Cargo">
        <Campo {...contrato('cargo.nome', 'Nome do cargo')} obrigatorio />
        <Campo {...contrato('cargo.cbo', 'CBO do cargo')} obrigatorio />
        <Campo {...contrato('cargo.dataIngresso', 'Data de ingresso no cargo')} placeholder={DATA} />
      </Fieldset>

      <SecaoFuncao campo={contrato} ativo={form.incluiFuncao} onToggle={alternar('incluiFuncao')} />

      {/* Remuneração e duração só existem para o regime celetista — o gerador
          rejeita esses grupos quando a categoria é estatutária (tpRegTrab=2). */}
      {!estatutaria ? (
        <>
          <SecaoRemuneracao campo={contrato} />
          <SecaoDuracao campo={contrato} comClausula />
        </>
      ) : null}

      <SecaoLocal campo={contrato} codCateg={a.codCateg} />

      <SecaoHorario campo={contrato} codCateg={a.codCateg} data={dataParaIso(a.dataAdmissao)} />

      <SecaoObservacoes campo={contrato} />

      <ToggleGrupo titulo="Afastamento" ativo={form.incluiAfastamento} onToggle={alternar('incluiAfastamento')}>
        <Fieldset titulo="Afastamento">
          <Campo {...contrato('afastamento.dataInicio', 'Data de início')} obrigatorio placeholder={DATA} />
          <CampoSelect {...contrato('afastamento.codMotivo', 'Motivo')} obrigatorio opcoes={MOTIVOS_AFASTAMENTO} />
        </Fieldset>
      </ToggleGrupo>

      <ToggleGrupo titulo="Desligamento" ativo={form.incluiDesligamento} onToggle={alternar('incluiDesligamento')}>
        <Fieldset titulo="Desligamento">
          <Campo {...contrato('desligamento.data', 'Data')} obrigatorio placeholder={DATA} />
          <CampoSelect {...contrato('desligamento.motivo', 'Motivo')} obrigatorio opcoes={MOTIVOS_DESLIGAMENTO} />
        </Fieldset>
      </ToggleGrupo>
    </>
  );
}

function SecaoTemporario({ campo }) {
  const base = 'trabalhadorTemporario';
  const hipotese = campo(`${base}.hipoteseLegal`, 'Hipótese legal');
  return (
    <Fieldset titulo="Trabalho temporário" descricao="O tomador é a empresa onde o temporário vai trabalhar.">
      <CampoSelect {...hipotese} obrigatorio opcoes={HIPOTESE_TEMPORARIO} />
      <CampoSelect
        {...campo(`${base}.estabelecimentoVinculo.tpInsc`, 'Tipo de inscrição do tomador')}
        obrigatorio
        opcoes={TP_INSC_CNPJ_CPF}
      />
      <Campo {...campo(`${base}.estabelecimentoVinculo.nrInsc`, 'Número de inscrição do tomador')} obrigatorio />
      <Campo
        {...campo(`${base}.justificativa`, 'Justificativa da contratação')}
        obrigatorio
        className="sm:col-span-2 lg:col-span-3"
      />
      {hipotese.value === '1' ? (
        <Campo
          {...campo(`${base}.trabalhadoresSubstituidos`, 'CPF de quem será substituído')}
          obrigatorio
          ajuda="Se for mais de um, separe por vírgula."
          className="sm:col-span-2 lg:col-span-3"
        />
      ) : null}
    </Fieldset>
  );
}
