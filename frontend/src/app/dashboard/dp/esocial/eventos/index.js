import FormularioS1200 from '../FormularioS1200';
import FormularioS2200 from '../FormularioS2200';
import FormularioS2205 from '../FormularioS2205';
import FormularioS2206 from '../FormularioS2206';
import FormularioS2230 from '../FormularioS2230';
import FormularioS2298 from '../FormularioS2298';
import FormularioS2299 from '../FormularioS2299';
import * as s1200 from './s1200';
import * as s2200 from './s2200';
import * as s2205 from './s2205';
import * as s2206 from './s2206';
import * as s2230 from './s2230';
import * as s2298 from './s2298';
import * as s2299 from './s2299';

// Um item por evento com formulário. A página só conhece este registro.
// `rotuloDoCaminho` traduz os campos do 422 para os nomes da tela.
export const EVENTOS_COM_FORMULARIO = {
  'S-2200': { ...s2200, titulo: 'S-2200 (Admissão)', Formulario: FormularioS2200 },
  'S-2205': { ...s2205, titulo: 'S-2205 (Alteração de dados cadastrais)', Formulario: FormularioS2205 },
  'S-2206': { ...s2206, titulo: 'S-2206 (Alteração de contrato de trabalho)', Formulario: FormularioS2206 },
  'S-2230': { ...s2230, titulo: 'S-2230 (Afastamento temporário)', Formulario: FormularioS2230 },
  'S-2298': { ...s2298, titulo: 'S-2298 (Reintegração)', Formulario: FormularioS2298 },
  'S-2299': { ...s2299, titulo: 'S-2299 (Desligamento)', Formulario: FormularioS2299 },
  'S-1200': { ...s1200, titulo: 'S-1200 (Remuneração)', Formulario: FormularioS1200 },
};
