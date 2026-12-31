import FormularioS2200 from '../FormularioS2200';
import * as s2200 from './s2200';

// Um item por evento com formulário. A página só conhece este registro.
export const EVENTOS_COM_FORMULARIO = {
  'S-2200': { ...s2200, titulo: 'S-2200 (Admissão)', Formulario: FormularioS2200 },
};
