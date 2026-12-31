import { TP_REINTEGRACAO } from '../../../../lib/esocial-tabelas';
import { Campo, CampoSelect, Fieldset, ligarCampos } from './campos';
import { ROTULOS } from './eventos/s2298';
import FieldsetVinculo from './FieldsetVinculo';

export default function FormularioS2298(props) {
  const { form } = props;
  const campo = ligarCampos({ ...props, rotulo: (nome) => ROTULOS[nome] });

  return (
    <>
      <FieldsetVinculo campo={campo} />

      <Fieldset titulo="Reintegração">
        <CampoSelect {...campo('tpReint')} opcoes={TP_REINTEGRACAO} obrigatorio className="lg:col-span-2" />
        {form.tpReint === '1' ? (
          <Campo {...campo('numeroProcesso')} placeholder="0000000-00.0000.0.00.0000" obrigatorio />
        ) : null}
        {form.tpReint === '2' ? (
          <Campo {...campo('leiAnistia')} placeholder="88781994" obrigatorio />
        ) : null}
      </Fieldset>

      <Fieldset titulo="Datas">
        <Campo
          {...campo('dataDesligamento')}
          placeholder="dd/mm/aaaa"
          ajuda="Só para conferir a ordem das datas. Não vai no XML."
          obrigatorio
        />
        <Campo {...campo('dataRetorno')} placeholder="dd/mm/aaaa" obrigatorio />
        <Campo
          {...campo('dataEfeito')}
          placeholder="dd/mm/aaaa"
          ajuda="A partir de quando a remuneração é devida: depois do desligamento e até o retorno."
          obrigatorio
        />
      </Fieldset>
    </>
  );
}
