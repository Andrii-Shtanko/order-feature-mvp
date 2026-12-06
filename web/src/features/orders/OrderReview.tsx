import { useEffect, useRef, useState } from 'react';
import { OrderSnapshotDto, PaymentOutcome } from '@order-mvp/shared';
import { payOrder, requestRefund } from '../../api';
import { formatMoney } from '../../format';
import StatusPill from '../../components/StatusPill';

/**
 * Order review screen (S2/S3) — EXPERIENCE.md keyframes K0–K2c:
 * - K0: snapshot with pay buttons and the countdown chip `m:ss` from
 *   `expiresAt` (display-only; every state decision is a server response).
 * - K1: `Paying…` — buttons disabled while the request is in flight.
 * - K2a: success — paid pill and confirmation copy from the server
 *   snapshot (INV-4); the email arrives later in `/mailbox` (INV-7).
 * - K2b: simulated payment failure — error row with retry copy (REQ-30),
 *   pay buttons return (REQ-31).
 * - K2c: expired — pay controls disappear and the expired explanation
 *   shows (REQ-29); the state always comes from a refetched snapshot, the
 *   client never flips status locally.
 *
 * S3 adds the buyer refund surface: «Request full refund» appears only in
 * the submitting browser session (sessionStorage orderId, REQ-46/47) while
 * the payment is `Paid`, and the screen is read-only about the refund once
 * the payment is `Refunded` (REQ-52, INV-11).
 */

export interface OrderReviewProps {
  order: OrderSnapshotDto;
  /** Refetches the snapshot from the server (used after pay / on expiry). */
  refetch: () => Promise<OrderSnapshotDto>;
}

/** Formats the remaining time as `m:ss` for the countdown chip. */
export function formatCountdown(msRemaining: number): string {
  const clamped = Math.max(msRemaining, 0);
  const totalSeconds = Math.floor(clamped / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/** Delay between K2c recovery refetch attempts (pacing, not a tight loop). */
const REFETCH_RETRY_MS = 2000;

export default function OrderReview({ order, refetch }: OrderReviewProps) {
  const [snapshot, setSnapshot] = useState<OrderSnapshotDto>(order);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // Bumped only when a K2c refetch fails (after the retry delay) — it is
  // the sole re-fire driver for the recovery effect, so `refetch` identity
  // churn (App's refetchOrder depends on [order]) cannot re-trigger it.
  const [refetchAttempt, setRefetchAttempt] = useState(0);
  const [refundRequesting, setRefundRequesting] = useState(false);
  // Optimistic marker for this session's refund request — the server flag
  // is authoritative; the buyer view of the refund state itself is the
  // paymentStatus (`Refunded`) from a refetched snapshot.
  // B.15: the server snapshot carries `refundRequested`, so a reload (or a
  // refetch) restores the requested state instead of re-rendering the
  // button. The local flag only flips optimistically after our own request
  // succeeds, until the next snapshot lands.
  const [refundRequestedLocal, setRefundRequestedLocal] = useState(false);
  const refundRequested = refundRequestedLocal || snapshot.refundRequested === true;
  // Latest refetch fn, read through a ref so its changing identity never
  // lands in the effect's dependency list.
  const refetchRef = useRef(refetch);
  refetchRef.current = refetch;

  // Countdown is display-only (EXPERIENCE.md assumption): it renders time
  // left from the server-owned `expiresAt`; the server still owns every
  // state decision (deadline is data, INV-2/INV-3).
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const msRemaining = new Date(snapshot.expiresAt).getTime() - now;
  const expiredLocally = msRemaining <= 0;

  // K2c: once the countdown hits zero, refetch the snapshot so the expired
  // state (and stock release) comes from the server, not a local guess.
  // Recovery is paced: if the refetch fails (or the order is still not
  // expired server-side), the next attempt is scheduled after
  // REFETCH_RETRY_MS and the timer is cleared on cleanup — no request
  // loop tighter than that. Convergence is preserved: a failed refetch
  // still re-fires and the screen converges on the fresh snapshot.
  useEffect(() => {
    if (!expiredLocally || snapshot.status === 'expired' || paying) return;
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    refetchRef.current()
      .then((fresh) => {
        if (cancelled) return;
        setSnapshot(fresh);
        if (fresh.status !== 'expired') {
          // Still pending server-side: pace the next poll.
          retryTimer = setTimeout(
            () => setRefetchAttempt((attempt) => attempt + 1),
            REFETCH_RETRY_MS,
          );
        }
      })
      .catch(() => {
        if (cancelled) return;
        // Pace the retry instead of re-firing synchronously.
        retryTimer = setTimeout(
          () => setRefetchAttempt((attempt) => attempt + 1),
          REFETCH_RETRY_MS,
        );
      });
    return () => {
      cancelled = true;
      if (retryTimer !== null) clearTimeout(retryTimer);
    };
  }, [expiredLocally, snapshot.status, paying, refetchAttempt]);

  async function handlePay(outcome: PaymentOutcome) {
    if (paying) return;
    setError(null);
    setPaying(true);
    try {
      const paid = await payOrder(snapshot.id, outcome);
      setSnapshot(paid);
    } catch (err) {
      // K2b: the server's message (422 retry copy or 409 expired).
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setPaying(false);
    }
  }

  // REQ-46/47 session scope: the refund surface exists only in the browser
  // session that submitted the order (sessionStorage orderId set by the
  // checkout flow). Storage being unavailable simply hides the button.
  const [sessionOrderId] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem('orderId');
    } catch {
      return null;
    }
  });
  const inSubmittingSession = sessionOrderId === snapshot.id;

  async function handleRefundRequest() {
    if (refundRequesting) return;
    setError(null);
    setRefundRequesting(true);
    try {
      await requestRefund(snapshot.id);
      setRefundRequestedLocal(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setRefundRequesting(false);
    }
  }

  const isPaid = snapshot.paymentStatus === 'paid' || snapshot.status === 'paid';
  const isExpired = snapshot.status === 'expired';

  // Statuses are code words — each pill gets a plain-language explanation of
  // what it means for this order right now.
  const ORDER_STATUS_HINTS: Record<string, string> = {
    pending: 'Created and reserved for you — pay within the time shown.',
    paid: 'Your order is confirmed and moving forward.',
    processing: 'Being prepared for handover.',
    completed: 'Done and closed out. Nothing more to pay or do.',
    expired: 'Time ran out — the reserved items were released.',
  };
  const PAYMENT_STATUS_HINTS: Record<string, string> = {
    pending: 'Awaiting payment.',
    paid: 'Payment received in full.',
    refunded: 'Payment refunded to you.',
  };

  return (
    <section aria-label="Order review" className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-text-primary text-[24px] font-semibold">Order review</h2>
        <div className="flex items-center gap-3">
          {/* K0 countdown chip `m:ss` from the server-owned expiresAt. */}
          {!isPaid && !isExpired && (
            <span
              data-testid="countdown"
              aria-label="Time left to pay"
              className={`font-mono rounded-full px-3 py-1 text-xs font-medium ${
                expiredLocally
                  ? 'bg-status-expired/10 text-status-expired'
                  : 'bg-surface-raised text-text-secondary'
              }`}
            >
              {expiredLocally ? '0:00' : formatCountdown(msRemaining)}
            </span>
          )}
        </div>
      </div>

      {/* What the statuses mean (buyer-facing gloss). */}
      <dl className="text-text-secondary grid grid-cols-1 gap-1 text-sm sm:grid-cols-2">
        <div className="flex justify-between gap-3 sm:block">
          <dt className="text-text-primary text-sm font-medium">Order status</dt>
          <dd>
            <StatusPill label={snapshot.status} status={snapshot.status} />{' '}
            {ORDER_STATUS_HINTS[snapshot.status]}
          </dd>
        </div>
        <div className="flex justify-between gap-3 sm:block">
          <dt className="text-text-primary text-sm font-medium">Payment status</dt>
          <dd>
            <StatusPill label={snapshot.paymentStatus} status={snapshot.paymentStatus} />{' '}
            {PAYMENT_STATUS_HINTS[snapshot.paymentStatus] ?? 'Awaiting payment.'}
          </dd>
        </div>
      </dl>

      {error && (
        <div
          role="alert"
          className="rounded-md border border-status-expired bg-status-expired/10 px-4 py-3 text-sm text-status-expired"
        >
          {error}
        </div>
      )}

      {isExpired && (
        <p className="text-text-secondary text-sm" data-testid="expired-explanation">
          This order expired because payment was not completed in time. The reserved items
          were returned to stock — you can start a new order from the catalog.
        </p>
      )}

      <div className="divide-border-default divide-border-default rounded-md border">
        {/* Per-line amounts are VAT-inclusive (lineTotal = unitPrice × qty −
            discount + vat, shared DTO) — note it so the figure is not read
            as pre-VAT. */}
        <p className="text-text-secondary border-b px-4 pt-3 pb-2 text-xs">
          Line amounts are incl. VAT.
        </p>
        {snapshot.lines.map((line, index) => (
          <div
            key={`${line.productId}-${index}`}
            className="flex items-start justify-between px-4 py-3"
          >
            <div>
              <p className="text-text-primary text-sm font-medium">{line.name}</p>
              <p className="font-mono text-text-secondary text-xs">
                {line.qty} × {formatMoney(line.unitPrice, line.currency)}
                {line.backorderedQty > 0 && ` (${line.backorderedQty} backordered)`}
              </p>
            </div>
            <div className="text-right">
              <p className="font-mono text-sm">{formatMoney(line.lineTotal, line.currency)}</p>
            </div>
          </div>
        ))}
      </div>

      <dl className="space-y-1 text-sm">
        <div className="flex justify-between">
          <dt className="text-text-secondary">Subtotal (before VAT)</dt>
          <dd className="font-mono">{formatMoney(snapshot.subtotal, snapshot.currency)}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-text-secondary">
            Discount {snapshot.couponCode ? `(${snapshot.couponCode})` : ''}
          </dt>
          <dd className="font-mono">−{formatMoney(snapshot.discountTotal, snapshot.currency)}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-text-secondary">VAT</dt>
          <dd className="font-mono">{formatMoney(snapshot.vatTotal, snapshot.currency)}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-text-secondary">Delivery</dt>
          <dd className="font-mono">Free</dd>
        </div>
        <div className="border-border-default mt-2 flex justify-between border-t pt-2 text-base font-semibold">
          <dt>Total</dt>
          <dd className="font-mono" data-testid="order-total">
            {formatMoney(snapshot.total, snapshot.currency)}
          </dd>
        </div>
      </dl>

      {/* K0/K1 pay controls: hidden once paid (K2a) or expired (K2c). */}
      {!isPaid && !isExpired && (
        <div className="flex items-center gap-3">
          <button
            type="button"
            data-testid="pay-success"
            disabled={paying}
            onClick={() => handlePay('success')}
            className="bg-accent hover:bg-accent-hover rounded-md px-4 py-2 text-sm font-medium text-white disabled:bg-[#94A3B8]"
          >
            {paying ? 'Paying…' : 'Pay now'}
          </button>
          <button
            type="button"
            data-testid="pay-failure"
            disabled={paying}
            onClick={() => handlePay('failure')}
            className="border-border-default text-text-primary rounded-md border px-4 py-2 text-sm"
          >
            Simulate failed payment
          </button>
        </div>
      )}

      {isPaid && (
        <p className="text-accent text-sm" data-testid="confirmation-note">
          Payment confirmed. A confirmation email is on its way to your mailbox.
        </p>
      )}

      {/* Buyer refund surface (REQ-47/48, REQ-52, INV-11): only in the
          submitting session, only while the payment is `Paid`; after
          `Refunded` the surface is read-only. The one-request rule and
          eligibility are enforced by the server (INV-9). */}
      {isPaid && inSubmittingSession && snapshot.paymentStatus === 'paid' && !refundRequested && (
        <div className="border-border-default rounded-md border px-4 py-3">
          <button
            type="button"
            data-testid="request-refund"
            disabled={refundRequesting}
            onClick={() => void handleRefundRequest()}
            className="border-status-refunded text-status-refunded hover:bg-status-refunded/10 rounded-md border px-4 py-2 text-sm font-medium disabled:opacity-50"
          >
            {refundRequesting ? 'Requesting…' : 'Request full refund'}
          </button>
          <p className="text-text-secondary mt-2 text-xs">
            You can request one full refund for this order. An administrator will confirm it.
          </p>
        </div>
      )}
      {refundRequested && snapshot.paymentStatus === 'paid' && (
        <p className="text-status-refunded text-sm" data-testid="refund-requested-note">
          Full refund requested. An administrator will review it — the order status stays
          unchanged until then.
        </p>
      )}
      {snapshot.paymentStatus === 'refunded' && (
        <p className="text-status-refunded text-sm" data-testid="refunded-note">
          This order has been fully refunded.
        </p>
      )}
    </section>
  );
}
