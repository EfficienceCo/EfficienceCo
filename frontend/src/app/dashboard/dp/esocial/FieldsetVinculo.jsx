import { CATEGORIAS_S2200, TP_INSC } from '../../../../lib/esocial-tabelas';
import { Campo, CampoSelect, Fieldset } from './campos';

// Eventos de quem já foi admitido só aceitam empregador com CNPJ ou CPF.
const TP_INSC_EMPREGADOR = TP_INSC.filter((tipo) => tipo.value === '1' || tipo.value === '2');

export default function FieldsetVinculo({ campo, comCategoria = false }) {
  return (
    <Fieldset titulo="Vínculo" descricao="Use os mesmos dados informados na admissão (S-2200).">
      <CampoSelect {...campo('tpInsc')} opcoes={TP_INSC_EMPREGADOR} obrigatorio />
      <Campo {...campo('nrInsc')} obrigatorio />
      <Campo {...campo('cpf')} obrigatorio />
      <Campo {...campo('matricula')} obrigatorio />
      {comCategoria ? (
        <CampoSelect {...campo('codCateg')} opcoes={CATEGORIAS_S2200} obrigatorio className="lg:col-span-2" />
      ) : null}
    </Fieldset>
  );
}
