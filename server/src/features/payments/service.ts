import { Pool, PoolClient } from 'pg';
import {
  Country,
  Currency,
  OrderSnapshotDto,
  PaymentStatus,
} from '@order-mvp/shared';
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

const REFUND_REQUEST_DUPLICATE_MESSAGE =
  'A full refund has already been requested for this order.';
const REFUND_REQUEST_NOT_PAID_MESSAGE =
  'A full refund can only be requested for a paid payment.';
const REFUND_REQUEST_ORDER_STATE_MESSAGE =
  'A full refund cannot be requested in this order state.';
const REFUND_CONFIRM_NO_REQUEST_MESSAGE =
  'No full refund has been requested for this payment.';
const REFUND_CONFIRM_NOT_PAID_MESSAGE =
  'Only a paid payment can be refunded.';

/** Order states from which a buyer refund request is accepted (REQ-48). */
const REFUNDABLE_ORDER_STATUSES: ReadonlySet<string> = new Set([
  'paid',
  'processing',
  'completed',
]);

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
    // an order with a recorded success keeps returning its existing success
    // even after the deadline passes or an admin has transitioned the order
    // (processing/completed, S3) — the recorded success is not retroactively
    // invalidated. Keyed on the payments row, not orders.status: a refunded
    // payment must report 'refunded' here exactly as GET /orders/:id does
    // (INV-11), and a transitioned order must not fall into the unpaid
    // branches below. The partial unique index is the second guard (INV-1).
    const existingPayment = await client.query<{ id: string; status: string }>(
      `SELECT id, status FROM payments
       WHERE order_id = $1 AND status IN ('paid', 'refunded')
       FOR UPDATE`,
      [orderId],
    );
    if (existingPayment.rows.length > 0) {
      return this.snapshotFor(client, order, existingPayment.rows[0]!.status);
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
    // The freshly-recorded success is reported from the order's updated
    // status: the locked row now reads 'paid' (the guarded UPDATE above).
    return this.snapshotFor(client, { ...order, status: 'paid' }, 'paid');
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
   * Buyer full-refund request (REQ-47/48, INV-9): accepted once, when the
   * payment is `paid` and the order is `paid`/`processing`/`completed`.
   * Sets `refund_requested_at` as the single-request flag; a repeat request
   * is a 409. The refund itself stays simulated and local (INV-10) — no
   * intents or emails are created here.
   */
  async requestRefund(orderId: string): Promise<{ refundRequested: boolean }> {
    return withTransaction(async (client) => {
      // Lock the order row: serialises concurrent refund requests for this
      // order (same FOR UPDATE pattern as `pay`).
      const orderResult = await client.query<{ id: string; status: string }>(
        `SELECT o.id, o.status FROM orders o WHERE o.id = $1 FOR UPDATE OF o`,
        [orderId],
      );
      const order = orderResult.rows[0];
      if (!order) {
        throw notFound('Order not found.');
      }

      // REQ-48: only a progressed (paid) order state accepts a request.
      if (!REFUNDABLE_ORDER_STATUSES.has(order.status)) {
        throw conflict(REFUND_REQUEST_ORDER_STATE_MESSAGE);
      }

      // Lock the payment row too, so the flag check + write are atomic.
      const paymentResult = await client.query<{
        id: string;
        status: string;
        refund_requested_at: Date | null;
      }>(
        `SELECT id, status, refund_requested_at FROM payments
         WHERE order_id = $1 AND status IN ('paid', 'refunded')
         FOR UPDATE`,
        [orderId],
      );
      const payment = paymentResult.rows[0];
      if (!payment) {
        throw conflict(REFUND_REQUEST_NOT_PAID_MESSAGE);
      }

      // INV-9: exactly one request per order — the flag is the marker.
      if (payment.refund_requested_at !== null || payment.status === 'refunded') {
        throw conflict(REFUND_REQUEST_DUPLICATE_MESSAGE);
      }

      const now = this.clock.now();
      await client.query(
        `UPDATE payments SET refund_requested_at = $2 WHERE id = $1`,
        [payment.id, now],
      );
      return { refundRequested: true };
    });
  }

  /**
   * Admin refund confirm (REQ-49/50/51/52, INV-9/10/11): one guarded
   * `UPDATE payments SET status='refunded' WHERE id=$1 AND status='paid'`
   * rowcount-guarded like `pay`'s UPDATE. Rowcount 0 means the payment was
   * not paid (already refunded / never paid) — 409, nothing written. The
   * order status is never touched (INV-11); customer counters stay as they
   * are (REQ-53 — no increments anywhere in this path).
   */
  async confirmRefund(
    paymentId: string,
  ): Promise<{ paymentId: string; orderId: string; paymentStatus: PaymentStatus; orderStatus: string }> {
    return withTransaction(async (client) => {
      const paymentResult = await client.query<{
        id: string;
        order_id: string;
        status: string;
        refund_requested_at: Date | null;
      }>(
        `SELECT id, order_id, status, refund_requested_at FROM payments
         WHERE id = $1
         FOR UPDATE`,
        [paymentId],
      );
      const payment = paymentResult.rows[0];
      if (!payment) {
        throw notFound('Payment not found.');
      }

      // INV-9: the admin can only confirm a payment the buyer requested.
      if (payment.refund_requested_at === null) {
        throw conflict(REFUND_CONFIRM_NO_REQUEST_MESSAGE);
      }

      // INV-1: the guarded UPDATE is the state guard — a refunded payment
      // fails this WHERE and the repeat confirm is a 409 (REQ-52).
      const refunded = await client.query<{ id: string }>(
        `UPDATE payments SET status = 'refunded' WHERE id = $1 AND status = 'paid' RETURNING id`,
        [paymentId],
      );
      if (refunded.rows.length === 0) {
        throw conflict(REFUND_CONFIRM_NOT_PAID_MESSAGE);
      }

      // INV-11: read the order status only — refund preserves it.
      const orderResult = await client.query<{ status: string }>(
        `SELECT status FROM orders WHERE id = $1`,
        [payment.order_id],
      );
      return {
        paymentId: payment.id,
        orderId: payment.order_id,
        paymentStatus: 'refunded',
        orderStatus: orderResult.rows[0]!.status,
      };
    });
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
    recordedPaymentStatus: string,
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

    // Report the recorded state, never a hardcoded one: the order status is
    // whatever the order actually is (it may have moved on to
    // processing/completed via S3), and the payment status comes from the
    // payments row ('paid' or 'refunded') — consistent with GET /orders/:id.
    const paymentStatus = recordedPaymentStatus as OrderSnapshotDto['paymentStatus'];
    return {
      id: order.id,
      customerId: order.customer_id,
      email: order.email,
      country: order.country as Country,
      currency: order.currency as Currency,
      status: order.status as OrderSnapshotDto['status'],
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
