import { Pool, PoolClient } from 'pg';
import { Country, Currency, OrderSnapshotDto } from '@order-mvp/shared';
import { withTransaction } from '../../db/pool';
import { conflict, notFound, unprocessable } from '../../http/errors';
import { Clock } from '../../time/clock';

/**
 * Payment service (S2) — the simulated payment seam.
 *
 * One transaction per successful payment (OQ-2): lock the order row, check
 * the expiry deadline against the injected clock (INV-3), insert the `paid`
 * payment (partial unique index guards a second success, INV-1), flip the
 * order to `paid`, consume the reservation (stock stays decremented from
 * S1 checkout, REQ-33), persist the notification intent (REQ-38, INV-6) and
 * write the pending → paid history row. The snapshot returns only after
 * COMMIT — confirmation never waits for email delivery (REQ-34, INV-7).
 *
 * Simulated failure is a pure rejection: nothing is written, the order
 * stays `pending` and another attempt is allowed until expiry (REQ-30/31).
 */

export const PAYMENT_FAILED_MESSAGE =
  'Payment failed. You can try again until the order expires.';
const PAYMENT_EXPIRED_MESSAGE =
  'This order has expired and can no longer be paid.';
const PAYMENT_ALREADY_PAID_MESSAGE =
  'This order has already been paid.';

interface OrderRow {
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

interface LineRow {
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

export interface PaymentRequest {
  outcome: 'success' | 'failure';
}

export class PaymentService {
  constructor(
    private readonly pool: Pool,
    private readonly clock: Clock,
  ) {}

  /**
   * Simulated payment on a pending order. `outcome: 'failure'` never
   * touches state (REQ-30); `outcome: 'success'` runs the single OQ-2
   * transaction and is idempotent (REQ-32, INV-1).
   */
  async pay(orderId: string, request: PaymentRequest): Promise<OrderSnapshotDto> {
    // REQ-30: simulated failure is a pure rejection with retry copy —
    // no rows written. The paid pre-check comes before it: a failure
    // outcome on an already-paid order is a 409 conflict, never a 422.
    // A success outcome on a paid order skips this and returns the existing
    // success from the transaction's idempotent pre-check (REQ-32).
    if (request.outcome === 'failure') {
      if (await this.paidStatus(orderId)) {
        throw conflict(PAYMENT_ALREADY_PAID_MESSAGE);
      }
      // The deadline check still applies: a late attempt is a 409 (INV-3).
      await this.assertPayable(orderId);
      throw unprocessable(PAYMENT_FAILED_MESSAGE);
    }
    return withTransaction((client) => this.payInTransaction(client, orderId));
  }

  private async payInTransaction(
    client: PoolClient,
    orderId: string,
  ): Promise<OrderSnapshotDto> {
    // Lock the order row: serialises concurrent payment attempts and
    // expiry ticks for this order.
    const orderResult = await client.query<OrderRow>(
      `SELECT o.id, o.customer_id, c.email, o.country, o.currency, o.status,
              o.coupon_id, cp.code AS coupon_code, o.created_at, o.expires_at
       FROM orders o
       JOIN customers c ON c.id = o.customer_id
       LEFT JOIN coupons cp ON cp.id = o.coupon_id
       WHERE o.id = $1
       FOR UPDATE OF o`,
      [orderId],
    );
    const order = orderResult.rows[0];
    if (!order) {
      throw notFound('Order not found.');
    }

    // REQ-32 idempotent pre-check runs BEFORE the INV-3 deadline check:
    // an already-paid order keeps returning its existing success even after
    // the deadline passes — the recorded success is not retroactively
    // invalidated. The partial unique index is the second guard (INV-1).
    if (order.status === 'paid') {
      return this.snapshotFor(client, order);
    }

    // INV-3 deadline check against the injected clock — the deadline is
    // data (`expires_at`), so this is independent of worker state (REQ-29).
    const now = this.clock.now();
    if (order.status === 'expired' || order.expires_at.getTime() <= now.getTime()) {
      throw conflict(PAYMENT_EXPIRED_MESSAGE);
    }

    if (order.status !== 'pending') {
      throw conflict(PAYMENT_EXPIRED_MESSAGE);
    }

    // INV-1: the partial unique index makes a second success row impossible
    // even under a race this pre-check misses.
    const payment = await client.query<{ id: string }>(
      `INSERT INTO payments (order_id, status, paid_at)
       VALUES ($1, 'paid', $2)
       RETURNING id`,
      [orderId, now],
    );
    const paymentId = payment.rows[0]!.id;

    await client.query(
      `UPDATE orders SET status = 'paid' WHERE id = $1 AND status = 'pending'`,
      [orderId],
    );

    // REQ-33: commit the reservation. S1 checkout already decremented
    // products.stock, so "commit" is consuming the reservation rows — the
    // decrement becomes permanent, and an expiry tick can never release it.
    await client.query('DELETE FROM stock_reservations WHERE order_id = $1', [
      orderId,
    ]);

    // REQ-38 / OQ-2: the notification intent is durable in the same
    // transaction — a restart can never separate payment from email intent.
    await client.query(
      `INSERT INTO notification_intents (payment_id, status)
       VALUES ($1, 'queued')`,
      [paymentId],
    );

    await client.query(
      `INSERT INTO order_status_history (order_id, from_status, to_status, changed_at, actor)
       VALUES ($1, 'pending', 'paid', $2, 'buyer')`,
      [orderId, now],
    );

    // INV-7: the caller's confirmation is built after the COMMIT (this
    // function returns into withTransaction's COMMIT) — email delivery
    // happens later on a worker tick, never inside this transaction.
    return this.snapshotFor(client, order);
  }

  /**
   * True when the order already carries a successful payment — checked
   * before both the failure path and the success transaction, so a repeat
   * of any outcome on a paid order is a conflict, never a second attempt.
   */
  private async paidStatus(orderId: string): Promise<boolean> {
    const result = await this.pool.query<{ id: string }>(
      `SELECT id FROM payments
       WHERE order_id = $1 AND status IN ('paid', 'refunded')`,
      [orderId],
    );
    return result.rows.length > 0;
  }

  /**
   * Deadline/status pre-check used by the failure path: a late attempt is a
   * 409 regardless of outcome (INV-3), and nothing is ever written here.
   */
  private async assertPayable(orderId: string): Promise<void> {
    const result = await this.pool.query<OrderRow>(
      `SELECT o.status, o.expires_at FROM orders o WHERE o.id = $1`,
      [orderId],
    );
    const order = result.rows[0];
    if (!order) {
      throw notFound('Order not found.');
    }
    const now = this.clock.now();
    if (order.status === 'expired' || order.expires_at.getTime() <= now.getTime()) {
      throw conflict(PAYMENT_EXPIRED_MESSAGE);
    }
  }

  /** Rebuilds the buyer snapshot (same shape as GET /orders/:id). */
  private async snapshotFor(
    client: PoolClient,
    order: OrderRow,
  ): Promise<OrderSnapshotDto> {
    const linesResult = await client.query<LineRow>(
      `SELECT ol.product_id, p.name, p.category, ol.qty, ol.qty_in_stock,
              ol.backordered_qty, ol.unit_price, ol.discount, ol.vat, ol.line_total
       FROM order_lines ol
       JOIN products p ON p.id = ol.product_id
       WHERE ol.order_id = $1
       ORDER BY ol.id`,
      [order.id],
    );
    const lines = linesResult.rows.map((row) => ({
      productId: row.product_id,
      name: row.name,
      category: row.category,
      qty: row.qty,
      qtyInStock: row.qty_in_stock,
      backorderedQty: row.backordered_qty,
      currency: order.currency as OrderSnapshotDto['currency'],
      unitPrice: Number(row.unit_price),
      discount: Number(row.discount),
      vat: Number(row.vat),
      lineTotal: Number(row.line_total),
    }));

    const paymentStatus: OrderSnapshotDto['paymentStatus'] = 'paid';
    return {
      id: order.id,
      customerId: order.customer_id,
      email: order.email,
      country: order.country as Country,
      currency: order.currency as Currency,
      status: 'paid',
      paymentStatus,
      couponId: order.coupon_id,
      couponCode: order.coupon_code,
      lines,
      // Server-owned snapshot amounts recomputed from the frozen order
      // lines (INV-4) — never from client input.
      subtotal: Number(
        lines.reduce((sum, l) => sum + Number((l.unitPrice * l.qty).toFixed(2)), 0).toFixed(2),
      ),
      discountTotal: Number(lines.reduce((sum, l) => sum + l.discount, 0).toFixed(2)),
      vatTotal: Number(lines.reduce((sum, l) => sum + l.vat, 0).toFixed(2)),
      total: Number(lines.reduce((sum, l) => sum + l.lineTotal, 0).toFixed(2)),
      delivery: 0,
      createdAt: order.created_at.toISOString(),
      expiresAt: order.expires_at.toISOString(),
    };
  }
}

export function paymentService(pool: Pool, clock: Clock): PaymentService {
  return new PaymentService(pool, clock);
}
