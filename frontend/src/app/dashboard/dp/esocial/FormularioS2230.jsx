import { ONUS_REMUNERACAO, SIM_NAO, TP_ACID_TRANSITO } from '../../../../lib/esocial-tabelas';
import { Campo, CampoSelect, Fieldset, ligarCampos } from './campos';
import { ROTULOS, TIPO_INFORMACAO, camposVisiveis, motivosDaCategoria } from './eventos/s2230';
import FieldsetVinculo from './FieldsetVinculo';

export default function FormularioS2230(props) {
  const { form } = props;
  const campo = ligarCampos({ ...props, rotulo: (nome) => ROTULOS[nome] });
  const visivel = camposVisiveis(form);

  return (
    <>
      <FieldsetVinculo campo={campo} comCategoria />

      <Fieldset titulo="Afastamento">
        <CampoSelect
          {...campo('tipoInformacao')}
          onChange={(valor) => campo('tipoInformacao').onChange(valor || 'inicio')}
          opcoes={TIPO_INFORMACAO}
          obrigatorio
          className="lg:col-span-3"
        />
        {visivel.inicio ? (
          <>
            <Campo {...campo('dataInicio')} placeholder="dd/mm/aaaa" obrigatorio />
            <CampoSelect
              {...campo('motivo')}
              opcoes={motivosDaCategoria(form.codCateg, form.motivo)}
              obrigatorio
              className="lg:col-span-2"
            />
          </>
        ) : null}
        {visivel.termino ? (
          <Campo {...campo('dataFim')} placeholder="dd/mm/aaaa" obrigatorio />
        ) : null}

        {visivel.doenca ? (
          <>
            <CampoSelect {...campo('mesmoMotivo')} opcoes={SIM_NAO} />
            <CampoSelect
              {...campo('tipoAcidenteTransito')}
              opcoes={TP_ACID_TRANSITO}
              placeholder="Não foi acidente de trânsito"
            />
          </>
        ) : null}

        {visivel.ferias ? (
          <>
            <Campo
              {...campo('aquisitivoInicio')}
              placeholder="dd/mm/aaaa"
              ajuda="Obrigatório para celetista, em férias a partir de 19/07/2021."
            />
            <Campo {...campo('aquisitivoFim')} placeholder="dd/mm/aaaa" />
          </>
        ) : null}

        {visivel.mandatoSindical ? (
          <>
            <Campo {...campo('cnpjSindicato')} obrigatorio />
            <CampoSelect {...campo('onusSindicato')} opcoes={ONUS_REMUNERACAO} obrigatorio />
          </>
        ) : null}

        {visivel.mandatoEletivo ? (
          <Campo {...campo('cnpjMandato')} ajuda="Obrigatório só para empregador da administração pública." />
        ) : null}
        {visivel.remuneradoPeloCargo ? (
          <CampoSelect {...campo('remuneradoPeloCargo')} opcoes={SIM_NAO} />
        ) : null}

        {visivel.inicio ? (
          <Campo
            {...campo('observacao')}
            obrigatorio={form.motivo === '21'}
            ajuda="Não informe CID, diagnóstico nem outro dado de saúde."
            className="sm:col-span-2 lg:col-span-3"
          />
        ) : null}
      </Fieldset>
    </>
  );
}
