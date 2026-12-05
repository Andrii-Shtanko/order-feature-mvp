import { Currency, OrderLineDto, OrderSnapshotDto } from '@order-mvp/shared';

/** Money formatting — currency symbol only, amounts always from a snapshot (INV-4). */

const SYMBOLS: Record<Currency, string> = {
  GBP: '£',
  EUR: '€',
};

export function formatMoney(amount: number, currency: Currency): string {
  const symbol = SYMBOLS[currency] ?? '';
  return `${symbol}${amount.toFixed(2)}`;
}

export function formatLineTotal(line: OrderLineDto): string {
  return formatMoney(line.lineTotal, line.currency);
}

/** Status pill colors map (DESIGN.md). */
export const STATUS_COLORS: Record<string, string> = {
  pending: 'bg-status-pending/10 text-status-pending',
  paid: 'bg-status-paid/10 text-status-paid',
  processing: 'bg-status-processing/10 text-status-processing',
  completed: 'bg-status-completed/10 text-status-completed',
  expired: 'bg-status-expired/10 text-status-expired',
  refunded: 'bg-status-refunded/10 text-status-refunded',
};

export function orderSummary(snapshot: OrderSnapshotDto): string {
  return `Order ${snapshot.id.slice(0, 8)} — ${formatMoney(snapshot.total, snapshot.currency)}`;
}
