import { AdminOrderDetailDto, OrderStatus } from '@order-mvp/shared';
import { formatMoney } from '../../format';
import StatusPill from '../../components/StatusPill';

/**
 * Admin order detail (REQ-41, 43–45, 49–52): snapshot fields, the
 * append-only status history, the refund-request flag, transition buttons
 * and the refund confirm action.
 *
 * Transitions follow the paid-only rule (INV-5): the only valid targets
 * are `paid -> processing` and `processing -> completed`; buttons for
 * invalid targets are disabled with an explanation (REQ-44/45).
 */
export default function AdminOrderDetail({
  order,
  onTransition,
  onConfirmRefund,
  onBack,
}: {
  order: AdminOrderDetailDto;
  onTransition: (to: OrderStatus) => Promise<void>;
  onConfirmRefund: () => Promise<void>;
  /** Navigate back to the admin orders list. Optional for tests/story usage. */
  onBack?: () => void;
}) {
  // Valid transitions from the current order status (map mirrors the
  // server's VALID_TRANSITIONS: paid->processing, processing->completed).
  const allowedTargets: OrderStatus[] =
    order.status === 'paid'
      ? ['processing']
      : order.status === 'processing'
        ? ['completed']
        : [];
  const targets: OrderStatus[] = ['processing', 'completed'];
  const unpaid = order.paymentStatus === 'pending' || order.status === 'pending';

  return (
    <section aria-label="Admin order detail" className="space-y-6">
      <button
        type="button"
        onClick={onBack}
        data-testid="admin-back-to-orders"
        className="text-text-secondary text-sm hover:underline"
      >
        ← Back to orders
      </button>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-text-primary text-[24px] font-semibold">
          Order {order.id.slice(0, 8)}
        </h2>
        {/* Captions under each pill — two bare pills read as a duplicate. */}
        <div className="flex items-start gap-3">
          <div className="text-center">
            <StatusPill label={order.status} status={order.status} />
            <p className="text-text-secondary mt-0.5 text-xs">Order status</p>
          </div>
          <div className="text-center">
            <StatusPill label={order.paymentStatus} status={order.paymentStatus} />
            <p className="text-text-secondary mt-0.5 text-xs">Payment status</p>
          </div>
        </div>
      </div>

      <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
        <div className="flex justify-between sm:block">
          <dt className="text-text-secondary">Customer</dt>
          <dd className="text-text-primary">{order.email}</dd>
        </div>
        <div className="flex justify-between sm:block">
          <dt className="text-text-secondary">Country / currency</dt>
          <dd className="text-text-primary font-mono">
            {order.country} / {order.currency}
          </dd>
        </div>
        <div className="flex justify-between sm:block">
          <dt className="text-text-secondary">Coupon</dt>
          <dd className="text-text-primary font-mono">{order.couponCode ?? '—'}</dd>
        </div>
        <div className="flex justify-between sm:block">
          <dt className="text-text-secondary">Total</dt>
          <dd className="text-text-primary font-mono" data-testid="admin-order-total">
            {formatMoney(order.total, order.currency)}
          </dd>
        </div>
      </dl>

      <div className="divide-border-default divide-border-default rounded-md border">
        {order.lines.map((line, index) => (
          <div
            key={`${line.productId}-${index}`}
            className="flex items-start justify-between px-4 py-3"
          >
            <div>
              <p className="text-text-primary text-sm font-medium">{line.name}</p>
              <p className="font-mono text-text-secondary text-xs">
                {line.qty} × {formatMoney(line.unitPrice, line.currency)}
              </p>
            </div>
            <div className="text-right">
              <p className="font-mono text-sm">{formatMoney(line.lineTotal, line.currency)}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Status history (REQ-41): append-only, oldest first. */}
      <div>
        <h3 className="text-text-primary mb-2 text-[18px] font-semibold">Status history</h3>
        <ul className="divide-border-default divide-y rounded-md border" data-testid="admin-history">
          {order.history.length === 0 && (
            <li className="text-text-secondary px-4 py-3 text-sm">No transitions yet.</li>
          )}
          {order.history.map((entry, index) => (
            <li key={index} className="flex items-center justify-between px-4 py-2 text-sm">
              <span className="font-mono text-text-primary">
                {entry.fromStatus} → {entry.toStatus}
              </span>
              <span className="text-text-secondary">
                by {entry.actor} · {new Date(entry.changedAt).toLocaleString()}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {/* Refund surface (REQ-49–52): only a requested, paid payment can be
          confirmed; after `refunded` the surface is read-only. */}
      {order.refundRequested && order.paymentId && order.paymentStatus === 'paid' && (
        <div className="rounded-md border border-status-refunded bg-status-refunded/10 px-4 py-3">
          <p className="text-text-primary mb-2 text-sm">
            The customer requested a full refund for this payment.
          </p>
          <button
            type="button"
            data-testid="admin-confirm-refund"
            onClick={() => void onConfirmRefund()}
            className="bg-accent hover:bg-accent-hover rounded-md px-4 py-2 text-sm font-medium text-white"
          >
            Confirm full refund
          </button>
        </div>
      )}
      {order.refundRequested && order.paymentStatus === 'refunded' && (
        <p className="text-sm text-status-refunded" data-testid="admin-refund-done">
          Full refund confirmed — payment refunded, order status preserved.
        </p>
      )}

      {/* Transitions (REQ-43–45, INV-5): unpaid orders reject processing. */}
      <div className="flex flex-wrap items-center gap-3">
        {targets.map((target) => {
          const allowed = allowedTargets.includes(target) && !unpaid;
          return (
            <button
              key={target}
              type="button"
              data-testid={`admin-transition-${target}`}
              disabled={!allowed}
              title={
                allowed
                  ? undefined
                  : unpaid
                    ? 'Only paid orders can be processed.'
                    : `Cannot transition from ${order.status} to ${target}.`
              }
              onClick={() => void onTransition(target)}
              className="border-border-default text-text-primary rounded-md border px-4 py-2 text-sm disabled:cursor-not-allowed disabled:text-[#94A3B8]"
            >
              Mark {target}
            </button>
          );
        })}
      </div>
      {unpaid && (
        <p className="text-text-secondary text-sm">
          This order is not paid yet — processing transitions are unavailable.
        </p>
      )}
    </section>
  );
}
