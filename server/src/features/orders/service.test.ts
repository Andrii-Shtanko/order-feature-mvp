import { resolvePaymentStatus } from './service';

describe('resolvePaymentStatus', () => {
  it('derives expired payment status from an expired order without a payment row', () => {
    expect(resolvePaymentStatus('expired', null)).toBe('expired');
  });

  it('keeps pending payment status for an unexpired unpaid order', () => {
    expect(resolvePaymentStatus('pending', null)).toBe('pending');
  });

  it.each(['paid', 'refunded'] as const)(
    'preserves recorded %s payment status even if the order state is expired',
    (paymentStatus) => {
      expect(resolvePaymentStatus('expired', paymentStatus)).toBe(paymentStatus);
    },
  );
});
