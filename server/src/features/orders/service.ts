import { Pool } from 'pg';
import { OrderSnapshotDto } from '@order-mvp/shared';
import { notFound } from '../../http/errors';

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
}

export function ordersService(pool: Pool): OrdersService {
  return new OrdersService(pool);
}
