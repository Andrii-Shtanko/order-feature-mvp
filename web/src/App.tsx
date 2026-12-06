import { useCallback, useEffect, useState } from 'react';
import {
  AdminOrderDetailDto,
  AdminOrderListItemDto,
  CatalogDto,
  CheckoutRequestDto,
  Country,
  Currency,
  OrderSnapshotDto,
  OrderStatus,
} from '@order-mvp/shared';
import {
  AuthError,
  confirmAdminRefund,
  fetchAdminOrder,
  fetchAdminOrders,
  fetchCatalog,
  fetchOrder,
  submitAdminTransition,
  submitCheckout,
} from './api';
import Catalog from './features/catalog/Catalog';
import CheckoutForm from './features/checkout/CheckoutForm';
import OrderReview from './features/orders/OrderReview';
import Mailbox from './features/mailbox/Mailbox';
import AdminLogin from './features/admin/AdminLogin';
import AdminOrders from './features/admin/AdminOrders';
import AdminOrderDetail from './features/admin/AdminOrderDetail';
import { useAdminSession } from './features/admin/useAdminSession';
import ErrorBanner from './components/ErrorBanner';
import EmailGate from './components/EmailGate';

/**
 * App shell for the buyer flow: catalog -> checkout -> order review, plus
 * the /mailbox page (S2) and the admin console (S3: login -> list ->
 * detail -> transitions/refund confirm).
 *
 * Routing is phase-based (no router dependency): 'review' renders the
 * order-review screen, 'mailbox' the mailbox list, the admin phases the
 * admin console, anything else the catalog + checkout. The current orderId
 * is restored from sessionStorage on load so a reload lands back on the
 * order review (REQ-46). The admin bearer token is kept in memory only —
 * a reload returns to the admin login (INV-5).
 */

const DEFAULT_COUNTRY: Country = 'GB';
const DEFAULT_CURRENCY: Currency = 'GBP';

type Phase = 'catalog' | 'review' | 'mailbox' | 'admin-login' | 'admin-orders' | 'admin-order';

export default function App() {
  const [phase, setPhase] = useState<Phase>('catalog');
  const [catalog, setCatalog] = useState<CatalogDto | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  // Lifted from CheckoutForm so the catalog can highlight the price in the
  // currency the buyer is actually ordering in (REQ-01 twin-price fix).
  const [currency, setCurrency] = useState<Currency>(DEFAULT_CURRENCY);
  const [order, setOrder] = useState<OrderSnapshotDto | null>(null);
  // C.20: the admin bearer token + the AuthError fallback pattern live in
  // the useAdminSession hook; phases stay here in App.
  const { adminToken, setAdminToken, handleAdminError } = useAdminSession();
  const [adminOrders, setAdminOrders] = useState<AdminOrderListItemDto[] | null>(null);
  const [adminDetail, setAdminDetail] = useState<AdminOrderDetailDto | null>(null);
  const [adminError, setAdminError] = useState<string | null>(null);
  // Email gate: the session buyer email. Null = gate not passed yet — the
  // catalog (and admin/mailbox nav) stay unreachable until an email is
  // submitted. Restored from sessionStorage so a reload keeps the session.
  const [buyerEmail, setBuyerEmail] = useState<string | null>(null);

  const handleGateSubmit = useCallback((email: string) => {
    setBuyerEmail(email);
    try {
      sessionStorage.setItem('buyerEmail', email);
    } catch {
      /* storage unavailable — gate state stays in memory */
    }
  }, []);

  useEffect(() => {
    // Restore the session buyer email on load: a reload lands back in the
    // catalog, same contract as the orderId restore below.
    let storedEmail: string | null = null;
    try {
      storedEmail = sessionStorage.getItem('buyerEmail');
    } catch {
      /* storage unavailable — the gate asks again */
    }
    if (storedEmail) {
      setBuyerEmail(storedEmail);
    }
  }, []);

  useEffect(() => {
    // Restore the session order on load: a reload of the review screen
    // refetches the snapshot from the server instead of losing it.
    let storedId: string | null = null;
    try {
      storedId = sessionStorage.getItem('orderId');
    } catch {
      /* storage unavailable — stay on the catalog */
    }
    if (storedId) {
      fetchOrder(storedId)
        .then((snapshot) => {
          setOrder(snapshot);
          setPhase('review');
        })
        .catch(() => {
          try {
            sessionStorage.removeItem('orderId');
          } catch {
            /* ignore */
          }
        });
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchCatalog()
      .then((data) => {
        if (!cancelled) setCatalog(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Failed to load catalog.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSelect = useCallback((productId: string, qty: number) => {
    setQuantities((prev) => ({ ...prev, [productId]: qty }));
  }, []);

  const handleCheckout = useCallback(async (payload: CheckoutRequestDto) => {
    const snapshot = await submitCheckout(payload);
    setOrder(snapshot);
    setPhase('review');
    try {
      sessionStorage.setItem('orderId', snapshot.id);
    } catch {
      /* storage unavailable — review stays in memory */
    }
  }, []);

  const refetchOrder = useCallback(async () => {
    if (!order) throw new Error('No order in session.');
    const fresh = await fetchOrder(order.id);
    setOrder(fresh);
    return fresh;
  }, [order]);

  // --- Admin flow handlers (S3) ---------------------------------------------

  const handleAdminLogin = useCallback(
    (token: string) => {
      setAdminToken(token);
      setAdminError(null);
      setAdminOrders(null);
      setPhase('admin-orders');
    },
    [setAdminToken],
  );

  const loadAdminOrders = useCallback(async (token: string) => {
    setAdminError(null);
    try {
      const data = await fetchAdminOrders(token);
      setAdminOrders(data.orders);
    } catch (err) {
      // AuthError (401) resets the token inside the hook — the effect below
      // and the Admin nav both read adminToken, so the login phase follows.
      handleAdminError(err, (e) =>
        setAdminError(e instanceof Error ? e.message : 'Something went wrong. Please try again.'),
      );
      if (err instanceof AuthError) {
        setPhase('admin-login');
      }
    }
  }, [handleAdminError]);

  const openAdminOrder = useCallback(
    async (orderId: string) => {
      if (!adminToken) {
        setPhase('admin-login');
        return;
      }
      setAdminError(null);
      try {
        const detail = await fetchAdminOrder(adminToken, orderId);
        setAdminDetail(detail);
        setPhase('admin-order');
      } catch (err) {
        handleAdminError(err, (e) =>
          setAdminError(e instanceof Error ? e.message : 'Something went wrong. Please try again.'),
        );
        if (err instanceof AuthError) {
          setPhase('admin-login');
        }
      }
    },
    [adminToken, handleAdminError],
  );

  const handleAdminTransition = useCallback(
    async (to: OrderStatus) => {
      if (!adminToken || !adminDetail) return;
      setAdminError(null);
      try {
        const fresh = await submitAdminTransition(adminToken, adminDetail.id, to);
        setAdminDetail(fresh);
      } catch (err) {
        handleAdminError(err, (e) =>
          setAdminError(e instanceof Error ? e.message : 'Something went wrong. Please try again.'),
        );
        if (err instanceof AuthError) {
          setPhase('admin-login');
        }
      }
    },
    [adminToken, adminDetail, handleAdminError],
  );

  const handleAdminConfirmRefund = useCallback(async () => {
    if (!adminToken || !adminDetail?.paymentId) return;
    setAdminError(null);
    try {
      await confirmAdminRefund(adminToken, adminDetail.paymentId);
      const fresh = await fetchAdminOrder(adminToken, adminDetail.id);
      setAdminDetail(fresh);
    } catch (err) {
      handleAdminError(err, (e) =>
        setAdminError(e instanceof Error ? e.message : 'Something went wrong. Please try again.'),
      );
      if (err instanceof AuthError) {
        setPhase('admin-login');
      }
    }
  }, [adminToken, adminDetail, handleAdminError]);

  // Load the admin list when entering the list phase (and after login).
  useEffect(() => {
    if (phase === 'admin-orders' && adminToken && !adminOrders) {
      void loadAdminOrders(adminToken);
    }
  }, [phase, adminToken, adminOrders, loadAdminOrders]);

  // Back from an order's detail to the list. Reset the cached list so the
  // effect refetches and reflects status changes made in the detail (REQ-41
  // freshness).
  const handleAdminBackToOrders = useCallback(() => {
    setAdminDetail(null);
    setAdminOrders(null);
    setPhase('admin-orders');
  }, []);

  const nav = (
    <nav className="mb-8 flex items-center justify-between" aria-label="Main">
      <div className="flex items-center gap-6">
        <button
          type="button"
          onClick={() => setPhase('catalog')}
          className="text-text-secondary text-sm hover:underline"
        >
          Catalog
        </button>
        {buyerEmail !== null && (
          <button
            type="button"
            onClick={() => setPhase('mailbox')}
            className="text-text-secondary text-sm hover:underline"
          >
            Mailbox
          </button>
        )}
      </div>
      {buyerEmail !== null && (
        <button
          type="button"
          onClick={() => setPhase(adminToken ? 'admin-orders' : 'admin-login')}
          className="text-text-secondary text-sm hover:underline"
        >
          Admin
        </button>
      )}
    </nav>
  );

  if (phase === 'mailbox') {
    return (
      <main className="mx-auto max-w-page px-4 py-8 sm:px-6">
        {nav}
        <Mailbox />
      </main>
    );
  }

  if (phase === 'admin-login') {
    return (
      <main className="mx-auto max-w-page px-4 py-8 sm:px-6">
        {nav}
        <AdminLogin onLogin={handleAdminLogin} />
      </main>
    );
  }

  if (phase === 'admin-orders') {
    return (
      <main className="mx-auto max-w-page px-4 py-8 sm:px-6">
        {nav}
        {adminError && <ErrorBanner message={adminError} />}
        {!adminOrders && !adminError && (
          <div aria-busy="true" className="space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="bg-surface-raised h-12 animate-pulse rounded-md" />
            ))}
          </div>
        )}
        {adminOrders && <AdminOrders orders={adminOrders} onOpen={openAdminOrder} />}
      </main>
    );
  }

  if (phase === 'admin-order' && adminDetail) {
    return (
      <main className="mx-auto max-w-page px-4 py-8 sm:px-6">
        {nav}
        {adminError && <ErrorBanner message={adminError} />}
        <AdminOrderDetail
          order={adminDetail}
          onTransition={handleAdminTransition}
          onConfirmRefund={handleAdminConfirmRefund}
          onBack={handleAdminBackToOrders}
        />
      </main>
    );
  }

  if (phase === 'review' && order) {
    return (
      <main className="mx-auto max-w-page px-4 py-8 sm:px-6">
        {nav}
        <OrderReview order={order} refetch={refetchOrder} />
      </main>
    );
  }

  // Email gate: no session email yet — the catalog is unreachable. Placed
  // after the review/admin returns so a restored order review still renders.
  if (buyerEmail === null) {
    return (
      <main className="mx-auto max-w-page px-4 py-8 sm:px-6">
        <EmailGate onSubmit={handleGateSubmit} />
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-page px-4 py-8 sm:px-6">
      {nav}
      <h1 className="text-text-primary mb-8 text-[24px] font-semibold">Catalog</h1>

      {loadError && <ErrorBanner message={loadError} />}

      {!catalog && !loadError && (
        <div aria-busy="true" className="space-y-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="bg-surface-raised h-20 animate-pulse rounded-md" />
          ))}
        </div>
      )}

      {catalog && (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_360px]">
          <Catalog
            products={catalog.products}
            selected={quantities}
            currency={currency}
            onSelect={handleSelect}
          />
          <aside>
            <CheckoutForm
              products={catalog.products}
              quantities={quantities}
              defaultCountry={DEFAULT_COUNTRY}
              defaultCurrency={currency}
              onCurrencyChange={setCurrency}
              sessionEmail={buyerEmail ?? undefined}
              onSubmit={handleCheckout}
            />
          </aside>
        </div>
      )}
    </main>
  );
}
