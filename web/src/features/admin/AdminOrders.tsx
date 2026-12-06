import { AdminOrderListItemDto } from '@order-mvp/shared';
import { formatMoney, STATUS_COLORS } from '../../format';

/**
 * Admin orders table (REQ-40): every order with its order + payment
 * statuses, the refund-request flag and the server-owned total. Rows open
 * the admin order detail.
 */
export default function AdminOrders({
  orders,
  onOpen,
}: {
  orders: AdminOrderListItemDto[];
  onOpen: (orderId: string) => void;
}) {
  return (
    <section aria-label="Admin orders" className="space-y-4">
      <h2 className="text-text-primary text-[24px] font-semibold">Orders</h2>
      {orders.length === 0 ? (
        <p className="text-text-secondary text-sm" data-testid="admin-orders-empty">
          No orders yet.
        </p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-text-secondary border-border-default border-b text-left">
              <th className="px-2 py-2 font-medium">Order</th>
              <th className="px-2 py-2 font-medium">Customer</th>
              <th className="px-2 py-2 font-medium">Status</th>
              <th className="px-2 py-2 font-medium">Payment</th>
              <th className="px-2 py-2 font-medium">Refund</th>
              <th className="px-2 py-2 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody className="divide-border-default divide-y">
            {orders.map((order) => (
              <tr key={order.id} className="hover:bg-surface-raised">
                <td className="px-2 py-2">
                  <button
                    type="button"
                    data-testid={`admin-order-${order.id}`}
                    onClick={() => onOpen(order.id)}
                    className="text-accent hover:underline"
                  >
                    {order.id.slice(0, 8)}
                  </button>
                </td>
                <td className="text-text-secondary px-2 py-2">{order.email}</td>
                <td className="px-2 py-2">
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-medium ${
                      STATUS_COLORS[order.status] ?? 'bg-surface-raised text-text-secondary'
                    }`}
                  >
                    {order.status}
                  </span>
                </td>
                <td className="px-2 py-2">
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-medium ${
                      STATUS_COLORS[order.paymentStatus] ??
                      'bg-surface-raised text-text-secondary'
                    }`}
                  >
                    {order.paymentStatus}
                  </span>
                </td>
                <td className="text-text-secondary px-2 py-2">
                  {order.refundRequested ? 'Requested' : '—'}
                </td>
                <td className="px-2 py-2 text-right font-mono">
                  {formatMoney(order.total, order.currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
