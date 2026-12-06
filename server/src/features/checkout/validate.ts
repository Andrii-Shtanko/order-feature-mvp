import { Country, COUNTRIES, Currency, CURRENCIES } from '@order-mvp/shared';
import { badRequest, unprocessable } from '../../http/errors';

/**
 * Payload validation for POST /orders. Rejects malformed bodies early with
 * 400; domain rejections (country outside GB/IE, bad currency, non-positive
 * or over-limit qty) return 422 per the I/O matrix. No amount fields exist
 * on the payload at all — INV-4 by construction.
 */

export interface ValidatedCheckoutLine {
  productId: string;
  qty: number;
}

export interface ValidatedCheckout {
  email: string;
  country: Country;
  currency: Currency;
  couponId: string | null;
  lines: ValidatedCheckoutLine[];
}

/**
 * Demo upper bound on per-line quantity (B.12): far above any realistic demo
 * basket (largest stocked fixture is 40 units) but safely below the INTEGER
 * range of order_lines.qty, so qty=2^31 is a 422 instead of a 500 overflow.
 */
const MAX_QTY = 999;

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isEmail(value: unknown): value is string {
  return isNonEmptyString(value) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function isUuid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  );
}

export function validateCheckout(body: unknown): ValidatedCheckout {
  if (body === null || typeof body !== 'object') {
    throw badRequest('Malformed request body.');
  }
  const raw = body as Record<string, unknown>;

  if (!isEmail(raw.email)) {
    throw unprocessable('A valid email address is required.');
  }

  if (!isNonEmptyString(raw.country) || !(COUNTRIES as readonly string[]).includes(raw.country)) {
    // REQ-05: destinations outside GB/IE are rejected.
    throw unprocessable('We do not deliver to that country.');
  }

  if (!isNonEmptyString(raw.currency) || !(CURRENCIES as readonly string[]).includes(raw.currency)) {
    throw unprocessable('Unsupported currency.');
  }

  if (raw.couponId !== undefined && raw.couponId !== null) {
    if (!isUuid(raw.couponId)) {
      // Generic coupon error — never reveals why (REQ-12/14 style).
      throw unprocessable("This coupon can't be applied to your order.");
    }
  }

  if (!Array.isArray(raw.lines) || raw.lines.length === 0) {
    throw unprocessable('Your order has no lines.');
  }

  const lines: ValidatedCheckoutLine[] = raw.lines.map((entry, index) => {
    if (entry === null || typeof entry !== 'object') {
      throw badRequest(`Line ${index + 1} is malformed.`);
    }
    const line = entry as Record<string, unknown>;
    if (!isUuid(line.productId)) {
      throw unprocessable(`Line ${index + 1} references an unknown product.`);
    }
    const qty = line.qty;
    if (typeof qty !== 'number' || !Number.isInteger(qty) || qty <= 0 || qty > MAX_QTY) {
      throw unprocessable(`Line ${index + 1} has an invalid quantity.`);
    }
    return { productId: line.productId, qty };
  });

  return {
    email: raw.email.trim().toLowerCase(),
    country: raw.country as Country,
    currency: raw.currency as Currency,
    couponId: raw.couponId ?? null,
    lines,
  };
}
