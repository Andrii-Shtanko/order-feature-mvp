import {
  Currency,
  DELIVERY_CHARGE,
  ORDER_EXPIRY_MINUTES,
  VAT_RATES,
} from '@order-mvp/shared';

/**
 * Pure pricing engine (no I/O) — the heart of REQ-15..22.
 *
 * Rules (from the plan's frozen Boundaries and I/O matrix):
 * - VAT rate comes from the delivery country: GB 20%, IE 23% (REQ-18/19).
 *   A country without a rate is rejected before any order is created —
 *   never a 0% fallback (REQ-20).
 * - A category coupon discounts only lines whose category matches
 *   (REQ-16); a category-less coupon applies to every line (REQ-17).
 * - All amounts are half-up rounded to 2 dp per line (REQ-21); the order
 *   total is the plain sum of the rounded line totals without re-rounding
 *   (REQ-22).
 * - Delivery is free in this MVP (REQ-23).
 * - No currency conversion exists anywhere (REQ-06): the caller supplies
 *   the already-correct unit price for the order currency or the line is
 *   rejected upstream.
 */

export interface PricingLineInput {
  productId: string;
  name: string;
  category: string | null;
  qty: number;
  qtyInStock: number;
  backorderedQty: number;
  /** Unit price in the order currency — resolved by the caller from DB records. */
  unitPrice: number;
}

export interface PricingCouponInput {
  id: string;
  code: string;
  /** Integer percent, 1..100. */
  discountPercent: number;
  /** furniture / electronics / null (null applies to every line). */
  category: string | null;
}

export interface PricedLine {
  productId: string;
  name: string;
  category: string | null;
  qty: number;
  qtyInStock: number;
  backorderedQty: number;
  currency: Currency;
  unitPrice: number;
  discount: number;
  vat: number;
  lineTotal: number;
}

export interface PricedOrder {
  currency: Currency;
  lines: PricedLine[];
  /** Sum of per-line gross amounts (unitPrice * qty) before discount/VAT/delivery, 2 dp. */
  subtotal: number;
  discountTotal: number;
  vatTotal: number;
  total: number;
  delivery: number;
  couponId: string | null;
  couponCode: string | null;
  /** Lines the coupon matched (category match) — REQ-14 match check, independent of discount size. */
  matchedLineCount: number;
}

export class VatRateError extends Error {
  constructor(readonly country: string) {
    super(`No VAT rate for country: ${country}`);
  }
}

/**
 * Exact half-up rounding to 2 decimal places (REQ-21).
 *
 * Uses the double's shortest round-trip decimal string (String(value)) so the
 * half-up decision is made from the mathematically intended decimal, not from
 * binary noise: a true tie like 2.135 (stored as 2.134999…) round-trips as
 * '2.135' and rounds up, while 0.1449 round-trips as '0.1449' and rounds down
 * (a toFixed(3) snap would double-round it to 0.15). Exponent-form strings are
 * expanded first. Verified by brute-force sweep against a decimal oracle.
 */
export function round2(value: number): number {
  if (!Number.isFinite(value)) return value;
  if (value < 0) return -round2(-value);
  let s = String(value);
  if (s.includes('e') || s.includes('E')) s = value.toFixed(12);
  const dot = s.indexOf('.');
  if (dot === -1) return value;
  const intPart = s.slice(0, dot);
  const decimals = s.slice(dot + 1);
  const d1 = decimals[0] ?? '0';
  const d2 = decimals[1] ?? '0';
  const d3 = decimals[2] ?? '0';
  const hundredthsBase = BigInt(intPart) * 100n + BigInt(d1) * 10n + BigInt(d2);
  const up = Number(d3) >= 5;
  const hundredths = (up ? hundredthsBase + 1n : hundredthsBase)
    .toString()
    .padStart(3, '0');
  return Number(`${hundredths.slice(0, -2)}.${hundredths.slice(-2)}`);
}

/**
 * Validates and returns the VAT rate for a delivery country.
 * Throws VatRateError for any country without a configured rate — checkout
 * is rejected rather than taxed at 0% (REQ-20).
 */
export function vatRateForCountry(country: string): number {
  const rate = (VAT_RATES as Record<string, number | undefined>)[country];
  if (rate === undefined || !Number.isFinite(rate) || rate <= 0) {
    throw new VatRateError(country);
  }
  return rate;
}

/**
 * True when the coupon applies to this line: a category-less coupon applies
 * to every line (REQ-17); a category coupon only to matching lines (REQ-16).
 */
export function couponAppliesToLine(
  coupon: PricingCouponInput | null,
  lineCategory: string | null,
): boolean {
  if (!coupon) return false;
  if (coupon.category === null) return true;
  return lineCategory !== null && lineCategory === coupon.category;
}

/**
 * Prices a full order from trusted, already-validated inputs.
 *
 * Pure function: same inputs always produce the same snapshot amounts, so
 * every edge case in the I/O matrix (REQ-16..22) is testable without a DB.
 */
export function priceOrder(
  lines: PricingLineInput[],
  coupon: PricingCouponInput | null,
  currency: Currency,
  country: string,
): PricedOrder {
  const vatRate = vatRateForCountry(country);

  const priced: PricedLine[] = lines.map((line) => {
    const gross = round2(line.unitPrice * line.qty);

    let discount = 0;
    if (coupon && couponAppliesToLine(coupon, line.category)) {
      discount = round2((gross * coupon.discountPercent) / 100);
    }

    // VAT applies to the discounted (taxable) amount.
    const taxable = round2(gross - discount);
    const vat = round2(taxable * vatRate);

    const lineTotal = round2(taxable + vat);

    return {
      productId: line.productId,
      name: line.name,
      category: line.category,
      qty: line.qty,
      qtyInStock: line.qtyInStock,
      backorderedQty: line.backorderedQty,
      currency,
      unitPrice: round2(line.unitPrice),
      discount,
      vat,
      lineTotal,
    };
  });

  // Totals are sums of already-rounded lines — no re-rounding (REQ-22).
  const subtotal = round2(priced.reduce((sum, l) => sum + round2(l.unitPrice * l.qty), 0));
  const discountTotal = round2(priced.reduce((sum, l) => sum + l.discount, 0));
  const vatTotal = round2(priced.reduce((sum, l) => sum + l.vat, 0));
  const total = round2(priced.reduce((sum, l) => sum + l.lineTotal, 0));

  return {
    currency,
    lines: priced,
    subtotal,
    discountTotal,
    vatTotal,
    total,
    delivery: DELIVERY_CHARGE,
    couponId: coupon ? coupon.id : null,
    couponCode: coupon ? coupon.code : null,
    matchedLineCount: coupon
      ? priced.filter((l) => couponAppliesToLine(coupon, l.category)).length
      : 0,
  };
}

/** Server-recorded expiry deadline: created + 10 minutes (REQ-25, INV-2). */
export function expiryFrom(createdAt: Date, expiryMinutes: number = ORDER_EXPIRY_MINUTES): Date {
  return new Date(createdAt.getTime() + expiryMinutes * 60_000);
}
