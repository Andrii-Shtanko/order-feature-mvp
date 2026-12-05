---
id: 3
type: story
title: "Manage orders and full refunds"
parent: "epic-order-lifecycle-mvp"
covers: ["REQ-40", "REQ-41", "REQ-42", "REQ-43", "REQ-44", "REQ-45", "REQ-46", "REQ-47", "REQ-48", "REQ-49", "REQ-50", "REQ-51", "REQ-52", "REQ-53", "REQ-54", "REQ-55", "REQ-56"]
okrs: ["OKR-1", "OKR-2", "OKR-3"]
invariants: ["INV-5", "INV-9", "INV-10", "INV-11"]
context:
  - "_bmad-output/epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp.md"
  - "_bmad-output/epic-order-lifecycle-mvp/ux-epic-order-lifecycle-mvp/EXPERIENCE.md"
  - "_bmad-output/epic-order-lifecycle-mvp/ux-epic-order-lifecycle-mvp/DESIGN.md"
after: [2]
refined: true
hitl: false
risk: medium
---

# Manage orders and full refunds

## Description

An administrator logs in with demo credentials, reviews orders with status history, and moves paid orders through `Paid → Processing → Completed`; a buyer requests a full refund from the confirmation session and the admin confirms it once, setting the payment to `Refunded` while the order status is preserved. This story also finalizes the README walkthrough, architecture deliverable, and test-coverage reporting the assessment requires.

## Requirements

<!-- Flat atomic EARS clauses citing verbatim parent REQ-NN IDs. -->

- **REQ-40 — List orders:** WHEN an authenticated administrator opens order management, the Order System shall show orders with order and payment statuses.
- **REQ-41 — Show order details:** WHEN an administrator opens an order, the Order System shall show customer, lines, amounts, country, currency, coupon, and status history.
- **REQ-42 — Require demo admin login:** IF a person lacks valid demo-admin credentials, THEN the Order System shall deny administrator access.
- **REQ-43 — Process paid order:** WHEN an authenticated administrator processes a paid order, the Order System shall permit `Paid → Processing → Completed` order transitions.
- **REQ-44 — Reject unpaid processing:** IF an order is not paid, THEN the Order System shall reject an administrator processing transition.
- **REQ-45 — Reject invalid processing transition:** IF an administrator requests a repeated or invalid transition, THEN the Order System shall reject it.
- **REQ-46 — Session-scoped confirmation:** WHEN checkout creates an order, the Order System shall show confirmation only in the submitting browser session.
- **REQ-47 — Eligible full-refund request:** WHEN payment status is `Paid`, the Order System shall allow one full-refund request from the confirmation session.
- **REQ-48 — Full refund in any order state:** WHEN a paid order has status `Paid`, `Processing`, or `Completed`, the Order System shall accept its refund request.
- **REQ-49 — Confirm refund:** WHEN an authenticated administrator confirms an eligible refund, the Payment Simulator shall return success.
- **REQ-50 — Mark refunded payment:** WHEN the refund simulator succeeds, the Order System shall set payment status to `Refunded`.
- **REQ-51 — Preserve refunded order status:** WHEN a full refund succeeds, the Order System shall preserve the current order status.
- **REQ-52 — Reject repeat refund:** IF payment status is `Refunded`, THEN the Order System shall reject another full-refund request.
- **REQ-53 — Keep counters on refund:** WHEN a full refund succeeds, the Order System shall preserve customer completed and abandoned order counters.
- **REQ-54 (OKR-1) — Local journeys:** WHEN a reviewer follows the README, the reviewer shall complete buyer, admin, expiry, notification, and refund journeys locally.
- **REQ-55 (OKR-2) — Architecture evidence:** WHEN a reviewer inspects the architecture deliverable, it shall show production components, infrastructure, responsibilities, and data flows.
- **REQ-56 (OKR-3) — Test evidence:** WHEN a reviewer runs documented test commands, the test suite shall report results and actual coverage without a minimum threshold.

## Invariants & Boundaries

- Binding invariants: `INV-5` (paid-only administration), `INV-9` (full refund eligibility), `INV-10` (simulated full refund, no external provider), `INV-11` (refund preserves order status, payment becomes `Refunded`).
- Must not change: expiry, payment, notification behavior from S1–S2; the Order Snapshot DTO shape.
- Guarded mechanics per arch: refund is a rowcount-guarded transition (`UPDATE payments SET status='refunded' WHERE order_id=$1 AND status='paid'`; 1 row → refunded, 0 rows → INV-9 rejection); admin transitions validated against current status in-transaction (REQ-43–45, INV-5).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-42 | No/invalid demo-admin credentials | Administrator access denied | Negative test |
| REQ-40/41 | Admin opens list and detail | Orders with statuses; customer, lines, amounts, coupon, status history | Automated test / UI |
| REQ-43/44/45 | Paid, unpaid, repeated transitions | `Paid → Processing → Completed` allowed; unpaid/invalid rejected | Automated tests |
| REQ-46 | Confirmation after checkout | Confirmation visible only in the submitting session | Automated test |
| REQ-47/48 | Refund request from confirmation session, order Paid/Processing/Completed | One request accepted | Automated test |
| REQ-49/50/51 | Admin confirms eligible refund | Simulator success; payment `Refunded`; order status preserved | Automated test |
| REQ-52 | Repeat refund after `Refunded` | Rejected | Negative test |
| REQ-53 | After full refund | `completedOrdersCount` and `abandonedOrdersCount` unchanged | Automated test |
| REQ-54/55/56 | README walkthrough, architecture deliverable, test commands | Buyer/admin/expiry/notification/refund journeys pass; components and data flows shown; coverage reported | README walkthrough / CLI |

Verify: A reviewer follows the README: logs in as admin, processes a paid order through its transitions, requests a refund from the confirmation session, confirms it as admin, and sees payment `Refunded` with order status preserved, counters unchanged, and coverage reported.

## References

- parent — _bmad-output/epic-order-lifecycle-mvp/epic-order-lifecycle-mvp.md, section Invariants
- prd — _bmad-output/epic-order-lifecycle-mvp/prd-epic-order-lifecycle-mvp/prd-epic-order-lifecycle-mvp.md, section Requirements
- architecture — _bmad-output/epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp.md (refund flow, admin flow, Stack)

## Notes

<!-- empty -->
