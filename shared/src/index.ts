/**
 * Cross-story snapshot DTOs and enums for the Order Lifecycle MVP.
 *
 * INV-4: every amount in an order snapshot is server-calculated from trusted
 * records. These types describe the 201 checkout snapshot (S1) and the buyer
 * order view (`GET /orders/:id`) that S2/S3 consume.
 *
 * Money is expressed in major units (e.g. 12.34 == 12 GBP/EUR) with at most
 * two decimal places, always half-up rounded on the server per line.
 */

export const ORDER_EXPIRY_MINUTES = 10 as const;
export const DELIVERY_CHARGE = 0 as const;

export const COUNTRIES = ['GB', 'IE'] as const;
export type Country = (typeof COUNTRIES)[number];

export const CURRENCIES = ['GBP', 'EUR'] as const;
export type Currency = (typeof CURRENCIES)[number];

export const ORDER_STATUSES = ['pending', 'paid', 'processing', 'completed', 'expired'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** `expired` is derived from an expired order in read DTOs; payment rows remain pending/paid/refunded. */
export const PAYMENT_STATUSES = ['pending', 'paid', 'refunded', 'expired'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export type CouponCategory = 'furniture' | 'electronics' | null;

/** VAT rate for a delivery country, as a fraction (0.20 == 20%). */
export const VAT_RATES: Record<Country, number> = {
  GB: 0.2,
  IE: 0.23,
};

export function vatRateFor(country: Country): number | null {
  return country in VAT_RATES ? VAT_RATES[country] : null;
}

/** One order line as recorded in the server-owned snapshot. */
export interface OrderLineDto {
  productId: string;
  name: string;
  category: string | null;
  qty: number;
  /** In-stock units reserved (never negative). */
  qtyInStock: number;
  /** Units beyond stock when backorder selling is allowed (REQ-10). */
  backorderedQty: number;
  currency: Currency;
  /** Snapshot unit price in the order currency, 2 dp. */
  unitPrice: number;
  /** Coupon discount allocated to this line, 2 dp, >= 0. */
  discount: number;
  /** VAT for this line on its taxable amount, 2 dp. */
  vat: number;
  /** unitPrice * qty - discount + vat, 2 dp. */
  lineTotal: number;
}

export interface OrderSnapshotDto {
  id: string;
  customerId: string;
  email: string;
  country: Country;
  currency: Currency;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  couponId: string | null;
  couponCode: string | null;
  lines: OrderLineDto[];
  /** Sum of per-line gross amounts (unitPrice * qty) before discount, VAT and delivery, 2 dp. */
  subtotal: number;
  /** Sum of per-line discounts, 2 dp. */
  discountTotal: number;
  /** Sum of per-line VAT, 2 dp. */
  vatTotal: number;
  /** Sum of per-line totals; the order total (INV-4). */
  total: number;
  /** Always 0 in this MVP (REQ-23). */
  delivery: number;
  /**
   * True once the buyer has requested a full refund on the order's payment
   * (B.15). Sourced from `payments.refund_requested_at IS NOT NULL` so the
   * buyer review screen stays correct after a reload.
   */
  refundRequested: boolean;
  /** ISO-8601 timestamp of order creation. */
  createdAt: string;
  /** ISO-8601; createdAt + 10 minutes (REQ-25, INV-2). */
  expiresAt: string;
}

export interface ProductDto {
  id: string;
  name: string;
  description: string;
  category: string | null;
  /** Non-negative integer units currently in stock. */
  stock: number;
  allowSellingWhenOutOfStock: boolean;
  /**
   * Explicit per-currency unit prices in major units (2 dp); a missing
   * currency means REQ-06 rejection at checkout. Stored DB values are
   * integer minor units; the API boundary converts them.
   */
  prices: Partial<Record<Currency, number>>;
}

/** GET /products response (REQ-01). */
export interface CatalogDto {
  products: ProductDto[];
}

/** Checkout request body — no client-owned amount fields (INV-4). */
export interface CheckoutRequestDto {
  email: string;
  country: Country;
  currency: Currency;
  couponId?: string;
  lines: Array<{
    productId: string;
    qty: number;
  }>;
}

export interface ApiErrorDto {
  error: string;
}

/**
 * Simulated payment outcome for `POST /orders/:id/payments` (S2).
 * There is no real payment integration — the buyer picks an outcome
 * (PRD boundary: Payment Simulator only).
 */
export const PAYMENT_OUTCOMES = ['success', 'failure'] as const;
export type PaymentOutcome = (typeof PAYMENT_OUTCOMES)[number];

/** One delivered confirmation email in the local mailbox (REQ-35). */
export interface MailboxMessageDto {
  id: string;
  /** Recipient email address. */
  to: string;
  /** Message body composed at delivery time from the server snapshot. */
  body: string;
  /** ISO-8601 timestamp of delivery into the mailbox. */
  deliveredAt: string;
}

/** GET /mailbox response (REQ-35): empty mailbox renders as an empty list. */
export interface MailboxDto {
  messages: MailboxMessageDto[];
}

/**
 * S3 admin/refund DTOs. These extend the admin surface without touching the
 * buyer snapshot shape above (plan boundary: never change OrderSnapshotDto).
 */

/** Admin login request — demo credentials from server config (REQ-42). */
export interface AdminLoginRequestDto {
  username: string;
  password: string;
}

/** Admin login success response — an opaque bearer token. */
export interface AdminLoginResponseDto {
  token: string;
}

/** One row of `GET /admin/orders` (REQ-40): order + payment statuses. */
export interface AdminOrderListItemDto {
  id: string;
  email: string;
  country: Country;
  currency: Currency;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  refundRequested: boolean;
  total: number;
  createdAt: string;
}

/** One entry of the append-only status history (REQ-41). */
export interface OrderStatusHistoryEntryDto {
  fromStatus: string;
  toStatus: string;
  /** ISO-8601 timestamp of the transition. */
  changedAt: string;
  /** 'buyer' | 'admin' | 'worker'. */
  actor: string;
}

/**
 * `GET /admin/orders/:id` (REQ-41): the buyer snapshot fields plus the
 * status history and the refund-request flag.
 */
export interface AdminOrderDetailDto extends OrderSnapshotDto {
  history: OrderStatusHistoryEntryDto[];
  /** True when the buyer has requested a full refund (INV-9 flag). */
  refundRequested: boolean;
  /** The successful payment id when one exists (admin refund confirm seam). */
  paymentId: string | null;
}

/** Body of `POST /admin/orders/:id/transitions` (REQ-43). */
export interface TransitionRequestDto {
  to: OrderStatus;
}

/** Admin refund confirm response (REQ-49/50). */
export interface AdminRefundConfirmResponseDto {
  paymentId: string;
  orderId: string;
  paymentStatus: 'refunded';
  orderStatus: OrderStatus;
}
