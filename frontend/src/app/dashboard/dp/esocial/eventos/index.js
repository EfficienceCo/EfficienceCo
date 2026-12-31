import FormularioS2200 from '../FormularioS2200';
import FormularioS2230 from '../FormularioS2230';
import FormularioS2298 from '../FormularioS2298';
import * as s2200 from './s2200';
import * as s2230 from './s2230';
import * as s2298 from './s2298';

// Um item por evento com formulário. A página só conhece este registro.
// `ROTULOS` e `CAMINHOS` traduzem os campos do 422 para os nomes da tela.
export const EVENTOS_COM_FORMULARIO = {
  'S-2200': { ...s2200, titulo: 'S-2200 (Admissão)', Formulario: FormularioS2200 },
  'S-2230': { ...s2230, titulo: 'S-2230 (Afastamento temporário)', Formulario: FormularioS2230 },
  'S-2298': { ...s2298, titulo: 'S-2298 (Reintegração)', Formulario: FormularioS2298 },
};
