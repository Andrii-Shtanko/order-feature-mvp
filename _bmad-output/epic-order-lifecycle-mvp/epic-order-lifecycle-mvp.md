---
type: epic
status: in-progress
refined: true
title: "Order lifecycle MVP"
okrs: [OKR-1, OKR-2, OKR-3]
invariants: [INV-1, INV-2, INV-3, INV-4, INV-5, INV-6, INV-7, INV-8, INV-9, INV-10, INV-11]
sources:
  - ../initiative-order-feature-mvp/initiative-order-feature-mvp.md
companions:
  - prd-epic-order-lifecycle-mvp/prd-epic-order-lifecycle-mvp.md
  - arch-epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp.md
  - ux-epic-order-lifecycle-mvp/ux-epic-order-lifecycle-mvp.md
after: []
risk: medium
---

# Order lifecycle MVP

## Description
Deliver the local Fena assessment order lifecycle in one buyer/admin workflow, including checkout, payment and expiry, order processing, full-refund requests, and the assessment evidence needed to verify it. This Epic derives from the confirmed [Order Feature MVP initiative](../initiative-order-feature-mvp/initiative-order-feature-mvp.md).

## Outcome
The assessment reviewer can run and verify the buyer and administrator order lifecycle locally, inspect its production-oriented architecture, and run its automated test suite.

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How measured | Owning stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-1 | Buyer/admin/refund flows work locally | Not measured | Buyer creates and pays an order; admin reviews and processes it | Expiry, notification, and full-refund paths work locally | Reviewer repeats success, failure, expiry, refund, and admin paths from README | Final assessment review: run README and browser scenarios | To refine |
| OKR-2 | Architecture is defensible and assessable | Not measured | Diagram, decisions, limitations, readiness notes exist | Concurrency, retries, idempotency, and worker scaling addressed | Diagram shows responsibilities/data flows and distinguishes implemented, simulated, production components | Final assessment review: inspect architecture and readiness documents | To refine |
| OKR-3 | Critical behavior has automated evidence | Not measured | Critical order, payment, expiry, refund, admin, notification tests; report actual coverage | Persistence, duplicates, retries, recovery tests | README supports repeatable checks and report names untested limitations | Final assessment review: run documented tests and coverage report | To refine |

## Invariants

- **INV-1 — Payment idempotency:** WHEN a payment-completion request repeats, the system shall record at most one successful payment per order.
- **INV-2 — Fixed browser-independent expiry:** WHEN an order is created, the system shall expire it ten minutes later without browser activity.
- **INV-3 — Deadline payment rule:** IF payment is recorded at or after expiry, THEN the system shall reject it and preserve the expired state.
- **INV-4 — Server-owned totals:** WHEN the system creates an order, it shall calculate totals from trusted product and customer data, not client totals.
- **INV-5 — Paid-only administration:** IF an order is not paid, THEN the system shall prevent an administrator from moving it into processing.
- **INV-6 — Payment survives notification failure:** IF confirmation email fails after payment, THEN the system shall preserve the paid state.
- **INV-7 — Non-blocking confirmation:** WHEN payment succeeds, the system shall return confirmation without waiting for email delivery.
- **INV-8 — Customer coupon ownership:** IF a coupon is absent from the matched customer's coupons or is expired, THEN the system shall reject that coupon.
- **INV-9 — Full refund eligibility:** IF an order is not paid or the payment status is `Refunded`, THEN the system shall reject another full-refund request.
- **INV-10 — Simulated full refund:** WHEN an administrator confirms a refund request, the system shall record one full refund without an external payment provider.
- **INV-11 — Refund status:** WHEN an administrator confirms a full refund, the system shall preserve the order status and set the payment status to `Refunded`.

## Boundaries

- Non-goal: customer or product management.
- Non-goal: real payment or email-provider integrations, partial refunds, deployment, and cloud provisioning.

## References

- initiative — [Order Feature MVP](../initiative-order-feature-mvp/initiative-order-feature-mvp.md)
- source — [Fena Full-Stack Engineering Assessment](../../Fena%20%E2%80%94%20Full-Stack%20Engineering%20Assessment.pdf)
