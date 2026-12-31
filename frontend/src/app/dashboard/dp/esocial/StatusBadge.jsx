import { STATUS_EVENTO_META } from '../../../../lib/esocial-catalogo';

export default function StatusBadge({ status }) {
  const meta = STATUS_EVENTO_META[status] || STATUS_EVENTO_META.rascunho;
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${meta.classes}`}>
      {meta.label}
    </span>
  );
}
