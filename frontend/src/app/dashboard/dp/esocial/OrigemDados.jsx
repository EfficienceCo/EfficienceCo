import { formatarData } from '../../../../lib/formatadores';

// De onde vieram os dados do vínculo já preenchidos.
export default function OrigemDados({ origem }) {
  if (!origem) return null;

  const textos = {
    carregando: 'Buscando os dados da admissão deste funcionário...',
    preenchido: `Vínculo preenchido com a admissão (S-2200) aprovada em ${formatarData(origem.em)}. Confira: o que mudou depois dela não aparece aqui.`,
    'sem-admissao':
      'Este funcionário não tem admissão (S-2200) aprovada no sistema. Preencha os dados do vínculo.',
    erro: 'Não foi possível buscar a admissão deste funcionário. Preencha os dados do vínculo.',
  };
  const alerta = origem.estado === 'sem-admissao' || origem.estado === 'erro';

  return (
    <p
      role="status"
      className={`rounded-md px-3 py-2 text-sm ring-1 ${
        alerta ? 'bg-amber-50 text-amber-800 ring-amber-200' : 'bg-sky-50 text-sky-900 ring-sky-200'
      }`}
    >
      {textos[origem.estado]}
    </p>
  );
}
