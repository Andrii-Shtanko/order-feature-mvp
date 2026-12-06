import {
  AdminLoginResponseDto,
  AdminOrderDetailDto,
  AdminOrderListItemDto,
  AdminRefundConfirmResponseDto,
  ApiErrorDto,
  CatalogDto,
  CheckoutRequestDto,
  Country,
  Currency,
  MailboxDto,
  OrderSnapshotDto,
  OrderStatus,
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

/**
 * Local mailbox read seam (REQ-35); empty mailbox renders an empty list.
 * An optional recipient email scopes the list to that buyer's mail — the
 * demo inbox serves several buyers behind one UI.
 */
export function fetchMailbox(email?: string): Promise<MailboxDto> {
  const qs = email ? `?email=${encodeURIComponent(email)}` : '';
  return fetch(`/api/mailbox${qs}`).then((res) => parse<MailboxDto>(res));
}

// --- Admin + refund API (S3) -------------------------------------------------

/**
 * AuthError distinguishes "access denied" (401) from other failures so the
 * admin UI can return to the login phase without inventing a redirect
 * router (INV-5: every /admin/* call may be rejected with 401).
 */
export class AuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthError';
  }
}

async function parseWithAuth<T>(res: Response): Promise<T> {
  if (res.status === 401) {
    throw new AuthError('Unauthorized.');
  }
  const body = (await res.json().catch(() => null)) as (T & ApiErrorDto) | null;
  if (!res.ok) {
    throw new Error(body?.error ?? 'Something went wrong. Please try again.');
  }
  return body as T;
}

function authHeaders(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
}

/** Demo admin login (REQ-42): exchanges credentials for a bearer token. */
export function adminLogin(username: string, password: string): Promise<AdminLoginResponseDto> {
  return fetch('/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  }).then((res) => parse<AdminLoginResponseDto>(res));
}

/** GET /admin/orders (REQ-40). */
export function fetchAdminOrders(token: string): Promise<{ orders: AdminOrderListItemDto[] }> {
  return fetch('/api/admin/orders', { headers: authHeaders(token) }).then((res) =>
    parseWithAuth<{ orders: AdminOrderListItemDto[] }>(res),
  );
}

/** GET /admin/orders/:id (REQ-41) — snapshot fields + history + refund flag. */
export function fetchAdminOrder(token: string, orderId: string): Promise<AdminOrderDetailDto> {
  return fetch(`/api/admin/orders/${orderId}`, { headers: authHeaders(token) }).then((res) =>
    parseWithAuth<AdminOrderDetailDto>(res),
  );
}

/** POST /admin/orders/:id/transitions (REQ-43/44/45). */
export function submitAdminTransition(
  token: string,
  orderId: string,
  to: OrderStatus,
): Promise<AdminOrderDetailDto> {
  return fetch(`/api/admin/orders/${orderId}/transitions`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({ to }),
  }).then((res) => parseWithAuth<AdminOrderDetailDto>(res));
}

/** POST /admin/refunds/:paymentId/confirm (REQ-49–52). */
export function confirmAdminRefund(
  token: string,
  paymentId: string,
): Promise<AdminRefundConfirmResponseDto> {
  return fetch(`/api/admin/refunds/${paymentId}/confirm`, {
    method: 'POST',
    headers: authHeaders(token),
  }).then((res) => parseWithAuth<AdminRefundConfirmResponseDto>(res));
}

/**
 * Buyer full-refund request (REQ-47/48) — sent from the confirmation
 * session only; the server enforces eligibility and the one-request rule.
 */
export function requestRefund(orderId: string): Promise<{ refundRequested: boolean }> {
  return fetch(`/api/orders/${orderId}/refund-request`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  }).then((res) => parse<{ refundRequested: boolean }>(res));
}
