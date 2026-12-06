import { useCallback, useEffect, useState } from 'react';
import { CatalogDto, CheckoutRequestDto, Country, Currency, OrderSnapshotDto } from '@order-mvp/shared';
import { fetchCatalog, fetchOrder, submitCheckout } from './api';
import Catalog from './features/catalog/Catalog';
import CheckoutForm from './features/checkout/CheckoutForm';
import OrderReview from './features/orders/OrderReview';
import Mailbox from './features/mailbox/Mailbox';

/**
 * App shell for the buyer flow: catalog -> checkout -> order review, plus
 * the /mailbox page (S2). Payment, expiry countdown and mailbox are S2
 * scope; admin and refund surfaces belong to S3 and stay absent.
 *
 * Routing is phase-based (no router dependency): 'review' renders the
 * order-review screen, 'mailbox' the mailbox list, anything else the
 * catalog + checkout. The current orderId is restored from sessionStorage
 * on load so a reload lands back on the order review (REQ-46 precursor
 * kept from S1).
 */

const DEFAULT_COUNTRY: Country = 'GB';
const DEFAULT_CURRENCY: Currency = 'GBP';

type Phase = 'catalog' | 'review' | 'mailbox';

export default function App() {
  const [phase, setPhase] = useState<Phase>('catalog');
  const [catalog, setCatalog] = useState<CatalogDto | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [order, setOrder] = useState<OrderSnapshotDto | null>(null);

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

  const nav = (
    <nav className="mb-8 flex items-center justify-between" aria-label="Main">
      <button
        type="button"
        onClick={() => setPhase('catalog')}
        className="text-text-secondary text-sm hover:underline"
      >
        Catalog
      </button>
      <button
        type="button"
        onClick={() => setPhase('mailbox')}
        className="text-text-secondary text-sm hover:underline"
      >
        Mailbox
      </button>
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

  if (phase === 'review' && order) {
    return (
      <main className="mx-auto max-w-page px-4 py-8 sm:px-6">
        {nav}
        <OrderReview order={order} refetch={refetchOrder} />
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-page px-4 py-8 sm:px-6">
      {nav}
      <h1 className="text-text-primary mb-8 text-[24px] font-semibold">Catalog</h1>

      {loadError && (
        <div role="alert" className="rounded-md border border-status-expired bg-status-expired/10 mb-6 px-4 py-3 text-sm text-status-expired">
          {loadError}
        </div>
      )}

      {!catalog && !loadError && (
        <div aria-busy="true" className="space-y-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="bg-surface-raised h-20 animate-pulse rounded-md" />
          ))}
        </div>
      )}

      {catalog && (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_360px]">
          <Catalog products={catalog.products} selected={quantities} onSelect={handleSelect} />
          <aside>
            <CheckoutForm
              products={catalog.products}
              quantities={quantities}
              defaultCountry={DEFAULT_COUNTRY}
              defaultCurrency={DEFAULT_CURRENCY}
              onSubmit={handleCheckout}
            />
          </aside>
        </div>
      )}
    </main>
  );
}
