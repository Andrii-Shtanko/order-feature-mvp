import { validateCheckout } from './validate';

/**
 * Unit tests for checkout payload validation — 400 vs 422 split and the
 * "no amount fields" shape (INV-4 by construction).
 */

describe('validateCheckout', () => {
  const valid = {
    email: 'alice@example.com',
    country: 'GB',
    currency: 'GBP',
    lines: [{ productId: '11111111-1111-1111-1111-111111111111', qty: 2 }],
  };

  it('accepts a valid payload with GB/GBP (REQ-04)', () => {
    const result = validateCheckout(valid);
    expect(result).toMatchObject({
      email: 'alice@example.com',
      country: 'GB',
      currency: 'GBP',
      couponId: null,
    });
  });

  it('normalises email casing and whitespace', () => {
    const result = validateCheckout({ ...valid, email: '  Alice@Example.COM ' });
    expect(result.email).toBe('alice@example.com');
  });

  it.each([undefined, null, 123, ''])('rejects a missing/invalid email with 422', (email) => {
    expect(() => validateCheckout({ ...valid, email })).toThrowError(
      expect.objectContaining({ status: 422 }),
    );
  });

  it.each(['FR', 'DE', '', 'gb'])('rejects a country outside GB/IE with 422 (REQ-05)', (country) => {
    expect(() => validateCheckout({ ...valid, country })).toThrowError(
      expect.objectContaining({ status: 422 }),
    );
  });

  it.each(['USD', 'eur', ''])('rejects an unsupported currency with 422', (currency) => {
    expect(() => validateCheckout({ ...valid, currency })).toThrowError(
      expect.objectContaining({ status: 422 }),
    );
  });

  it('rejects a non-uuid coupon id with the generic coupon error (REQ-12/14 style)', () => {
    expect(() => validateCheckout({ ...valid, couponId: 'nope' })).toThrowError(
      expect.objectContaining({ status: 422, message: "This coupon can't be applied to your order." }),
    );
  });

  it('rejects an empty or missing lines array', () => {
    expect(() => validateCheckout({ ...valid, lines: [] })).toThrowError(
      expect.objectContaining({ status: 422 }),
    );
    expect(() => validateCheckout({ ...valid, lines: undefined })).toThrowError(
      expect.objectContaining({ status: 422 }),
    );
  });

  it('rejects zero, negative and non-integer qty with 422', () => {
    for (const qty of [0, -1, 1.5, '2']) {
      expect(() => validateCheckout({ ...valid, lines: [{ ...valid.lines[0]!, qty }] })).toThrowError(
        expect.objectContaining({ status: 422 }),
      );
    }
  });

  it('rejects qty above the 999 demo ceiling with 422, not a 500 overflow (B.12)', () => {
    // 2^31 would overflow the order_lines.qty INTEGER column at insert time;
    // validation must reject it before any row is written.
    for (const qty of [1000, 2 ** 31, Number.MAX_SAFE_INTEGER]) {
      expect(() => validateCheckout({ ...valid, lines: [{ ...valid.lines[0]!, qty }] })).toThrowError(
        expect.objectContaining({ status: 422 }),
      );
    }
    // The boundary itself stays valid.
    expect(
      validateCheckout({ ...valid, lines: [{ ...valid.lines[0]!, qty: 999 }] }).lines[0]!.qty,
    ).toBe(999);
  });

  it('rejects a malformed body with 400', () => {
    expect(() => validateCheckout(null)).toThrowError(expect.objectContaining({ status: 400 }));
    expect(() => validateCheckout('nope')).toThrowError(expect.objectContaining({ status: 400 }));
  });

  it('ignores any client-supplied amount fields (INV-4 by construction)', () => {
    const result = validateCheckout({
      ...valid,
      total: 0,
      vat: 0,
      unitPrice: 0,
      discount: 0,
      lines: [{ ...valid.lines[0], unitPrice: 0, lineTotal: 0 }],
    });
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]).toEqual({
      productId: valid.lines[0]!.productId,
      qty: 2,
    });
  });
});
