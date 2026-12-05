import {
  couponAppliesToLine,
  expiryFrom,
  priceOrder,
  round2,
  vatRateForCountry,
  VatRateError,
} from './pricing';

/**
 * Unit tests for the pure pricing engine — the REQ-16..22 edge cases from
 * the plan's I/O matrix, testable without any I/O.
 */

const GBP = 'GBP' as const;

function line(overrides: Partial<Parameters<typeof priceOrder>[0][number]> = {}) {
  return {
    productId: 'p1',
    name: 'Oak Chair',
    category: 'furniture',
    qty: 1,
    qtyInStock: 1,
    backorderedQty: 0,
    unitPrice: 100,
    ...overrides,
  };
}

describe('round2 (half-up, REQ-21)', () => {
  it('rounds half up to 2 dp', () => {
    expect(round2(1.005)).toBe(1.01);
    expect(round2(2.675)).toBe(2.68);
    expect(round2(1.004)).toBe(1.0);
    expect(round2(0.125)).toBe(0.13);
  });

  it('rounds exact ties up even when the binary float sits below the tie (finding #2)', () => {
    // These values are represented just below the decimal tie, so naive
    // Math.round(value*100)/100 and the +Number.EPSILON trick round them DOWN.
    expect(round2(2.135)).toBe(2.14);
    expect(round2(4.015)).toBe(4.02);
    expect(round2(2.175)).toBe(2.18);
    expect(round2(0.125)).toBe(0.13);
    expect(round2(1.005)).toBe(1.01);
  });

  it('rounds values below the tie down', () => {
    expect(round2(1.004)).toBe(1.0);
    expect(round2(2.134)).toBe(2.13);
    expect(round2(0.0007)).toBe(0);
  });

  it('rounds values with 4th-decimal digits below the tie down — no double rounding', () => {
    // A toFixed(3) snap rounds these UP to the tie first, then half-up rounds
    // them up again (0.1449 -> '0.145' -> 0.15). True half-up to 2 dp is down.
    expect(round2(0.1449)).toBe(0.14);
    expect(round2(0.1249)).toBe(0.12);
    // Realistic money products from checkout math (review finding, re-review):
    expect(round2(0.63 * 0.23)).toBe(0.14); // IE VAT on a 0.63 taxable
    expect(round2(12.49 * 0.01)).toBe(0.12); // 1% discount on a 12.49 line
  });

  it('handles exponent-form floats', () => {
    expect(round2(1e-7)).toBe(0);
    expect(round2(0.0000001)).toBe(0);
    expect(round2(1234.567)).toBe(1234.57);
    expect(round2(99.995)).toBe(100.0);
  });

  it('leaves already-rounded values alone', () => {
    expect(round2(12.34)).toBe(12.34);
    expect(round2(0)).toBe(0);
  });
});

describe('vatRateForCountry (REQ-18/19/20)', () => {
  it('returns 20% for GB', () => {
    expect(vatRateForCountry('GB')).toBe(0.2);
  });

  it('returns 23% for IE', () => {
    expect(vatRateForCountry('IE')).toBe(0.23);
  });

  it('throws for unknown countries — never a 0% fallback (REQ-20)', () => {
    expect(() => vatRateForCountry('FR')).toThrow(VatRateError);
    expect(() => vatRateForCountry('')).toThrow(VatRateError);
  });
});

describe('couponAppliesToLine (REQ-16/17)', () => {
  const categoryCoupon = { id: 'c1', code: 'FURN10', discountPercent: 10, category: 'furniture' };
  const openCoupon = { id: 'c2', code: 'ALL5', discountPercent: 5, category: null };

  it('applies a category coupon only to matching lines (REQ-16)', () => {
    expect(couponAppliesToLine(categoryCoupon, 'furniture')).toBe(true);
    expect(couponAppliesToLine(categoryCoupon, 'electronics')).toBe(false);
    expect(couponAppliesToLine(categoryCoupon, null)).toBe(false);
  });

  it('applies a category-less coupon to every line (REQ-17)', () => {
    expect(couponAppliesToLine(openCoupon, 'furniture')).toBe(true);
    expect(couponAppliesToLine(openCoupon, 'electronics')).toBe(true);
    expect(couponAppliesToLine(openCoupon, null)).toBe(true);
  });
});

describe('priceOrder (REQ-15..22)', () => {
  it('computes GB VAT at 20% on the taxable amount (REQ-18)', () => {
    const order = priceOrder([line({ unitPrice: 100, qty: 1 })], null, GBP, 'GB');
    expect(order.lines[0]).toMatchObject({ discount: 0, vat: 20, lineTotal: 120 });
    expect(order.total).toBe(120);
  });

  it('computes IE VAT at 23% (REQ-19)', () => {
    const order = priceOrder([line({ unitPrice: 100, qty: 2 })], null, 'EUR', 'IE');
    // 200 taxable -> vat 46 -> total 246
    expect(order.lines[0]).toMatchObject({ vat: 46, lineTotal: 246 });
    expect(order.vatTotal).toBe(46);
  });

  it('rejects a country without a VAT rate before any order exists (REQ-20)', () => {
    expect(() => priceOrder([line()], null, GBP, 'DE')).toThrow(VatRateError);
  });

  it('discounts only matching lines of a category coupon on mixed lines (REQ-16)', () => {
    const coupon = { id: 'c1', code: 'FURN10', discountPercent: 10, category: 'furniture' };
    const order = priceOrder(
      [
        line({ productId: 'p1', category: 'furniture', unitPrice: 100, qty: 1 }),
        line({ productId: 'p2', category: 'electronics', unitPrice: 50, qty: 1 }),
      ],
      coupon,
      GBP,
      'GB',
    );
    expect(order.lines[0]).toMatchObject({ discount: 10, vat: 18, lineTotal: 108 });
    expect(order.lines[1]).toMatchObject({ discount: 0, vat: 10, lineTotal: 60 });
    expect(order.discountTotal).toBe(10);
    expect(order.total).toBe(168);
  });

  it('applies a category-less coupon to every line (REQ-17)', () => {
    const coupon = { id: 'c2', code: 'ALL5', discountPercent: 5, category: null };
    const order = priceOrder(
      [
        line({ category: 'furniture', unitPrice: 100, qty: 1 }),
        line({ category: 'electronics', unitPrice: 40, qty: 1 }),
      ],
      coupon,
      GBP,
      'GB',
    );
    expect(order.lines[0]).toMatchObject({ discount: 5, lineTotal: 114 });
    expect(order.lines[1]).toMatchObject({ discount: 2, lineTotal: 45.6 });
    expect(order.discountTotal).toBe(7);
  });

  it('rounds half-up per line and sums line totals without re-rounding (REQ-21/22)', () => {
    const coupon = { id: 'c3', code: 'ODD7', discountPercent: 7, category: null };
    const order = priceOrder(
      [
        line({ productId: 'p1', unitPrice: 19.99, qty: 3, category: 'electronics' }),
        line({ productId: 'p2', unitPrice: 0.01, qty: 1, category: 'misc' }),
      ],
      coupon,
      GBP,
      'IE',
    );
    // Line 1: 59.97 -> discount 4.20 (59.97*0.07=4.1979 -> 4.20) -> taxable 55.77 -> vat 12.83 -> 68.60
    expect(order.lines[0]).toMatchObject({ discount: 4.2, vat: 12.83, lineTotal: 68.6 });
    // Line 2: 0.01 -> discount 0 (0.0007 -> 0) -> vat 0 -> 0.01
    expect(order.lines[1]).toMatchObject({ discount: 0, vat: 0, lineTotal: 0.01 });
    expect(order.discountTotal).toBe(4.2);
    expect(order.vatTotal).toBe(12.83);
    expect(order.total).toBe(Number((68.6 + 0.01).toFixed(2)));
  });

  it('reports delivery as free (REQ-23) and carries the coupon reference', () => {
    const coupon = { id: 'c9', code: 'FURN10', discountPercent: 10, category: 'furniture' };
    const order = priceOrder([line()], coupon, GBP, 'GB');
    expect(order.delivery).toBe(0);
    expect(order.couponId).toBe('c9');
    expect(order.couponCode).toBe('FURN10');
  });

  it('passes stock split (in-stock vs backordered) through untouched (REQ-10/11)', () => {
    const order = priceOrder(
      [line({ qty: 5, qtyInStock: 2, backorderedQty: 3 })],
      null,
      GBP,
      'GB',
    );
    expect(order.lines[0]).toMatchObject({ qty: 5, qtyInStock: 2, backorderedQty: 3 });
    // Pricing is on the full qty, not just in-stock units.
    expect(order.total).toBe(600);
  });
});

describe('expiryFrom (REQ-25, INV-2)', () => {
  it('adds ten minutes by default', () => {
    const created = new Date('2026-12-05T12:00:00Z');
    expect(expiryFrom(created).toISOString()).toBe('2026-12-05T12:10:00.000Z');
  });

  it('honours a custom expiry budget (test seam for OQ-1)', () => {
    const created = new Date('2026-12-05T12:00:00Z');
    expect(expiryFrom(created, 1).toISOString()).toBe('2026-12-05T12:01:00.000Z');
  });
});
