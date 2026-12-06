import { STATUS_COLORS } from '../format';

/**
 * Shared status pill (C.21): one rounded chip for order/payment statuses
 * with the exact markup the four duplicated copies used — the same className
 * shape and the same neutral fallback for a status missing from
 * STATUS_COLORS. The text label always renders (DESIGN.md).
 */
export default function StatusPill({ label, status }: { label: string; status: string }) {
  const color = STATUS_COLORS[status] ?? 'bg-surface-raised text-text-secondary';
  return (
    <span className={`rounded-full px-3 py-1 text-xs font-medium ${color}`}>{label}</span>
  );
}
