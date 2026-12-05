---
id: 2
type: story
title: "Pay or expire an order"
parent: "epic-order-lifecycle-mvp"
covers: ["REQ-24", "REQ-25", "REQ-26", "REQ-27", "REQ-28", "REQ-29", "REQ-30", "REQ-31", "REQ-32", "REQ-33", "REQ-34", "REQ-35", "REQ-36", "REQ-37", "REQ-38", "REQ-39"]
okrs: ["OKR-1", "OKR-2", "OKR-3"]
invariants: ["INV-1", "INV-2", "INV-3", "INV-6", "INV-7"]
context:
  - "_bmad-output/epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp.md"
  - "_bmad-output/epic-order-lifecycle-mvp/ux-epic-order-lifecycle-mvp/EXPERIENCE.md"
  - "_bmad-output/epic-order-lifecycle-mvp/ux-epic-order-lifecycle-mvp/DESIGN.md"
after: [1]
refined: true
hitl: false
risk: high
---

# Pay or expire an order

## Description

A buyer pays a pending order through the payment simulator and receives an immediate confirmation while the confirmation email retries asynchronously into a local mailbox; an unpaid order expires on the server's injected clock, independent of any browser, releasing reserved stock exactly once.

## Requirements

<!-- Flat atomic EARS clauses citing verbatim parent REQ-NN IDs. -->

- **REQ-24 — Order snapshot:** WHEN the Order System creates an order, it shall snapshot product, quantity, country, currency, coupon, tax, and total values.
- **REQ-25 — Expiry deadline:** WHEN the Order System creates an unpaid order, it shall set expiry to ten minutes after server-recorded creation.
- **REQ-26 — Expired state despite worker delay:** WHEN the expiry deadline passes, the Order System shall preserve order status `Expired` despite worker delay.
- **REQ-27 — Release reserved stock:** WHEN an unpaid order expires, the Order System shall release reserved units exactly once.
- **REQ-28 — Record timely payment:** WHEN simulated payment succeeds before expiry, the Order System shall set payment status to `Paid`.
- **REQ-29 — Reject late payment:** IF payment is recorded at or after expiry, THEN the Order System shall reject the payment and preserve expiry.
- **REQ-30 — Handle failed payment:** IF simulated payment fails before expiry, THEN the Order System shall keep payment status `Pending` and show an error.
- **REQ-31 — Retry failed payment:** WHILE payment status is `Pending` and order is unexpired, the Order System shall allow another simulated payment attempt.
- **REQ-32 — Idempotent payment:** IF payment completion is repeated, THEN the Order System shall return the existing success without recording another successful payment.
- **REQ-33 — Commit reserved stock:** WHEN payment succeeds, the Order System shall convert reserved units into a stock decrement.
- **REQ-34 — Immediate order confirmation:** WHEN payment succeeds, the Order System shall return the order confirmation without waiting for email processing.
- **REQ-35 — Queue confirmation email:** WHEN payment succeeds, the Notification System shall queue an order-details email for the customer's local mailbox.
- **REQ-36 — Retry email delivery:** IF local email delivery fails temporarily, THEN the Notification System shall retry delivery until the message appears in the mailbox.
- **REQ-37 — Preserve payment on email failure:** IF email delivery fails, THEN the Order System shall preserve successful payment and order status.
- **REQ-38 — Persist notification intent:** WHEN payment succeeds, the Order System shall durably store notification intent with payment success.
- **REQ-39 — Browser-independent expiry:** WHEN no browser is open, the Order System shall expire unpaid orders at their deadline.

## Invariants & Boundaries

- Binding invariants: `INV-1` (payment idempotency), `INV-2` (fixed browser-independent expiry), `INV-3` (deadline payment rule), `INV-6` (payment survives notification failure), `INV-7` (non-blocking confirmation).
- Must not change: checkout calculation and stock-acceptance rules from S1 (REQ-01–23); the Order Snapshot DTO shape.
- Guarded mechanics per arch: payment success + notification intent in one transaction (OQ-2, partial unique index); mailbox dedup by `intent_id` unique + `ON CONFLICT DO NOTHING` (OQ-3); injected `Clock`, never `Date.now()` (OQ-1, AD-2); expiry worker releases only `released_at IS NULL` reservations (REQ-27).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-24 | Order created at checkout | Snapshot holds product, qty, country, currency, coupon, tax, total | Automated test |
| REQ-25/26/39 | Injected clock passes the deadline, browser closed | Status `Expired` despite worker delay | Automated test |
| REQ-27 | Unpaid order expires | Reserved units released exactly once (repeat tick no-op) | Automated test |
| REQ-28/33 | Successful payment before expiry | Payment `Paid`; reservations converted to stock decrement | Automated test |
| REQ-29 | Payment at/after expiry | Payment rejected; expiry preserved | Negative test |
| REQ-30/31 | Failed payment before expiry | Status stays `Pending`; retry allowed until expiry | Negative + retry test |
| REQ-32 | Repeated payment completion | Same success returned; one successful payment recorded | Automated test |
| REQ-34/35/38 | Payment success | Confirmation returned immediately; intent persisted in same transaction | Automated test |
| REQ-36/37 | Simulated temporary delivery failure | Email retried into mailbox; payment/order state untouched | Automated test |

Verify: A reviewer creates an order, pays successfully and sees the confirmation immediately with the email later in the local mailbox even after a simulated delivery failure; a second untouched order expires after ten minutes on the injected clock with stock restored.

## References

- parent — _bmad-output/epic-order-lifecycle-mvp/epic-order-lifecycle-mvp.md, section Invariants
- prd — _bmad-output/epic-order-lifecycle-mvp/prd-epic-order-lifecycle-mvp/prd-epic-order-lifecycle-mvp.md, section Requirements
- architecture — _bmad-output/epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp.md (AD-1, AD-2, data schema, worker flows)

## Notes

- PRD assumption: S2 verifies the S1 stock-reservation racing REQ-27 expiry; requirements stay owned once as listed in the story map.
