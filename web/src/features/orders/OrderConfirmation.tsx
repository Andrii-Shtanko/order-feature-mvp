import { OrderSnapshotDto } from '@order-mvp/shared';
import { formatMoney, STATUS_COLORS } from '../../format';

/**
 * Order confirmation view: renders the 201 checkout snapshot. Every amount
 * on this screen comes from the server snapshot — none is calculated
 * client-side (INV-4). Status pills always carry a text label (DESIGN.md).
 *
 * S3: the confirmation is also read-only after a refund — when the payment
 * is `Refunded` the pill and a note reflect it (REQ-52, INV-11); the
 * refund request itself lives on the order review screen.
 */

export default function OrderConfirmation({ order }: { order: OrderSnapshotDto }) {
  const statusColor = STATUS_COLORS[order.status] ?? 'bg-surface-raised text-text-secondary';
  const paymentColor =
    STATUS_COLORS[order.paymentStatus] ?? 'bg-surface-raised text-text-secondary';

  return (
    <section aria-label="Order confirmation" className="space-y-6">
      <div className="flex items-center gap-3">
        <h2 className="text-text-primary text-[24px] font-semibold">Order confirmed</h2>
        <span className={`rounded-full px-3 py-1 text-xs font-medium ${statusColor}`}>
          {order.status}
        </span>
        <span className={`rounded-full px-3 py-1 text-xs font-medium ${paymentColor}`}>
          {order.paymentStatus}
        </span>
      </div>
      {order.paymentStatus === 'refunded' && (
        <p className="text-status-refunded text-sm" data-testid="confirmation-refunded-note">
          This order has been fully refunded.
        </p>
      )}

      <div className="border-border-default divide-border-default divide-y rounded-md border">
        {order.lines.map((line) => (
          <div key={line.productId} className="flex items-start justify-between px-4 py-3">
            <div>
              <p className="text-text-primary text-sm font-medium">{line.name}</p>
              <p className="font-mono text-text-secondary text-xs">
                {line.qty} × {formatMoney(line.unitPrice, line.currency)}
                {line.backorderedQty > 0 && ` (${line.backorderedQty} backordered)`}
              </p>
            </div>
            <div className="text-right">
              <p className="font-mono text-sm">{formatMoney(line.lineTotal, line.currency)}</p>
              {line.discount > 0 && (
                <p className="font-mono text-xs text-accent">−{formatMoney(line.discount, line.currency)}</p>
              )}
            </div>
          </div>
        ))}
      </div>

      <dl className="space-y-1 text-sm">
        <div className="flex justify-between">
          <dt className="text-text-secondary">Subtotal (before VAT)</dt>
          <dd className="font-mono">
            {/* Server-owned snapshot subtotal (INV-4) — the client never computes amounts. */}
            {formatMoney(order.subtotal, order.currency)}
          </dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-text-secondary">Discount {order.couponCode ? `(${order.couponCode})` : ''}</dt>
          <dd className="font-mono">−{formatMoney(order.discountTotal, order.currency)}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-text-secondary">VAT</dt>
          <dd className="font-mono">{formatMoney(order.vatTotal, order.currency)}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-text-secondary">Delivery</dt>
          <dd className="font-mono">Free</dd>
        </div>
        <div className="border-border-default mt-2 flex justify-between border-t pt-2 text-base font-semibold">
          <dt>Total</dt>
          <dd className="font-mono" data-testid="order-total">
            {formatMoney(order.total, order.currency)}
          </dd>
        </div>
      </dl>
    </section>
  );
}
