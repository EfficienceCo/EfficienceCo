const CORES = {
  neutro: 'border-zinc-300 border-t-zinc-700',
  claro: 'border-white/40 border-t-white',
  azul: 'border-slate-300 border-t-sky-600',
};

export default function Spinner({ cor = 'neutro' }) {
  return (
    <span aria-hidden="true" className={`h-4 w-4 animate-spin rounded-full border-2 ${CORES[cor]}`} />
  );
}
