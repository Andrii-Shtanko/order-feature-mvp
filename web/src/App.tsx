import { useCallback, useEffect, useState } from 'react';
import { CatalogDto, CheckoutRequestDto, Country, Currency, OrderSnapshotDto } from '@order-mvp/shared';
import { fetchCatalog, submitCheckout } from './api';
import Catalog from './features/catalog/Catalog';
import CheckoutForm from './features/checkout/CheckoutForm';
import OrderConfirmation from './features/orders/OrderConfirmation';

/**
 * App shell for the S1 buyer flow: catalog -> checkout -> confirmation.
 *
 * S1 scope only: browse and place an order. Payment, expiry countdown,
 * mailbox, admin and refund surfaces belong to S2/S3 and are intentionally
 * absent here (plan "Never" boundary).
 */

const DEFAULT_COUNTRY: Country = 'GB';
const DEFAULT_CURRENCY: Currency = 'GBP';

type Phase = 'catalog' | 'confirmed';

export default function App() {
  const [phase, setPhase] = useState<Phase>('catalog');
  const [catalog, setCatalog] = useState<CatalogDto | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [order, setOrder] = useState<OrderSnapshotDto | null>(null);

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
    setPhase('confirmed');
    // REQ-46 precursor: S1 keeps the created order in session state only;
    // server-side session scoping arrives with S2.
    try {
      sessionStorage.setItem('orderId', snapshot.id);
    } catch {
      /* storage unavailable — confirmation stays in memory */
    }
  }, []);

  if (phase === 'confirmed' && order) {
    return (
      <main className="mx-auto max-w-page px-6 py-8 sm:px-6">
        <OrderConfirmation order={order} />
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-page px-4 py-8 sm:px-6">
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
