import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import { fetchCatalog, fetchCheckoutContext, fetchMailbox, fetchOrder, resolveCouponCode, submitCheckout } from './api';
import { CatalogDto, OrderSnapshotDto } from '@order-mvp/shared';

/**
 * Unit tests for the App buyer flow: catalog render (REQ-01), checkout
 * submission (REQ-04), coupon code resolution (finding #1), prefill from
 * checkout context (finding #8), confirmation from the server snapshot
 * (INV-4, server-owned subtotal).
 */

jest.mock('./api');

const mockedFetchCatalog = fetchCatalog as jest.MockedFunction<typeof fetchCatalog>;
const mockedSubmitCheckout = submitCheckout as jest.MockedFunction<typeof submitCheckout>;
const mockedResolveCouponCode = resolveCouponCode as jest.MockedFunction<typeof resolveCouponCode>;
const mockedFetchCheckoutContext = fetchCheckoutContext as jest.MockedFunction<
  typeof fetchCheckoutContext
>;
const mockedFetchOrder = fetchOrder as jest.MockedFunction<typeof fetchOrder>;
const mockedFetchMailbox = fetchMailbox as jest.MockedFunction<typeof fetchMailbox>;

const catalog: CatalogDto = {
  products: [
    {
      id: '11111111-1111-1111-1111-111111111111',
      name: 'Oak Dining Chair',
      description: 'Solid oak dining chair.',
      category: 'furniture',
      stock: 12,
      allowSellingWhenOutOfStock: false,
      prices: { GBP: 79.99, EUR: 92.5 },
    },
    {
      id: '22222222-2222-2222-2222-222222222222',
      name: 'Studio Lamp (EUR)',
      description: 'EUR-only product.',
      category: 'electronics',
      stock: 8,
      allowSellingWhenOutOfStock: false,
      prices: { EUR: 60.0 },
    },
  ],
};

const snapshot: OrderSnapshotDto = {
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
  createdAt: '2026-12-05T12:00:00Z',
  expiresAt: '2026-12-05T12:10:00Z',
};

beforeEach(() => {
  mockedFetchCatalog.mockReset();
  mockedSubmitCheckout.mockReset();
  mockedResolveCouponCode.mockReset();
  mockedFetchCheckoutContext.mockReset();
  mockedFetchOrder.mockReset();
  mockedFetchMailbox.mockReset();
  mockedFetchMailbox.mockResolvedValue({ messages: [] });
  sessionStorage.clear();
});

describe('App (S1 buyer flow)', () => {
  it('shows the email gate instead of the catalog when no session email is stored', async () => {
    mockedFetchCatalog.mockResolvedValue(catalog);
    render(<App />);

    expect(await screen.findByLabelText('Email')).toBeInTheDocument();
    expect(screen.queryByText('Oak Dining Chair')).not.toBeInTheDocument();
  });

  it('lets a submitted email through to the catalog and prefills checkout read-only', async () => {
    mockedFetchCatalog.mockResolvedValue(catalog);
    const user = userEvent.setup();
    render(<App />);

    await screen.findByLabelText('Email');
    await user.type(screen.getByLabelText('Email'), 'alice@example.com');
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByText('Oak Dining Chair')).toBeInTheDocument();
    expect(sessionStorage.getItem('buyerEmail')).toBe('alice@example.com');
    expect(screen.getByLabelText('Email')).toHaveValue('alice@example.com');
    expect(screen.getByLabelText('Email')).toHaveAttribute('readonly');
  });

  it('hides Mailbox and Admin nav links until the gate is passed', async () => {
    mockedFetchCatalog.mockResolvedValue(catalog);
    render(<App />);

    expect(await screen.findByLabelText('Email')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mailbox' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Admin' })).not.toBeInTheDocument();
  });

  it('hides Mailbox and Admin nav links on the review screen reached with no session email', async () => {
    // Reload with orderId set but buyerEmail cleared (Focus #1): review must
    // render, and the nav must stay gated — the review phase itself needs no
    // email, but nothing beyond it may assume one.
    mockedFetchCatalog.mockResolvedValue(catalog);
    mockedFetchOrder.mockResolvedValue(snapshot);
    sessionStorage.setItem('orderId', snapshot.id);
    render(<App />);

    expect(await screen.findByText('Order review')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mailbox' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Admin' })).not.toBeInTheDocument();
  });

  it('keeps the gate working when sessionStorage is unavailable', async () => {
    mockedFetchCatalog.mockResolvedValue(catalog);
    const getItem = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('storage blocked', 'SecurityError');
    });
    render(<App />);

    // Gate still renders instead of crashing.
    expect(await screen.findByLabelText('Email')).toBeInTheDocument();
    getItem.mockRestore();
  });

  it('a manual currency choice survives navigating away and back (B.16)', async () => {
    mockedFetchCatalog.mockResolvedValue(catalog);
    mockedFetchCheckoutContext.mockResolvedValue({ country: 'IE', currency: 'EUR' });
    const user = userEvent.setup();
    render(<App />);
    await passEmailGate(user);

    // Prefill lands (IE/EUR), then the buyer overrides the currency manually.
    await waitFor(() => {
      expect(screen.getByLabelText('Currency')).toHaveValue('EUR');
    });
    await user.selectOptions(screen.getByLabelText('Currency'), 'GBP');

    // Navigate to Mailbox (unmounts CheckoutForm) and back to Catalog —
    // the manual choice must survive the remount.
    await user.click(screen.getByRole('button', { name: 'Mailbox' }));
    await screen.findByRole('heading', { name: 'Mailbox' });
    await user.click(screen.getByRole('button', { name: 'Catalog' }));
    await screen.findByText('Oak Dining Chair');

    expect(screen.getByLabelText('Currency')).toHaveValue('GBP');
  });

  it('the catalog price highlight follows the prefilled session currency', async () => {
    mockedFetchCatalog.mockResolvedValue(catalog);
    mockedFetchCheckoutContext.mockResolvedValue({ country: 'IE', currency: 'EUR' });
    const user = userEvent.setup();
    render(<App />);
    await passEmailGate(user);

    // Checkout currency prefills to EUR — the catalog highlight must follow.
    await waitFor(() => {
      const chair = '11111111-1111-1111-1111-111111111111';
      expect(screen.getByTestId(`price-active-${chair}`)).toHaveTextContent('€92.50');
    });
  });

  it('clears the stored order when the session email changes (review reload bug)', async () => {
    // Session with an order, then "Not you?" and a different email: the old
    // order must not resurrect on reload — it belongs to the first buyer.
    mockedFetchCatalog.mockResolvedValue(catalog);
    // Fresh deadline: the review screen must trust the snapshot, not start
    // its paced refetch (which would call fetchOrder — mocked away here).
    mockedSubmitCheckout.mockResolvedValue({
      ...snapshot,
      expiresAt: new Date(Date.now() + 9 * 60_000).toISOString(),
    });
    mockedFetchCheckoutContext.mockResolvedValue({ country: 'GB', currency: 'GBP' });
    mockedFetchOrder.mockReset(); // any fetch of the old order would be a bug signal
    const user = userEvent.setup();
    render(<App />);
    await passEmailGate(user);

    await user.click(screen.getByRole('button', { name: 'Increase quantity of Oak Dining Chair' }));
    await user.click(screen.getByRole('button', { name: 'Place order' }));
    await screen.findByText('Order review');
    expect(sessionStorage.getItem('orderId')).toBe(snapshot.id);

    await user.click(screen.getByRole('button', { name: 'Catalog' }));
    await user.click(screen.getByRole('button', { name: /Not you\?/ }));
    expect(await screen.findByLabelText('Email gate')).toBeInTheDocument();
    expect(sessionStorage.getItem('orderId')).toBeNull();

    // New buyer signs in; reload lands in the catalog, never the old review.
    sessionStorage.setItem('buyerEmail', 'brendan@example.com');
    const second = render(<App />);
    await screen.findByText('Oak Dining Chair');
    expect(screen.queryByText('Order review')).not.toBeInTheDocument();
    second.unmount();
  });

  it('offers a way back to the gate from checkout ("Not you?")', async () => {
    mockedFetchCatalog.mockResolvedValue(catalog);
    const user = userEvent.setup();
    render(<App />);
    await passEmailGate(user);

    await user.click(screen.getByRole('button', { name: /Not you\?/ }));

    // Back at the gate (its form is uniquely labelled); the session email
    // is cleared — a typo at the gate is recoverable (review I-5).
    expect(await screen.findByLabelText('Email gate')).toBeInTheDocument();
    expect(sessionStorage.getItem('buyerEmail')).toBeNull();
  });

  it('restores the session email from sessionStorage on reload', async () => {
    sessionStorage.setItem('buyerEmail', 'alice@example.com');
    mockedFetchCatalog.mockResolvedValue(catalog);
    render(<App />);

    expect(await screen.findByText('Oak Dining Chair')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveValue('alice@example.com');
  });

  it('opens the mailbox from the new-mail toast', async () => {
    mockedFetchCheckoutContext.mockResolvedValue({ country: 'GB', currency: 'GBP' });
    // First poll (on mount) seeds the marker with one old message…
    mockedFetchMailbox.mockResolvedValueOnce({
      messages: [
        {
          id: 'm1',
          to: 'alice@example.com',
          body: 'old',
          deliveredAt: '2026-12-06T12:00:00.000Z',
        },
      ],
    });
    // …and every later poll returns a new one on top.
    mockedFetchMailbox.mockResolvedValue({
      messages: [
        {
          id: 'm2',
          to: 'alice@example.com',
          body: 'fresh',
          deliveredAt: '2026-12-06T12:05:00.000Z',
        },
      ],
    });
    mockedFetchCatalog.mockResolvedValue(catalog);
    const user = userEvent.setup();
    render(<App />);
    await passEmailGate(user);

    // The toast appears at the next poll tick; clicking it lands in Mailbox.
    const toast = await screen.findByRole(
      'button',
      { name: /new notification/i },
      { timeout: 15000 },
    );
    await user.click(toast);

    expect(
      await screen.findByRole('heading', { name: 'Mailbox' }),
    ).toBeInTheDocument();
    // Toast acknowledged — it does not linger.
    expect(screen.queryByRole('button', { name: /new notification/i })).not.toBeInTheDocument();
  }, 20_000);

  // Existing-flow helper: every pre-gate test must pass the email gate
  // before it can see the catalog.
  async function passEmailGate(user: ReturnType<typeof userEvent.setup>): Promise<void> {
    await screen.findByLabelText('Email');
    await user.type(screen.getByLabelText('Email'), 'alice@example.com');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByText('Oak Dining Chair');
  }

  it('renders the catalog with names, stock, and prices (REQ-01)', async () => {
    mockedFetchCatalog.mockResolvedValue(catalog);
    const user = userEvent.setup();
    render(<App />);
    await passEmailGate(user);

    expect(screen.getByText('£79.99')).toBeInTheDocument();
    expect(screen.getByText('€92.50')).toBeInTheDocument();
    expect(screen.getByTestId('stock-11111111-1111-1111-1111-111111111111')).toHaveTextContent(
      '12 in stock',
    );
  });

  it('shows the order-currency price first and highlights it in the catalog (REQ-01)', async () => {
    mockedFetchCatalog.mockResolvedValue(catalog);
    const user = userEvent.setup();
    render(<App />);
    await passEmailGate(user);

    // Default order currency is GBP: the GBP price is the primary figure,
    // the EUR price is a muted reference (shown, not required, by REQ-01).
    const chair = '11111111-1111-1111-1111-111111111111';
    const active = screen.getByTestId(`price-active-${chair}`);
    expect(active).toHaveTextContent('£79.99');
    const muted = screen.getByTestId(`price-muted-${chair}`);
    expect(muted).toHaveTextContent('€92.50');
    expect(active.compareDocumentPosition(muted) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows the empty state when no products are available', async () => {
    mockedFetchCatalog.mockResolvedValue({ products: [] });
    const user = userEvent.setup();
    render(<App />);
    await user.type(screen.getByLabelText('Email'), 'alice@example.com');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('No products available.')).toBeInTheDocument();
  });

  it('shows a generic error banner when the catalog fails to load', async () => {
    mockedFetchCatalog.mockRejectedValue(new Error('Something went wrong. Please try again.'));
    const user = userEvent.setup();
    render(<App />);
    await user.type(screen.getByLabelText('Email'), 'alice@example.com');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Something went wrong. Please try again.',
    );
  });

  it('submits checkout and renders the server snapshot confirmation (INV-4, REQ-46)', async () => {
    mockedFetchCatalog.mockResolvedValue(catalog);
    mockedSubmitCheckout.mockResolvedValue(snapshot);
    // The review screen refetches the snapshot when its fixture deadline is
    // already in the past; give it a fresh snapshot to land on.
    mockedFetchOrder.mockResolvedValue(snapshot);
    render(<App />);

    const user = userEvent.setup();
    await passEmailGate(user);

    const increase = screen.getByRole('button', { name: 'Increase quantity of Oak Dining Chair' });
    await user.click(increase);
    await user.click(increase);
    await user.click(screen.getByRole('button', { name: 'Place order' }));

    await waitFor(() => {
      expect(screen.getByText('Order review')).toBeInTheDocument();
    });
    // Totals shown come verbatim from the snapshot (INV-4), including the
    // server-owned subtotal (finding #9).
    expect(screen.getByTestId('order-total')).toHaveTextContent('£191.98');
    expect(screen.getByText('£159.98')).toBeInTheDocument();
    expect(mockedSubmitCheckout).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'alice@example.com',
        country: 'GB',
        currency: 'GBP',
        lines: [{ productId: '11111111-1111-1111-1111-111111111111', qty: 2 }],
      }),
    );
    // REQ-46 precursor: orderId kept in session storage.
    expect(sessionStorage.getItem('orderId')).toBe(snapshot.id);
  });

  it('resolves a coupon code to a UUID before submitting (finding #1)', async () => {
    mockedFetchCatalog.mockResolvedValue(catalog);
    mockedSubmitCheckout.mockResolvedValue(snapshot);
    mockedFetchOrder.mockResolvedValue(snapshot);
    mockedResolveCouponCode.mockResolvedValue({ id: 'coupon-uuid-1234' });
    render(<App />);

    const user = userEvent.setup();
    await passEmailGate(user);

    await user.click(screen.getByRole('button', { name: 'Increase quantity of Oak Dining Chair' }));
    await user.type(screen.getByLabelText('Coupon (optional)'), 'ALICE10');
    await user.click(screen.getByRole('button', { name: 'Place order' }));

    await waitFor(() => {
      expect(screen.getByText('Order review')).toBeInTheDocument();
    });
    expect(mockedResolveCouponCode).toHaveBeenCalledWith('ALICE10');
    expect(mockedSubmitCheckout).toHaveBeenCalledWith(
      expect.objectContaining({ couponId: 'coupon-uuid-1234' }),
    );
  });

  it('shows the generic coupon error when code resolution fails (finding #1)', async () => {
    mockedFetchCatalog.mockResolvedValue(catalog);
    mockedSubmitCheckout.mockResolvedValue(snapshot);
    mockedResolveCouponCode.mockRejectedValue(
      new Error("This coupon can't be applied to your order."),
    );
    render(<App />);

    const user = userEvent.setup();
    await passEmailGate(user);

    await user.click(screen.getByRole('button', { name: 'Increase quantity of Oak Dining Chair' }));
    await user.type(screen.getByLabelText('Coupon (optional)'), 'BOGUS');
    await user.click(screen.getByRole('button', { name: 'Place order' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "This coupon can't be applied to your order.",
    );
    // Checkout never submitted — resolution failed first.
    expect(mockedSubmitCheckout).not.toHaveBeenCalled();
    expect(screen.queryByText('Order review')).not.toBeInTheDocument();
  });

  it('prefills country and currency from checkout context for the session email (finding #8, REQ-04)', async () => {
    mockedFetchCatalog.mockResolvedValue(catalog);
    mockedSubmitCheckout.mockResolvedValue(snapshot);
    mockedFetchCheckoutContext.mockResolvedValue({ country: 'IE', currency: 'EUR' });
    render(<App />);

    const user = userEvent.setup();
    await passEmailGate(user);

    await waitFor(() => {
      expect(mockedFetchCheckoutContext).toHaveBeenCalledWith('alice@example.com');
    });
    // The selects are prefilled with the customer defaults but stay editable.
    await waitFor(() => {
      expect(screen.getByLabelText('Delivery country')).toHaveValue('IE');
      expect(screen.getByLabelText('Currency')).toHaveValue('EUR');
    });
    expect(mockedSubmitCheckout).not.toHaveBeenCalled();
  });

  it('shows the generic identity error inline when checkout fails (REQ-03)', async () => {
    mockedFetchCatalog.mockResolvedValue(catalog);
    mockedSubmitCheckout.mockRejectedValue(
      new Error('No customer record matches that email.'),
    );
    render(<App />);

    const user = userEvent.setup();
    await passEmailGate(user);

    await user.click(screen.getByRole('button', { name: 'Increase quantity of Oak Dining Chair' }));
    await user.click(screen.getByRole('button', { name: 'Place order' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No customer record matches that email.',
    );
    // Still on the checkout phase — no confirmation rendered.
    expect(screen.queryByText('Order review')).not.toBeInTheDocument();
  });
});
