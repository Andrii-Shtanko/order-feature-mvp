import { FormEvent, MutableRefObject, useEffect, useState } from 'react';
import {
  CheckoutRequestDto,
  Country,
  COUNTRIES,
  Currency,
  CURRENCIES,
  ProductDto,
} from '@order-mvp/shared';
import { fetchCheckoutContext, resolveCouponCode } from '../../api';
import { formatMoney } from '../../format';

/**
 * Checkout form (REQ-04): email, editable country and currency prefilled
 * from customer defaults (loaded from GET /checkout/context as the email is
 * typed — always 200, unknown emails get neutral defaults, REQ-03), optional
 * coupon entered as a human-readable code and resolved to a UUID via
 * GET /coupons/:code before submit (finding #1).
 * No amount fields exist in this payload — the server owns all totals
 * (INV-4). Errors render inline and generically (REQ-03/14).
 */

const PREFILL_DEBOUNCE_MS = 400;

export interface CheckoutFormProps {
  products: ProductDto[];
  quantities: Record<string, number>;
  /** Delivery country, owned by App so it survives CheckoutForm unmounts. */
  country: Country;
  /** Order currency, owned by App (catalog highlight reads the same value). */
  currency: Currency;
  /** B.16 dirty flag, owned by App (lives as long as the state it guards). */
  selectsDirtyRef: MutableRefObject<boolean>;
  onCountryChange: (country: Country) => void;
  onCurrencyChange: (currency: Currency) => void;
  /** Session buyer email from the gate — prefilled, read-only when present. */
  sessionEmail?: string;
  /** Escape hatch from the read-only session email (review I-5). */
  onChangeSessionEmail?: () => void;
  onSubmit: (payload: CheckoutRequestDto) => Promise<void>;
}

export default function CheckoutForm({
  products,
  quantities,
  country,
  currency,
  selectsDirtyRef,
  onCountryChange,
  onCurrencyChange,
  sessionEmail,
  onChangeSessionEmail,
  onSubmit,
}: CheckoutFormProps) {
  const [email, setEmail] = useState(sessionEmail ?? '');
  const [couponCode, setCouponCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = products.filter((p) => (quantities[p.id] ?? 0) > 0);

  // REQ-04 prefill: as the email settles (debounced), load the customer's
  // delivery defaults and prefill the selects. The selects stay fully
  // editable — a prefill is a default, never a lock, and a manual choice
  // (selectsDirtyRef, owned by App) is never overwritten. The prefill
  // reports the currency through onCurrencyChange so App's catalog
  // highlight follows it (review I-2).
  useEffect(() => {
    const trimmed = email.trim();
    if (trimmed === '') return undefined;
    let cancelled = false;
    const timer = setTimeout(() => {
      fetchCheckoutContext(trimmed)
        .then((context) => {
          if (!cancelled && !selectsDirtyRef.current) {
            onCountryChange(context.country);
            onCurrencyChange(context.currency);
          }
        })
        .catch(() => {
          /* prefill is best-effort; the editable defaults stand (REQ-04) */
        });
    }, PREFILL_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [email, onCountryChange, onCurrencyChange, selectsDirtyRef]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      // The API contract takes a coupon UUID; the buyer types a code.
      // Resolve the code first — a failed resolution shows the same generic
      // coupon error the server uses (REQ-12/14 discipline).
      let couponId: string | undefined;
      const code = couponCode.trim();
      if (code !== '') {
        couponId = await resolveCouponCode(code).then((r) => r.id);
      }
      await onSubmit({
        email: email.trim(),
        country,
        currency,
        couponId,
        lines: selected.map((p) => ({ productId: p.id, qty: quantities[p.id] ?? 0 })),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6" aria-label="Checkout">
      {error && (
        <div role="alert" className="rounded-md border border-status-expired bg-status-expired/10 px-4 py-3 text-sm text-status-expired">
          {error}
        </div>
      )}

      <div>
        <label htmlFor="email" className="text-text-secondary mb-1 block text-sm">
          Email
        </label>
        <input
          id="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          readOnly={sessionEmail !== undefined}
          className="border-border-default focus:border-accent w-full rounded-sm px-3 py-2 text-sm focus:outline-none"
          placeholder="you@example.com"
          required
        />
        {sessionEmail !== undefined && onChangeSessionEmail && (
          <button
            type="button"
            onClick={onChangeSessionEmail}
            className="text-text-secondary mt-1 text-xs underline"
          >
            Not you? Change email
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label htmlFor="country" className="text-text-secondary mb-1 block text-sm">
            Delivery country
          </label>
          {/* Editable order values, prefilled from the customer record
              (REQ-04) — GB/IE only (REQ-05). */}
          <select
            id="country"
            value={country}
            onChange={(e) => {
              selectsDirtyRef.current = true;
              onCountryChange(e.target.value as Country);
            }}
            className="border-border-default w-full rounded-sm border px-3 py-2 text-sm"
          >
            {COUNTRIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="currency" className="text-text-secondary mb-1 block text-sm">
            Currency
          </label>
          <select
            id="currency"
            value={currency}
            onChange={(e) => {
              selectsDirtyRef.current = true;
              onCurrencyChange(e.target.value as Currency);
            }}
            className="border-border-default w-full rounded-sm border px-3 py-2 text-sm"
          >
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <span className="text-text-secondary mb-1 block text-sm">Your items</span>
        {selected.length === 0 ? (
          <p className="text-text-secondary text-sm">No items selected yet.</p>
        ) : (
          <ul className="divide-border-default divide-y">
            {selected.map((p) => {
              const unit = p.prices[currency];
              return (
                <li key={p.id} className="flex justify-between gap-3 py-1 text-sm">
                  <span className="min-w-0">
                    {p.name} × {quantities[p.id]}
                    <span className="text-text-secondary block text-xs">
                      {unit === undefined
                        ? `Not available in ${currency}`
                        : `${formatMoney(unit, currency)} each`}
                    </span>
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {unit === undefined
                      ? '—'
                      : formatMoney(unit * (quantities[p.id] ?? 0), currency)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div>
        <label htmlFor="coupon" className="text-text-secondary mb-1 block text-sm">
          Coupon (optional)
        </label>
        <input
          id="coupon"
          type="text"
          value={couponCode}
          onChange={(e) => setCouponCode(e.target.value)}
          className="border-border-default focus:border-accent w-full rounded-sm px-3 py-2 text-sm focus:outline-none"
          placeholder="Coupon code"
        />
        <p className="text-text-secondary mt-1 text-xs">One coupon per order.</p>
      </div>

      <button
        type="submit"
        disabled={submitting || selected.length === 0 || email.trim() === ''}
        className="bg-accent hover:bg-accent-hover rounded-md px-4 py-2 text-sm font-medium text-white disabled:bg-[#94A3B8]"
      >
        {submitting ? 'Placing order…' : 'Place order'}
      </button>
    </form>
  );
}
