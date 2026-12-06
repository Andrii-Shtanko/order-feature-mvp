import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import OrderReview, { formatCountdown } from './OrderReview';
import { fetchOrder, payOrder, requestRefund } from '../../api';
import { OrderSnapshotDto } from '@order-mvp/shared';

/**
 * Unit tests for the S2 order-review keyframes (EXPERIENCE.md K0–K2c):
 * countdown chip from the server snapshot, pay success (K2a, server-owned
 * totals), simulated failure retry copy (K2b, REQ-30/31), and the expired
 * explanation with hidden pay controls (K2c, REQ-29). S3 additions cover
 * the buyer refund surface: the button appears only in the submitting
 * session while the payment is Paid (REQ-47), disappears after the
 * request, and the screen is read-only once the payment is Refunded
 * (REQ-52, INV-11).
 */

jest.mock('../../api');

const mockedPayOrder = payOrder as jest.MockedFunction<typeof payOrder>;
const mockedFetchOrder = fetchOrder as jest.MockedFunction<typeof fetchOrder>;
const mockedRequestRefund = requestRefund as jest.MockedFunction<typeof requestRefund>;

const pendingSnapshot: OrderSnapshotDto = {
  id: '99999999-9999-9999-9999-999999999999',
  customerId: 'c',
  email: 'alice@example.com',
  country: 'GB',
  currency: 'GBP',
  status: 'pending',
  paymentStatus: 'pending',
  couponId: null,
  couponCode: null,
  lines: [
    {
      productId: '11111111-1111-1111-1111-111111111111',
      name: 'Oak Dining Chair',
      category: 'furniture',
      qty: 2,
      qtyInStock: 2,
      backorderedQty: 0,
      currency: 'GBP',
      unitPrice: 79.99,
      discount: 0,
      vat: 32,
      lineTotal: 191.98,
    },
  ],
  subtotal: 159.98,
  discountTotal: 0,
  vatTotal: 32,
  total: 191.98,
  delivery: 0,
  refundRequested: false,
  createdAt: new Date(Date.now()).toISOString(),
  expiresAt: new Date(Date.now() + 9 * 60_000).toISOString(),
};

beforeEach(() => {
  mockedPayOrder.mockReset();
  mockedFetchOrder.mockReset();
  mockedRequestRefund.mockReset();
  sessionStorage.clear();
});

describe('formatCountdown', () => {
  it('formats m:ss with zero padding', () => {
    expect(formatCountdown(9 * 60_000 + 5_000)).toBe('9:05');
    expect(formatCountdown(0)).toBe('0:00');
    expect(formatCountdown(-1000)).toBe('0:00');
  });
});

describe('OrderReview', () => {
  it('renders the countdown chip and pay controls while pending (K0)', async () => {
    render(<OrderReview order={pendingSnapshot} refetch={jest.fn()} />);
    expect(screen.getByTestId('countdown')).toHaveTextContent(/^[0-9]+:[0-9]{2}$/);
    expect(screen.getByTestId('pay-success')).toBeInTheDocument();
    expect(screen.getByTestId('pay-failure')).toBeInTheDocument();
    expect(screen.getByTestId('order-total')).toHaveTextContent('£191.98');
  });

  it('notes that line totals already include VAT', () => {
    render(<OrderReview order={pendingSnapshot} refetch={jest.fn()} />);

    // lineTotal = unitPrice × qty − discount + vat (shared DTO), so the
    // per-line figure is VAT-inclusive — say so or it reads as pre-VAT.
    expect(screen.getByText(/incl\. VAT/i)).toBeInTheDocument();
  });

  it('labels what the order status and payment status mean while pending', () => {
    render(<OrderReview order={pendingSnapshot} refetch={jest.fn()} />);

    // Statuses are code words; the labels say what each one means. The pill
    // text and the hint are separate nodes — match the hint text exactly.
    expect(screen.getByText('Order status')).toBeInTheDocument();
    expect(
      screen.getByText('Created and reserved for you — pay within the time shown.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Payment status')).toBeInTheDocument();
    expect(screen.getByText('Awaiting payment.')).toBeInTheDocument();
  });

  it('labels the paid and refunded payment statuses', () => {
    const paid: OrderSnapshotDto = { ...pendingSnapshot, status: 'paid', paymentStatus: 'paid' };
    const { unmount } = render(<OrderReview order={paid} refetch={jest.fn()} />);
    expect(screen.getByText('Payment received in full.')).toBeInTheDocument();
    expect(screen.getByText('Your order is confirmed and moving forward.')).toBeInTheDocument();
    unmount();

    const refunded: OrderSnapshotDto = {
      ...pendingSnapshot,
      status: 'completed',
      paymentStatus: 'refunded',
    };
    render(<OrderReview order={refunded} refetch={jest.fn()} />);
    expect(screen.getByText('Payment refunded to you.')).toBeInTheDocument();
  });

  it('labels the processing and completed order statuses', () => {
    const processing: OrderSnapshotDto = {
      ...pendingSnapshot,
      status: 'processing',
      paymentStatus: 'paid',
    };
    const { unmount } = render(<OrderReview order={processing} refetch={jest.fn()} />);
    expect(screen.getByText('Being prepared for handover.')).toBeInTheDocument();
    unmount();

    const completed: OrderSnapshotDto = {
      ...pendingSnapshot,
      status: 'completed',
      paymentStatus: 'paid',
    };
    render(<OrderReview order={completed} refetch={jest.fn()} />);
    expect(screen.getByText('Done and closed out. Nothing more to pay or do.')).toBeInTheDocument();
  });

  it('shows the paid snapshot after a successful payment (K2a, INV-7)', async () => {
    const paid: OrderSnapshotDto = {
      ...pendingSnapshot,
      status: 'paid',
      paymentStatus: 'paid',
    };
    mockedPayOrder.mockResolvedValue(paid);
    render(<OrderReview order={pendingSnapshot} refetch={jest.fn()} />);

    const user = userEvent.setup();
    await user.click(screen.getByTestId('pay-success'));

    await waitFor(() => {
      expect(screen.getByTestId('confirmation-note')).toBeInTheDocument();
    });
    expect(mockedPayOrder).toHaveBeenCalledWith(pendingSnapshot.id, 'success');
    expect(screen.queryByTestId('pay-success')).not.toBeInTheDocument();
    expect(screen.queryByTestId('countdown')).not.toBeInTheDocument();
  });

  it('shows the server retry copy on simulated failure and keeps pay controls (K2b, REQ-30/31)', async () => {
    mockedPayOrder.mockRejectedValue(
      new Error('Payment failed. You can try again until the order expires.'),
    );
    render(<OrderReview order={pendingSnapshot} refetch={jest.fn()} />);

    const user = userEvent.setup();
    await user.click(screen.getByTestId('pay-failure'));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Payment failed. You can try again until the order expires.',
    );
    expect(screen.getByTestId('pay-success')).toBeInTheDocument();
  });

  it('hides pay controls and shows the expired explanation when expired (K2c, REQ-29)', async () => {
    const expired: OrderSnapshotDto = {
      ...pendingSnapshot,
      status: 'expired',
      paymentStatus: 'pending',
      expiresAt: new Date(Date.now() - 1000).toISOString(),
    };
    render(<OrderReview order={expired} refetch={jest.fn()} />);

    expect(await screen.findByTestId('expired-explanation')).toBeInTheDocument();
    expect(screen.queryByTestId('pay-success')).not.toBeInTheDocument();
    expect(screen.queryByTestId('pay-failure')).not.toBeInTheDocument();
    expect(screen.getByText('expired')).toBeInTheDocument();
  });

  it('paces the retry ~2s after a failed refetch and converges on the fresh snapshot (review #4, pass 2)', async () => {
    jest.useFakeTimers();
    const expired: OrderSnapshotDto = {
      ...pendingSnapshot,
      status: 'pending',
      paymentStatus: 'pending',
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    };
    const fresh: OrderSnapshotDto = {
      ...expired,
      status: 'expired',
    };
    const refetch = jest
      .fn<Promise<OrderSnapshotDto>, []>()
      .mockRejectedValueOnce(new Error('network blip'))
      .mockResolvedValueOnce(fresh);

    render(<OrderReview order={expired} refetch={refetch} />);

    // First refetch fires immediately, fails, and NO retry is scheduled at
    // network speed: after 1s (less than the 2s pacing delay) there is
    // still exactly one call.
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(refetch).toHaveBeenCalledTimes(1);
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(refetch).toHaveBeenCalledTimes(1);

    // Crossing the 2s pacing boundary schedules exactly one additional
    // call — not a tight loop.
    await act(async () => {
      await jest.advanceTimersByTime(1000);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(refetch).toHaveBeenCalledTimes(2);

    // The retry succeeds and the screen converges on the fresh snapshot.
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByText('expired')).toBeInTheDocument();
    expect(screen.queryByTestId('pay-success')).not.toBeInTheDocument();
    jest.useRealTimers();
  });

  it('paces a still-pending refetch result instead of polling at network speed (pass 2)', async () => {
    jest.useFakeTimers();
    const expired: OrderSnapshotDto = {
      ...pendingSnapshot,
      status: 'pending',
      paymentStatus: 'pending',
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    };
    const stillPending: OrderSnapshotDto = { ...expired };
    const refetch = jest.fn<Promise<OrderSnapshotDto>, []>().mockResolvedValue(stillPending);

    render(<OrderReview order={expired} refetch={refetch} />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(refetch).toHaveBeenCalledTimes(1);

    // The worker has not flipped the order yet: the next poll waits the
    // pacing delay rather than firing in a tight loop.
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(refetch).toHaveBeenCalledTimes(1);

    await act(async () => {
      await jest.advanceTimersByTime(1000);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(refetch).toHaveBeenCalledTimes(2);
    jest.useRealTimers();
  });

  // --- S3 refund surface (REQ-46/47/52, INV-9/11) ---------------------------

  const paidSnapshot: OrderSnapshotDto = {
    ...pendingSnapshot,
    status: 'paid',
    paymentStatus: 'paid',
  };

  it('shows the refund button only in the submitting session while Paid (REQ-46/47)', async () => {
    sessionStorage.setItem('orderId', pendingSnapshot.id);
    mockedRequestRefund.mockResolvedValue({ refundRequested: true });
    render(<OrderReview order={paidSnapshot} refetch={jest.fn()} />);

    expect(screen.getByTestId('request-refund')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByTestId('request-refund'));

    expect(mockedRequestRefund).toHaveBeenCalledWith(pendingSnapshot.id);
    await waitFor(() => {
      expect(screen.getByTestId('refund-requested-note')).toBeInTheDocument();
    });
    // One request per order (INV-9): the button is gone after the request.
    expect(screen.queryByTestId('request-refund')).not.toBeInTheDocument();
  });

  it('hides the refund button outside the submitting session (REQ-46)', () => {
    sessionStorage.setItem('orderId', '88888888-8888-8888-8888-888888888888');
    render(<OrderReview order={paidSnapshot} refetch={jest.fn()} />);
    expect(screen.queryByTestId('request-refund')).not.toBeInTheDocument();
  });

  it('hides the refund button when the payment is not Paid', () => {
    sessionStorage.setItem('orderId', pendingSnapshot.id);
    render(<OrderReview order={pendingSnapshot} refetch={jest.fn()} />);
    expect(screen.queryByTestId('request-refund')).not.toBeInTheDocument();
  });

  it('hides the refund button when the snapshot says a refund was already requested (B.15 reload fix)', () => {
    sessionStorage.setItem('orderId', paidSnapshot.id);
    const requested: OrderSnapshotDto = { ...paidSnapshot, refundRequested: true };
    render(<OrderReview order={requested} refetch={jest.fn()} />);

    expect(screen.queryByTestId('request-refund')).not.toBeInTheDocument();
    expect(screen.getByTestId('refund-requested-note')).toBeInTheDocument();
  });

  it('is read-only once the payment is Refunded (REQ-52, INV-11)', async () => {
    sessionStorage.setItem('orderId', pendingSnapshot.id);
    const refunded: OrderSnapshotDto = { ...paidSnapshot, paymentStatus: 'refunded' };
    render(<OrderReview order={refunded} refetch={jest.fn()} />);

    expect(screen.queryByTestId('request-refund')).not.toBeInTheDocument();
    expect(screen.getByTestId('refunded-note')).toBeInTheDocument();
  });

  it('surfaces the server rejection copy for an ineligible refund request', async () => {
    sessionStorage.setItem('orderId', pendingSnapshot.id);
    mockedRequestRefund.mockRejectedValue(
      new Error('A full refund has already been requested for this order.'),
    );
    render(<OrderReview order={paidSnapshot} refetch={jest.fn()} />);

    const user = userEvent.setup();
    await user.click(screen.getByTestId('request-refund'));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A full refund has already been requested for this order.',
    );
  });
});
