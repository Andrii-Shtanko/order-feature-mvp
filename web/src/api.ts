import {
  ApiErrorDto,
  CatalogDto,
  CheckoutRequestDto,
  Country,
  Currency,
  MailboxDto,
  OrderSnapshotDto,
  PaymentOutcome,
} from '@order-mvp/shared';

/**
 * Thin API client. All amounts displayed in the UI come from server
 * snapshots — the client never calculates totals (INV-4).
 */

async function parse<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => null)) as (T & ApiErrorDto) | null;
  if (!res.ok) {
    throw new Error(body?.error ?? 'Something went wrong. Please try again.');
  }
  return body as T;
}

export function fetchCatalog(): Promise<CatalogDto> {
  return fetch('/api/products').then((res) => parse<CatalogDto>(res));
}

export function submitCheckout(payload: CheckoutRequestDto): Promise<OrderSnapshotDto> {
  return fetch('/api/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).then((res) => parse<OrderSnapshotDto>(res));
}

export function fetchOrder(orderId: string): Promise<OrderSnapshotDto> {
  return fetch(`/api/orders/${orderId}`).then((res) => parse<OrderSnapshotDto>(res));
}

/** Resolves a coupon code (e.g. ALICE10) to the coupon UUID (finding #1). */
export function resolveCouponCode(code: string): Promise<{ id: string }> {
  return fetch(`/api/coupons/${encodeURIComponent(code)}`).then((res) => parse<{ id: string }>(res));
}

/**
 * REQ-04 prefill: delivery country/currency defaults for a checkout email.
 * Always 200 — unknown emails get neutral system defaults, never an
 * existence signal (REQ-03).
 */
export function fetchCheckoutContext(email: string): Promise<{ country: Country; currency: Currency }> {
  return fetch(`/api/checkout/context?email=${encodeURIComponent(email)}`).then((res) =>
    parse<{ country: Country; currency: Currency }>(res),
  );
}

/**
 * Simulated payment (S2). Success returns the paid snapshot; a simulated
 * failure and a late attempt reject with the server's message (422/409).
 * The confirmation comes from this response — the client never mutates
 * order state locally.
 */
export function payOrder(orderId: string, outcome: PaymentOutcome): Promise<OrderSnapshotDto> {
  return fetch(`/api/orders/${orderId}/payments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ outcome }),
  }).then((res) => parse<OrderSnapshotDto>(res));
}

/** Local mailbox read seam (REQ-35); empty mailbox renders an empty list. */
export function fetchMailbox(): Promise<MailboxDto> {
  return fetch('/api/mailbox').then((res) => parse<MailboxDto>(res));
}
