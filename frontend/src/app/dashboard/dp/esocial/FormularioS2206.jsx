import {
  SIM_NAO,
  TP_PLANO_RP,
  TP_REG_PREV,
  dataParaIso,
} from '../../../../lib/esocial-tabelas';
import {
  Aviso,
  CamposCeletista,
  SecaoAprendiz,
  SecaoDuracao,
  SecaoFuncao,
  SecaoHorario,
  SecaoLocal,
  SecaoObservacoes,
  SecaoRemuneracao,
} from './blocos';
import { Campo, CampoSelect, Fieldset, ToggleGrupo, ligarCampos } from './campos';
import { camposVisiveis, rotulo } from './eventos/s2206';
import FieldsetVinculo from './FieldsetVinculo';

const DATA = 'dd/mm/aaaa';

export default function FormularioS2206(props) {
  const { form, setForm } = props;
  const campo = ligarCampos({ ...props, rotulo });
  const contrato = ligarCampos({ ...props, rotulo, raiz: 'contrato' });
  const alternar = (nome) => (valor) => setForm((atual) => ({ ...atual, [nome]: valor }));
  const visivel = camposVisiveis(form);

  const horario = (
    <SecaoHorario
      campo={contrato}
      codCateg={form.codCateg}
      data={dataParaIso(form.dataAlteracao)}
      descricao="Os tipos de jornada aceitos dependem da data da alteração."
    />
  );

  return (
    <>
      <Aviso>
        Este evento substitui todo o contrato do trabalhador no eSocial. Mude o que mudou e confira o
        resto: o que não estiver aqui deixa de constar.
      </Aviso>

      <FieldsetVinculo campo={campo} comCategoria>
        <CampoSelect {...campo('tpRegPrev')} obrigatorio opcoes={TP_REG_PREV} />
        <Campo {...campo('dataAdmissao')} obrigatorio placeholder={DATA} />
      </FieldsetVinculo>

      <Fieldset titulo="Alteração">
        <Campo {...campo('dataAlteracao')} obrigatorio placeholder={DATA} />
        <Campo
          {...campo('dataEfeitos')}
          placeholder={DATA}
          ajuda="Só se a mudança veio de lei, acordo, convenção ou sentença."
        />
        <Campo {...campo('descricaoAlteracao')} placeholder="Ex.: promoção" />
      </Fieldset>

      <Fieldset
        titulo="Cargo"
        descricao={visivel.estatutario ? 'Em cargo em comissão, deixe em branco e inclua a função.' : undefined}
      >
        <Campo {...contrato('cargo.nome', 'Nome do cargo')} obrigatorio={visivel.celetista} />
        <Campo {...contrato('cargo.cbo', 'CBO do cargo')} obrigatorio={visivel.celetista} />
        <CampoSelect
          {...contrato('acumulavel')}
          opcoes={SIM_NAO}
          ajuda="Só para órgão público, empresa pública e sociedade de economia mista."
        />
      </Fieldset>

      <SecaoFuncao campo={contrato} ativo={form.incluiFuncao} onToggle={alternar('incluiFuncao')} />

      {visivel.celetista ? (
        <>
          <Fieldset titulo="Regime CLT">
            <CamposCeletista campo={contrato} />
          </Fieldset>
          {visivel.aprendiz ? <SecaoAprendiz campo={contrato} /> : null}
          <SecaoRemuneracao campo={contrato} />
          <SecaoDuracao campo={contrato} />
          {visivel.temporario ? (
            <Fieldset titulo="Trabalho temporário">
              <Campo
                {...contrato('justificativaProrrogacao', 'Justificativa da prorrogação')}
                ajuda="Só quando a alteração é a prorrogação do contrato."
                className="sm:col-span-2 lg:col-span-3"
              />
            </Fieldset>
          ) : null}
        </>
      ) : null}

      {visivel.regimeProprio ? (
        <Fieldset titulo="Regime estatutário">
          <CampoSelect {...contrato('estatutario.tpPlanRP', 'Tipo de plano de RP')} obrigatorio opcoes={TP_PLANO_RP} />
          <CampoSelect {...contrato('estatutario.indTetoRGPS', 'Indicador de teto do RGPS')} obrigatorio opcoes={SIM_NAO} />
          <CampoSelect {...contrato('estatutario.indAbonoPerm', 'Indicador de abono permanência')} obrigatorio opcoes={SIM_NAO} />
        </Fieldset>
      ) : null}

      <SecaoLocal campo={contrato} codCateg={form.codCateg} />

      {visivel.horarioObrigatorio ? (
        horario
      ) : (
        <ToggleGrupo titulo="Horário contratual" ativo={form.incluiHorario} onToggle={alternar('incluiHorario')}>
          {horario}
        </ToggleGrupo>
      )}

      <Fieldset titulo="Alvará judicial">
        <Campo
          {...contrato('alvaraJudicial', 'Número do processo')}
          ajuda="Só para menor de 14 anos, ou menor de 16 que não seja aprendiz."
          className="sm:col-span-2"
        />
      </Fieldset>

      <SecaoObservacoes campo={contrato} />
    </>
  );
}
