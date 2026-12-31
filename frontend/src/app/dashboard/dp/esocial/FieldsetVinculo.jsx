import { CATEGORIAS_S2200, TP_INSC } from '../../../../lib/esocial-tabelas';
import { Campo, CampoSelect, Fieldset } from './campos';

// Eventos de quem já foi admitido só aceitam empregador com CNPJ ou CPF.
const TP_INSC_EMPREGADOR = TP_INSC.filter((tipo) => tipo.value === '1' || tipo.value === '2');

/** `children`: campos do vínculo que só o evento tem. */
export default function FieldsetVinculo({
  campo,
  titulo = 'Vínculo',
  descricao = 'Use os mesmos dados informados na admissão (S-2200).',
  comMatricula = true,
  comCategoria = false,
  children,
}) {
  return (
    <Fieldset titulo={titulo} descricao={descricao}>
      <CampoSelect {...campo('tpInsc')} opcoes={TP_INSC_EMPREGADOR} obrigatorio />
      <Campo {...campo('nrInsc')} obrigatorio />
      <Campo {...campo('cpf')} obrigatorio />
      {comMatricula ? <Campo {...campo('matricula')} obrigatorio /> : null}
      {comCategoria ? (
        <CampoSelect {...campo('codCateg')} opcoes={CATEGORIAS_S2200} obrigatorio className="lg:col-span-2" />
      ) : null}
      {children}
    </Fieldset>
  );
}
