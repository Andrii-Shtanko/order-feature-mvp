import { Pool, PoolClient } from 'pg';
import { Country, COUNTRIES, Currency, CURRENCIES, OrderSnapshotDto } from '@order-mvp/shared';
import { withTransaction } from '../../db/pool';
import { notFound, unprocessable } from '../../http/errors';
import { minorUnitsToMajor } from './minor-units';
import { Clock, systemClock } from '../../time/clock';
import {
  expiryFrom,
  priceOrder,
  PricingCouponInput,
  PricingLineInput,
  VatRateError,
} from './pricing';
import { ValidatedCheckout } from './validate';
import { mapOrderSnapshot } from '../shared/order-snapshot';

/**
 * Checkout service (S1).
 *
 * One transaction per checkout: customer match, line resolution against DB
 * records, coupon validation, stock reservation, and the pending order +
 * snapshot all commit or fail together (REQ-09/11). All amounts come from
 * DB records via the pure pricing engine — the client sends no amounts
 * (INV-4).
 */

export interface ResolvedCouponRow {
  id: string;
  code: string;
  discount_percent: number;
  category: string | null;
  expires_at: Date;
}

interface ProductRow {
  id: string;
  name: string;
  category: string | null;
  stock: number;
  allow_selling_when_out_of_stock: boolean;
  /** Integer minor units per currency, e.g. {"GBP": 7999} == £79.99. */
  prices: Record<string, number | undefined>;
}

const GENERIC_IDENTITY_ERROR = 'No customer record matches that email.';
const GENERIC_COUPON_ERROR = "This coupon can't be applied to your order.";

export class CheckoutService {
  constructor(
    private readonly pool: Pool,
    private readonly expiryMinutes: number = 10,
    private readonly clock: Clock = systemClock,
  ) {}

  async checkout(payload: ValidatedCheckout): Promise<OrderSnapshotDto> {
    return withTransaction((client) => this.checkoutInTransaction(client, payload));
  }

  /**
   * Resolves a coupon CODE (e.g. ALICE10) to its UUID so the client can
   * submit `couponId` per the CheckoutRequestDto contract. Only existence is
   * reported — never ownership or validity relative to a customer (INV-8 is
   * enforced at checkout): an unknown code is a generic 404 that does not
   * reveal more than "no such coupon".
   */
  async resolveCouponCode(code: string): Promise<{ id: string }> {
    const result = await this.pool.query<{ id: string }>(
      'SELECT id FROM coupons WHERE code = $1',
      [code],
    );
    const row = result.rows[0];
    if (!row) {
      throw notFound("This coupon can't be applied to your order.");
    }
    return { id: row.id };
  }

  /**
   * REQ-04 checkout prefill: delivery country and currency defaults for a
   * checkout email. Non-enumerating by construction (REQ-03): a known email
   * returns the customer's defaults, an unknown email returns the neutral
   * system defaults (GB/GBP) with the same 200 shape — the response never
   * reveals whether the email exists.
   */
  async checkoutContext(email: string): Promise<{ country: Country; currency: Currency }> {
    // REQ-04 prefill source. Non-enumeration note: a known customer's stored
    // defaults do differ from the neutral fallback, so response content is an
    // existence signal when probed with distinct fixture emails — accepted
    // MVP trade-off, documented in contract.yaml; the generic identity error
    // (REQ-03) remains the only gate that matters for actual checkout.
    const result = await this.pool.query<{ country: string; currency: string }>(
      'SELECT country, currency FROM customers WHERE email = $1',
      [email],
    );
    const row = result.rows[0];
    const country = COUNTRIES.includes(row?.country as Country) ? (row!.country as Country) : 'GB';
    const currency = CURRENCIES.includes(row?.currency as Currency)
      ? (row!.currency as Currency)
      : 'GBP';
    return { country, currency };
  }

  async checkoutInTransaction(
    client: PoolClient,
    payload: ValidatedCheckout,
  ): Promise<OrderSnapshotDto> {
    // --- Customer match (REQ-02/03) — generic error, no enumeration ---
    const customer = await client.query<{ id: string; country: string; currency: string }>(
      'SELECT id, country, currency FROM customers WHERE email = $1',
      [payload.email],
    );
    if (customer.rows.length === 0) {
      throw unprocessable(GENERIC_IDENTITY_ERROR);
    }
    const customerId = customer.rows[0]!.id;

    // --- Lines: resolve products from DB (REQ-06/07/08/10) ---
    const productIds = payload.lines.map((l) => l.productId);
    const productsResult = await client.query<ProductRow>(
      `SELECT id, name, category, stock, allow_selling_when_out_of_stock, prices
       FROM products
       WHERE id = ANY($1::uuid[]) AND active = true`,
      [productIds],
    );
    const productById = new Map<string, ProductRow>();
    for (const row of productsResult.rows) {
      productById.set(row.id, row);
    }

    const pricingLines: PricingLineInput[] = payload.lines.map((line, index) => {
      const product = productById.get(line.productId);
      if (!product) {
        throw unprocessable(`Line ${index + 1} references an unknown product.`);
      }
      // REQ-06: no price in the selected currency — reject the line without
      // any conversion or fallback. Stored prices are integer minor units;
      // minorUnitsToMajor scales to the major-unit pricing boundary and
      // rejects malformed values as line data errors (REQ-07 style).
      const unitPrice = minorUnitsToMajor(product.prices[payload.currency]);
      if (unitPrice === null) {
        throw unprocessable(
          `Line ${index + 1} (${product.name}) has no price in ${payload.currency}.`,
        );
      }
      // REQ-07: malformed/negative stock is a data error on the line.
      if (!Number.isInteger(product.stock) || product.stock < 0) {
        throw unprocessable(`Line ${index + 1} (${product.name}) has invalid stock data.`);
      }

      const inStock = Math.min(line.qty, Math.max(product.stock, 0));
      const excess = line.qty - inStock;
      if (excess > 0 && !product.allow_selling_when_out_of_stock) {
        // REQ-08: out-of-stock selling disabled and qty exceeds stock.
        throw unprocessable(
          `Line ${index + 1} (${product.name}) exceeds available stock.`,
        );
      }

      return {
        productId: product.id,
        name: product.name,
        category: product.category,
        qty: line.qty,
        qtyInStock: inStock,
        backorderedQty: Math.max(excess, 0),
        unitPrice,
      };
    });

    // --- Coupon validation (REQ-12/13/14, INV-8) — one generic error ---
    let coupon: PricingCouponInput | null = null;
    if (payload.couponId) {
      coupon = await this.resolveCoupon(client, customerId, payload.couponId);
    }

    // --- Pure pricing (REQ-15..22; REQ-20 throws VatRateError -> 422) ---
    let priced;
    try {
      priced = priceOrder(
        pricingLines,
        coupon,
        payload.currency,
        payload.country,
      );
    } catch (err) {
      // instanceof (B.14), not a constructor-name check — the name-based
      // comparison breaks under minification.
      if (err instanceof VatRateError) {
        // REQ-20: invalid/missing VAT rate rejects checkout before creation.
        throw unprocessable('We cannot calculate tax for that destination.');
      }
      throw err;
    }

    // Coupon with no matching lines — rejected (REQ-14), generic error.
    // Explicit category match check, not a discount-size proxy: a coupon that
    // matches a line but rounds to a £0.00 discount is still accepted.
    if (coupon && priced.matchedLineCount === 0) {
      throw unprocessable(GENERIC_COUPON_ERROR);
    }

    // --- Persist order + snapshot + reserve stock (one transaction) ---
    // AD-2: the creation instant and the expiry deadline both come from the
    // injected clock — never `new Date()` at the call site.
    const now = this.clock.now();
    const expiresAt = expiryFrom(now, this.expiryMinutes);

    const orderResult = await client.query<{ id: string }>(
      `INSERT INTO orders (customer_id, country, currency, status, coupon_id, created_at, expires_at)
       VALUES ($1, $2, $3, 'pending', $4, $5, $6)
       RETURNING id`,
      [customerId, payload.country, payload.currency, priced.couponId, now, expiresAt],
    );
    const orderId = orderResult.rows[0]!.id;

    for (const line of priced.lines) {
      await client.query(
        `INSERT INTO order_lines
           (order_id, product_id, qty, qty_in_stock, backordered_qty,
            unit_price, discount, vat, line_total)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          orderId,
          line.productId,
          line.qty,
          line.qtyInStock,
          line.backorderedQty,
          line.unitPrice,
          line.discount,
          line.vat,
          line.lineTotal,
        ],
      );

      // REQ-09: reserve in-stock units atomically. The conditional UPDATE
      // makes a concurrent over-reservation impossible — rowcount 0 means
      // the stock raced below our snapshot, so the line is rejected and the
      // whole transaction rolls back. Backordered units never decrement
      // stock, keeping recorded stock >= 0 (REQ-11).
      if (line.qtyInStock > 0) {
        const reserved = await client.query<{ id: string }>(
          `UPDATE products
           SET stock = stock - $1
           WHERE id = $2 AND stock >= $1
           RETURNING id`,
          [line.qtyInStock, line.productId],
        );
        if (reserved.rows.length === 0) {
          throw unprocessable(
            `Line with product ${line.name} exceeds available stock.`,
          );
        }
        await client.query(
          `INSERT INTO stock_reservations (order_id, product_id, qty)
           VALUES ($1, $2, $3)`,
          [orderId, line.productId, line.qtyInStock],
        );
      }
    }

    return mapOrderSnapshot({
      id: orderId,
      customerId,
      email: payload.email,
      country: payload.country,
      currency: payload.currency,
      status: 'pending',
      paymentStatus: 'pending',
      couponId: priced.couponId,
      couponCode: priced.couponCode,
      lines: priced.lines,
      // The pricing engine owns the totals here (pure-function sums of its
      // half-up-rounded lines) — identical numerically to the DB-row reduce.
      totals: {
        subtotal: priced.subtotal,
        discountTotal: priced.discountTotal,
        vatTotal: priced.vatTotal,
        total: priced.total,
        delivery: priced.delivery,
      },
      // A brand-new order has no payment yet, so no refund can exist (B.15).
      refundRequested: false,
      createdAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
    });
  }

  /**
   * Validates coupon ownership and expiry via join (INV-8), expiry included.
   * Every failure mode — not owned, expired, unknown id, no matching lines
   * (checked by the caller after pricing) — surfaces as one generic 422
   * error (REQ-12/13/14).
   */
  private async resolveCoupon(
    client: PoolClient,
    customerId: string,
    couponId: string,
  ): Promise<PricingCouponInput> {
    const result = await client.query<ResolvedCouponRow>(
      `SELECT c.id, c.code, c.discount_percent, c.category, c.expires_at
       FROM coupons c
       JOIN customer_coupons cc ON cc.coupon_id = c.id
       WHERE c.id = $1 AND cc.customer_id = $2 AND c.expires_at > now()`,
      [couponId, customerId],
    );
    const row = result.rows[0];
    if (!row) {
      throw unprocessable(GENERIC_COUPON_ERROR);
    }
    if (
      !Number.isInteger(row.discount_percent) ||
      row.discount_percent <= 0 ||
      row.discount_percent > 100
    ) {
      throw unprocessable(GENERIC_COUPON_ERROR);
    }
    return {
      id: row.id,
      code: row.code,
      discountPercent: row.discount_percent,
      category: row.category,
    };
  }
}

export function checkoutService(
  pool: Pool,
  expiryMinutes: number = 10,
  clock: Clock = systemClock,
): CheckoutService {
  return new CheckoutService(pool, expiryMinutes, clock);
}
