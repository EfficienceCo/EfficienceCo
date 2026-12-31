import { formatarData } from '../../../../lib/formatadores';

const NOMES = {
  'S-2200': 'a admissão (S-2200)',
  'S-2205': 'a alteração cadastral (S-2205)',
  'S-2206': 'a alteração de contrato (S-2206)',
  'S-2298': 'a reintegração (S-2298)',
  'S-1200': 'as rubricas da última remuneração (S-1200)',
};

function textoDaOrigem({ estado, eventos }) {
  if (estado === 'carregando') return 'Buscando os dados deste funcionário...';
  if (estado === 'erro') {
    return 'Não foi possível buscar os eventos deste funcionário. Só o que está no cadastro veio preenchido.';
  }
  if (!eventos.length) {
    return 'Este funcionário não tem admissão (S-2200) aprovada no sistema. Só o que está no cadastro veio preenchido.';
  }
  const fontes = eventos.map(
    (e) => `${NOMES[e.tipo_evento]} aprovada em ${formatarData(e.aprovado_em || e.criado_em)}`,
  );
  return `Preenchido com ${new Intl.ListFormat('pt-BR').format(fontes)}. Confira: o que mudou fora do sistema não aparece aqui.`;
}

// De onde vieram os dados já preenchidos.
export default function OrigemDados({ origem }) {
  if (!origem) return null;
  const alerta = origem.estado === 'erro' || (origem.estado === 'pronto' && !origem.eventos.length);

  return (
    <p
      role="status"
      className={`rounded-md px-3 py-2 text-sm ring-1 ${
        alerta ? 'bg-amber-50 text-amber-800 ring-amber-200' : 'bg-sky-50 text-sky-900 ring-sky-200'
      }`}
    >
      {textoDaOrigem(origem)}
    </p>
  );
}
