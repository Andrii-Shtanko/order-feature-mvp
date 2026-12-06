import { Pool, PoolClient } from 'pg';
import {
  AdminOrderDetailDto,
  AdminOrderListItemDto,
  OrderSnapshotDto,
  OrderStatus,
} from '@order-mvp/shared';
import { withTransaction } from '../../db/pool';
import { conflict, notFound } from '../../http/errors';

/**
 * Buyer order view (S1 emits; S2/S3 consume the seam): GET /orders/:id
 * returns the stored snapshot reconstructed from DB records. Session
 * scoping (REQ-46) is added by later stories; S1 exposes the plain view.
 */

interface OrderDbRow {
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
  /** The order's successful payment status ('paid'/'refunded'), or null. */
  payment_status: string | null;
}

interface LineDbRow {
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

export class OrdersService {
  constructor(private readonly pool: Pool) {}

  async getOrder(orderId: string): Promise<OrderSnapshotDto> {
    const orderResult = await this.pool.query<OrderDbRow>(
      `SELECT o.id, o.customer_id, c.email, o.country, o.currency, o.status,
              o.coupon_id, cp.code AS coupon_code, o.created_at, o.expires_at,
              p.status AS payment_status
       FROM orders o
       JOIN customers c ON c.id = o.customer_id
       LEFT JOIN coupons cp ON cp.id = o.coupon_id
       LEFT JOIN payments p
         ON p.order_id = o.id AND p.status IN ('paid', 'refunded')
       WHERE o.id = $1`,
      [orderId],
    );
    const order = orderResult.rows[0];
    if (!order) {
      throw notFound('Order not found.');
    }

    const linesResult = await this.pool.query<LineDbRow>(
      `SELECT ol.product_id, p.name, p.category, ol.qty, ol.qty_in_stock,
              ol.backordered_qty, ol.unit_price, ol.discount, ol.vat, ol.line_total
       FROM order_lines ol
       JOIN products p ON p.id = ol.product_id
       WHERE ol.order_id = $1
       ORDER BY ol.id`,
      [orderId],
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

    return {
      id: order.id,
      customerId: order.customer_id,
      email: order.email,
      country: order.country as OrderSnapshotDto['country'],
      currency: order.currency as OrderSnapshotDto['currency'],
      status: order.status as OrderSnapshotDto['status'],
      // Derived from the payments table: the successful (paid/refunded) row
      // when one exists, 'pending' otherwise (S2 review finding #1).
      paymentStatus: (order.payment_status ?? 'pending') as OrderSnapshotDto['paymentStatus'],
      couponId: order.coupon_id,
      couponCode: order.coupon_code,
      lines,
      // Server-owned, derived from the stored line snapshot (INV-4): gross
      // per-line amounts before discount/VAT/delivery, summed at 2 dp.
      subtotal: Number(
        lines.reduce((s, l) => s + Number((l.unitPrice * l.qty).toFixed(2)), 0).toFixed(2),
      ),
      discountTotal: Number(lines.reduce((s, l) => s + l.discount, 0).toFixed(2)),
      vatTotal: Number(lines.reduce((s, l) => s + l.vat, 0).toFixed(2)),
      total: Number(lines.reduce((s, l) => s + l.lineTotal, 0).toFixed(2)),
      delivery: 0,
      createdAt: order.created_at.toISOString(),
      expiresAt: order.expires_at.toISOString(),
    };
  }

  /**
   * GET /admin/orders (REQ-40): every order with its order + payment
   * statuses and the refund-request flag. Newest first.
   */
  async listForAdmin(): Promise<AdminOrderListItemDto[]> {
    const result = await this.pool.query<AdminListRow>(
      `SELECT o.id, c.email, o.country, o.currency, o.status, o.created_at,
              p.status AS payment_status,
              (p.refund_requested_at IS NOT NULL) AS refund_requested,
              COALESCE(t.total, 0) AS total
       FROM orders o
       JOIN customers c ON c.id = o.customer_id
       LEFT JOIN payments p
         ON p.order_id = o.id AND p.status IN ('paid', 'refunded')
       LEFT JOIN (
         SELECT order_id, SUM(line_total) AS total
         FROM order_lines
         GROUP BY order_id
       ) t ON t.order_id = o.id
       ORDER BY o.created_at DESC, o.id`,
    );
    return result.rows.map((row) => ({
      id: row.id,
      email: row.email,
      country: row.country as AdminOrderListItemDto['country'],
      currency: row.currency as AdminOrderListItemDto['currency'],
      status: row.status as AdminOrderListItemDto['status'],
      paymentStatus: (row.payment_status ?? 'pending') as AdminOrderListItemDto['paymentStatus'],
      refundRequested: row.refund_requested,
      total: Number(row.total),
      createdAt: row.created_at.toISOString(),
    }));
  }

  /**
   * GET /admin/orders/:id (REQ-41): the buyer snapshot fields plus the
   * append-only status history and the refund-request flag. 404 when the
   * order does not exist (same generic message as the buyer view).
   */
  async getForAdmin(orderId: string): Promise<AdminOrderDetailDto> {
    const snapshot = await this.getOrder(orderId);
    const paymentResult = await this.pool.query<{ id: string }>(
      `SELECT id FROM payments
       WHERE order_id = $1 AND status IN ('paid', 'refunded')`,
      [orderId],
    );
    const historyResult = await this.pool.query<HistoryRow>(
      `SELECT from_status, to_status, changed_at, actor
       FROM order_status_history
       WHERE order_id = $1
       ORDER BY changed_at ASC, id ASC`,
      [orderId],
    );
    const refundResult = await this.pool.query<{ refund_requested: boolean }>(
      `SELECT (refund_requested_at IS NOT NULL) AS refund_requested
       FROM payments
       WHERE order_id = $1 AND status IN ('paid', 'refunded')`,
      [orderId],
    );
    return {
      ...snapshot,
      paymentId: paymentResult.rows[0]?.id ?? null,
      history: historyResult.rows.map((row) => ({
        fromStatus: row.from_status,
        toStatus: row.to_status,
        changedAt: row.changed_at.toISOString(),
        actor: row.actor,
      })),
      refundRequested: refundResult.rows[0]?.refund_requested ?? false,
    };
  }

  /**
   * POST /admin/orders/:id/transitions (REQ-43/44/45, INV-5): a guarded
   * `UPDATE orders SET status=$to WHERE id=$1 AND status=$from` plus the
   * history row (actor 'admin') in one transaction. A rowcount of 0 means
   * the order was not in the expected source status — unpaid processing
   * (REQ-44) and invalid/repeat transitions (REQ-45) are 409 conflicts and
   * nothing is written.
   */
  async transition(orderId: string, to: OrderStatus): Promise<AdminOrderDetailDto> {
    const from = VALID_TRANSITIONS[to];
    if (!from) {
      throw conflict(`Cannot transition an order to ${to}.`);
    }
    return withTransaction(async (client) => {
      // Guarded UPDATE: the WHERE clause carries the only valid source
      // status for this target, so a concurrent transition or an unpaid
      // order makes the rowcount 0 and nothing changes.
      const updated = await client.query<{ id: string }>(
        `UPDATE orders SET status = $2 WHERE id = $1 AND status = $3 RETURNING id`,
        [orderId, to, from],
      );
      if (updated.rows.length === 0) {
        throw conflict(
          `Order cannot transition to ${to} from its current status.`,
        );
      }
      await client.query(
        `INSERT INTO order_status_history (order_id, from_status, to_status, changed_at, actor)
         VALUES ($1, $2, $3, now(), 'admin')`,
        [orderId, from, to],
      );
      return this.getForAdminWithClient(client, orderId);
    });
  }

  /** Detail inside the transition transaction (client-scoped). */
  private async getForAdminWithClient(
    client: PoolClient,
    orderId: string,
  ): Promise<AdminOrderDetailDto> {
    const orderResult = await client.query<OrderDbRow & {
      payment_id: string | null;
      refund_requested: boolean;
    }>(
      `SELECT o.id, o.customer_id, c.email, o.country, o.currency, o.status,
              o.coupon_id, cp.code AS coupon_code, o.created_at, o.expires_at,
              p.status AS payment_status, p.id AS payment_id,
              (p.refund_requested_at IS NOT NULL) AS refund_requested
       FROM orders o
       JOIN customers c ON c.id = o.customer_id
       LEFT JOIN coupons cp ON cp.id = o.coupon_id
       LEFT JOIN payments p
         ON p.order_id = o.id AND p.status IN ('paid', 'refunded')
       WHERE o.id = $1`,
      [orderId],
    );
    const order = orderResult.rows[0];
    if (!order) {
      throw notFound('Order not found.');
    }
    const linesResult = await client.query<LineDbRow>(
      `SELECT ol.product_id, p.name, p.category, ol.qty, ol.qty_in_stock,
              ol.backordered_qty, ol.unit_price, ol.discount, ol.vat, ol.line_total
       FROM order_lines ol
       JOIN products p ON p.id = ol.product_id
       WHERE ol.order_id = $1
       ORDER BY ol.id`,
      [orderId],
    );
    const historyResult = await client.query<HistoryRow>(
      `SELECT from_status, to_status, changed_at, actor
       FROM order_status_history
       WHERE order_id = $1
       ORDER BY changed_at ASC, id ASC`,
      [orderId],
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
    return {
      id: order.id,
      customerId: order.customer_id,
      email: order.email,
      country: order.country as AdminOrderDetailDto['country'],
      currency: order.currency as AdminOrderDetailDto['currency'],
      status: order.status as AdminOrderDetailDto['status'],
      paymentStatus: (order.payment_status ?? 'pending') as AdminOrderDetailDto['paymentStatus'],
      couponId: order.coupon_id,
      couponCode: order.coupon_code,
      lines,
      subtotal: Number(
        lines.reduce((s, l) => s + Number((l.unitPrice * l.qty).toFixed(2)), 0).toFixed(2),
      ),
      discountTotal: Number(lines.reduce((s, l) => s + l.discount, 0).toFixed(2)),
      vatTotal: Number(lines.reduce((s, l) => s + l.vat, 0).toFixed(2)),
      total: Number(lines.reduce((s, l) => s + l.lineTotal, 0).toFixed(2)),
      delivery: 0,
      createdAt: order.created_at.toISOString(),
      expiresAt: order.expires_at.toISOString(),
      history: historyResult.rows.map((row) => ({
        fromStatus: row.from_status,
        toStatus: row.to_status,
        changedAt: row.changed_at.toISOString(),
        actor: row.actor,
      })),
      refundRequested: order.refund_requested,
      paymentId: order.payment_id,
    };
  }
}

/**
 * Valid admin transitions (REQ-43, INV-5): map target -> its only valid
 * source status. Targets without an entry are never accepted.
 */
const VALID_TRANSITIONS: Partial<Record<OrderStatus, OrderStatus>> = {
  processing: 'paid',
  completed: 'processing',
};

interface AdminListRow {
  id: string;
  email: string;
  country: string;
  currency: string;
  status: string;
  created_at: Date;
  payment_status: string | null;
  refund_requested: boolean;
  total: string;
}

interface HistoryRow {
  from_status: string;
  to_status: string;
  changed_at: Date;
  actor: string;
}

export function ordersService(pool: Pool): OrdersService {
  return new OrdersService(pool);
}
