import {
  Country,
  Currency,
  OrderLineDto,
  OrderSnapshotDto,
  OrderStatus,
  PaymentStatus,
} from '@order-mvp/shared';

/**
 * Shared snapshot mapping (C.19): one implementation of the DB records ->
 * OrderSnapshotDto mapping used by the buyer order view (orders/service),
 * the admin detail (orders/service), the payment seam snapshots
 * (payments/service) and the checkout creation snapshot (checkout/service).
 *
 * INV-4: every amount here is server-calculated from trusted records —
 * never from client input. Totals are sums of the already 2dp-rounded
 * per-line amounts, each half-up re-rounded via `Number((x).toFixed(2))`
 * exactly as the pre-refactor copies did, so responses are identical.
 */

/** One order line as stored in order_lines (numeric columns come back as strings). */
export interface OrderLineDbRow {
  product_id: string;
  name: string;
  category: string | null;
  qty: number;
  qty_in_stock: number;
  backordered_qty: number;
  unit_price: string;
  discount: string;
  vat: string;
  line_total: string;
}

/** Order header fields the mapper needs (column names as queried from the DB). */
export interface OrderHeaderDbRow {
  id: string;
  customer_id: string;
  email: string;
  country: string;
  currency: string;
  status: string;
  coupon_id: string | null;
  coupon_code: string | null;
  created_at: Date;
  expires_at: Date;
}

/** Totals override for callers that own their totals (the pricing engine). */
export interface OrderTotals {
  subtotal: number;
  discountTotal: number;
  vatTotal: number;
  total: number;
  delivery: number;
}

export interface MapOrderSnapshotInput {
  id: string;
  customerId: string;
  email: string;
  country: string;
  currency: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  couponId: string | null;
  couponCode: string | null;
  lines: OrderLineDto[];
  refundRequested: boolean;
  createdAt: string;
  expiresAt: string;
  /** Omitted: totals are reduced from the lines (DB-backed snapshots). */
  totals?: OrderTotals;
}

/** Maps stored order_lines rows onto the snapshot line DTO shape. */
export function mapOrderLineDbRows(rows: OrderLineDbRow[], currency: string): OrderLineDto[] {
  return rows.map((row) => ({
    productId: row.product_id,
    name: row.name,
    category: row.category,
    qty: row.qty,
    qtyInStock: row.qty_in_stock,
    backorderedQty: row.backordered_qty,
    currency: currency as Currency,
    unitPrice: Number(row.unit_price),
    discount: Number(row.discount),
    vat: Number(row.vat),
    lineTotal: Number(row.line_total),
  }));
}

/** Maps a DB order row (plus its mapped lines) onto the buyer snapshot DTO. */
export function mapOrderSnapshot(input: MapOrderSnapshotInput): OrderSnapshotDto {
  const { lines, totals } = input;

  return {
    id: input.id,
    customerId: input.customerId,
    email: input.email,
    country: input.country as Country,
    currency: input.currency as Currency,
    status: input.status,
    paymentStatus: input.paymentStatus,
    couponId: input.couponId,
    couponCode: input.couponCode,
    lines,
    // Server-owned, derived from the stored line snapshot (INV-4): gross
    // per-line amounts before discount/VAT/delivery, summed at 2 dp.
    subtotal:
      totals?.subtotal ??
      Number(lines.reduce((s, l) => s + Number((l.unitPrice * l.qty).toFixed(2)), 0).toFixed(2)),
    discountTotal: totals?.discountTotal ?? Number(lines.reduce((s, l) => s + l.discount, 0).toFixed(2)),
    vatTotal: totals?.vatTotal ?? Number(lines.reduce((s, l) => s + l.vat, 0).toFixed(2)),
    total: totals?.total ?? Number(lines.reduce((s, l) => s + l.lineTotal, 0).toFixed(2)),
    delivery: totals?.delivery ?? 0,
    refundRequested: input.refundRequested,
    createdAt: input.createdAt,
    expiresAt: input.expiresAt,
  };
}

/** Convenience overload for DB-backed snapshots: order row + line rows. */
export function mapOrderSnapshotFromDb({
  order,
  lines,
  status,
  paymentStatus,
  refundRequested = false,
}: {
  order: OrderHeaderDbRow;
  lines: OrderLineDbRow[];
  status?: OrderStatus;
  paymentStatus: PaymentStatus;
  refundRequested?: boolean;
}): OrderSnapshotDto {
  return mapOrderSnapshot({
    id: order.id,
    customerId: order.customer_id,
    email: order.email,
    country: order.country,
    currency: order.currency,
    status: status ?? (order.status as OrderStatus),
    paymentStatus,
    couponId: order.coupon_id,
    couponCode: order.coupon_code,
    lines: mapOrderLineDbRows(lines, order.currency),
    refundRequested,
    createdAt: order.created_at.toISOString(),
    expiresAt: order.expires_at.toISOString(),
  });
}
