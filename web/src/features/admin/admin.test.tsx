import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdminLogin from './AdminLogin';
import AdminOrders from './AdminOrders';
import AdminOrderDetail from './AdminOrderDetail';
import { adminLogin } from '../../api';
import { AdminOrderDetailDto, AdminOrderListItemDto } from '@order-mvp/shared';

/**
 * Unit tests for the S3 admin UI (REQ-40–45, 49–52): login rejects with
 * the neutral server message, the list renders order + payment statuses,
 * the detail renders history and disables invalid transitions, and the
 * refund surface appears only for a requested paid payment (read-only
 * after Refunded).
 */

jest.mock('../../api');

const mockedAdminLogin = adminLogin as jest.MockedFunction<typeof adminLogin>;

describe('AdminLogin (REQ-42)', () => {
  it('submits the entered credentials', async () => {
    mockedAdminLogin.mockResolvedValue({ token: 'token-123' });
    const onLogin = jest.fn();
    render(<AdminLogin onLogin={onLogin} />);

    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Username'), 'admin');
    await user.type(screen.getByLabelText('Password'), 'admin-demo');
    await user.click(screen.getByTestId('admin-login-submit'));

    await waitFor(() => {
      expect(onLogin).toHaveBeenCalledWith('token-123');
    });
    expect(mockedAdminLogin).toHaveBeenCalledWith('admin', 'admin-demo');
  });

  it('shows the neutral server message on failure (401)', async () => {
    mockedAdminLogin.mockRejectedValue(new Error('Invalid admin credentials.'));
    const onLogin = jest.fn();
    render(<AdminLogin onLogin={onLogin} />);

    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Username'), 'admin');
    await user.type(screen.getByLabelText('Password'), 'wrong');
    await user.click(screen.getByTestId('admin-login-submit'));

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid admin credentials.');
    expect(onLogin).not.toHaveBeenCalled();
  });
});

const orders: AdminOrderListItemDto[] = [
  {
    id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    email: 'alice@example.com',
    country: 'GB',
    currency: 'GBP',
    status: 'paid',
    paymentStatus: 'paid',
    refundRequested: false,
    total: 109.2,
    createdAt: '2026-12-06T12:00:00Z',
  },
  {
    id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
    email: 'brendan@example.com',
    country: 'IE',
    currency: 'EUR',
    status: 'pending',
    paymentStatus: 'pending',
    refundRequested: false,
    total: 91,
    createdAt: '2026-12-06T12:05:00Z',
  },
  {
    id: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
    email: 'sinead@example.com',
    country: 'IE',
    currency: 'GBP',
    status: 'expired',
    paymentStatus: 'expired',
    refundRequested: false,
    total: 0,
    createdAt: '2026-12-06T12:06:00Z',
  },
];

describe('AdminOrders (REQ-40)', () => {
  it('renders orders with order and payment statuses and opens detail', async () => {
    const onOpen = jest.fn();
    render(<AdminOrders orders={orders} onOpen={onOpen} />);

    expect(screen.getByText('alice@example.com')).toBeInTheDocument();
    expect(screen.getAllByText('paid').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('pending').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('expired')).toHaveLength(2);
    expect(screen.getByText('£109.20')).toBeInTheDocument();

    await userEvent.click(screen.getByTestId(`admin-order-${orders[0]!.id}`));
    expect(onOpen).toHaveBeenCalledWith(orders[0]!.id);
  });

  it('renders the empty state when there are no orders', () => {
    render(<AdminOrders orders={[]} onOpen={jest.fn()} />);
    expect(screen.getByTestId('admin-orders-empty')).toBeInTheDocument();
  });
});

const detail: AdminOrderDetailDto = {
  id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  customerId: 'c',
  email: 'alice@example.com',
  country: 'GB',
  currency: 'GBP',
  status: 'paid',
  paymentStatus: 'paid',
  couponId: null,
  couponCode: null,
  lines: [
    {
      productId: '11111111-1111-1111-1111-111111111111',
      name: 'Bluetooth Speaker',
      category: 'electronics',
      qty: 2,
      qtyInStock: 2,
      backorderedQty: 0,
      currency: 'GBP',
      unitPrice: 45.5,
      discount: 0,
      vat: 18.2,
      lineTotal: 109.2,
    },
  ],
  subtotal: 91,
  discountTotal: 0,
  vatTotal: 18.2,
  total: 109.2,
  delivery: 0,
  createdAt: '2026-12-06T12:00:00Z',
  expiresAt: '2026-12-06T12:10:00Z',
  history: [
    { fromStatus: 'pending', toStatus: 'paid', changedAt: '2026-12-06T12:01:00Z', actor: 'buyer' },
  ],
  refundRequested: false,
  paymentId: 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
};

describe('AdminOrderDetail (REQ-41/43/44/45, 49–52)', () => {
  it('renders snapshot fields and the status history', () => {
    render(
      <AdminOrderDetail
        order={detail}
        onTransition={jest.fn()}
        onConfirmRefund={jest.fn()}
      />,
    );
    expect(screen.getByText('alice@example.com')).toBeInTheDocument();
    expect(screen.getByTestId('admin-order-total')).toHaveTextContent('£109.20');
    expect(screen.getByTestId('admin-history')).toHaveTextContent('pending → paid');
    expect(screen.getByTestId('admin-history')).toHaveTextContent('buyer');
  });

  it('offers a way back to the orders list', async () => {
    const onBack = jest.fn();
    const user = userEvent.setup();
    render(
      <AdminOrderDetail
        order={detail}
        onTransition={jest.fn()}
        onConfirmRefund={jest.fn()}
        onBack={onBack}
      />,
    );

    await user.click(screen.getByTestId('admin-back-to-orders'));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('labels the header status pills so the pair is tellable apart', () => {
    render(
      <AdminOrderDetail
        order={detail}
        onTransition={jest.fn()}
        onConfirmRefund={jest.fn()}
      />,
    );

    // Two bare pills read as a duplicate; each needs its own caption.
    expect(screen.getByText('Order status')).toBeInTheDocument();
    expect(screen.getByText('Payment status')).toBeInTheDocument();
  });

  it('enables only the valid transition for the current status (REQ-43/45)', async () => {
    const onTransition = jest.fn().mockResolvedValue(undefined);
    render(
      <AdminOrderDetail order={detail} onTransition={onTransition} onConfirmRefund={jest.fn()} />,
    );

    const processing = screen.getByTestId('admin-transition-processing');
    const completed = screen.getByTestId('admin-transition-completed');
    expect(processing).toBeEnabled();
    expect(completed).toBeDisabled();

    await userEvent.click(processing);
    expect(onTransition).toHaveBeenCalledWith('processing');
  });

  it('disables transitions and explains why on an unpaid order (REQ-44)', () => {
    const pending: AdminOrderDetailDto = {
      ...detail,
      status: 'pending',
      paymentStatus: 'pending',
      history: [],
      paymentId: null,
    };
    render(
      <AdminOrderDetail
        order={pending}
        onTransition={jest.fn()}
        onConfirmRefund={jest.fn()}
      />,
    );
    expect(screen.getByTestId('admin-transition-processing')).toBeDisabled();
    expect(screen.getByText(/not paid yet/)).toBeInTheDocument();
  });

  it('disables transitions on a completed order (REQ-45 invalid/repeat)', () => {
    const completed: AdminOrderDetailDto = {
      ...detail,
      status: 'completed',
      history: [
        ...detail.history,
        {
          fromStatus: 'paid',
          toStatus: 'processing',
          changedAt: '2026-12-06T12:02:00Z',
          actor: 'admin',
        },
        {
          fromStatus: 'processing',
          toStatus: 'completed',
          changedAt: '2026-12-06T12:03:00Z',
          actor: 'admin',
        },
      ],
    };
    render(
      <AdminOrderDetail
        order={completed}
        onTransition={jest.fn()}
        onConfirmRefund={jest.fn()}
      />,
    );
    expect(screen.getByTestId('admin-transition-processing')).toBeDisabled();
    expect(screen.getByTestId('admin-transition-completed')).toBeDisabled();
  });

  it('shows the refund confirm action only for a requested, paid payment (REQ-49)', async () => {
    const onConfirmRefund = jest.fn().mockResolvedValue(undefined);
    const requested: AdminOrderDetailDto = { ...detail, refundRequested: true };
    render(
      <AdminOrderDetail
        order={requested}
        onTransition={jest.fn()}
        onConfirmRefund={onConfirmRefund}
      />,
    );

    expect(screen.getByTestId('admin-confirm-refund')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('admin-confirm-refund'));
    expect(onConfirmRefund).toHaveBeenCalledTimes(1);
  });

  it('hides the refund action when no refund was requested (INV-9)', () => {
    render(
      <AdminOrderDetail
        order={detail}
        onTransition={jest.fn()}
        onConfirmRefund={jest.fn()}
      />,
    );
    expect(screen.queryByTestId('admin-confirm-refund')).not.toBeInTheDocument();
  });

  it('is read-only after the payment is refunded (REQ-52, INV-11)', () => {
    const refunded: AdminOrderDetailDto = {
      ...detail,
      refundRequested: true,
      paymentStatus: 'refunded',
    };
    render(
      <AdminOrderDetail
        order={refunded}
        onTransition={jest.fn()}
        onConfirmRefund={jest.fn()}
      />,
    );
    expect(screen.queryByTestId('admin-confirm-refund')).not.toBeInTheDocument();
    expect(screen.getByTestId('admin-refund-done')).toBeInTheDocument();
  });
});
