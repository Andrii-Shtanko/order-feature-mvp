---
title: 'Expose expired payment status from expired orders'
type: bugfix
ticket: ''
created: '2026-12-07'
status: built
baseline_revision: '220bfad58f659f1fd2abdacbf6173c781b422860'
route: oneshot
route_source: auto
risk: medium
review: quick
review_source: auto
lenses_ran: []
review_loop_iteration: 0
context:
  - '_bmad-output/epic-order-lifecycle-mvp/tickets/story-pay-or-expire-order.md'
  - '_bmad-output/epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp.md'
  - 'shared/contract.yaml'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-26, REQ-40, REQ-41; INV-3; OKR-1, OKR-3

**Problem:** When the worker expires an unpaid order, read APIs report order status `expired` but payment status `pending`, because no payment row exists. This conflicts with the assessment's expired-payment status and misleads buyer/admin views.

**Approach:** Derive API `paymentStatus: expired` from the expired order state for read responses. Preserve existing real payment statuses and leave persistence unchanged.

**Always:** INV-3 — reject payment at or after the expiry deadline and preserve the expired order state.

**Never:** Do not create or mutate payment rows for expiry; do not change payment/refund eligibility, payment DB constraints, worker transitions, deadline logic, stock release, or the deferred minor-unit migration. Do not add/remove/rename snapshot fields or change persistence; the API enum gains only the expired value explicitly required by the assessment. Do not infer `expired` from elapsed time before the worker commits the order transition.

</frozen-after-approval>

## Implementation Notes

Oneshot route: focused read-model/API contract correction with no database or worker lifecycle change.

- `resolvePaymentStatus` prioritizes the joined persisted `paid`/`refunded` state; otherwise it derives `expired` only from `orders.status = 'expired'`, and defaults to `pending`.
- Applied at buyer `getOrder`, admin `listForAdmin`, and admin transition detail read-model assembly. Admin `GET` list/detail expose expired; invalid admin transitions keep their existing `409` response shape (confirmed by user during implementation).
- No payment row is created for expiry. The payment table constraint and migration remain unchanged.
- Unit tests cover `expired`, `pending`, and preservation of `paid`/`refunded`; web admin list and status-pill tests cover label/palette.
- Quick review pass 1 found that broadening shared `PaymentStatus` also widened the admin refund-confirm response type. Fixed by narrowing `AdminRefundConfirmResponseDto.paymentStatus` to `'refunded'`, matching the endpoint contract.
- Environment note: DB-backed payment/admin API suites could not initialize because local Postgres is unavailable (`AggregateError` at harness schema creation). RESOLVED in a follow-up commit: Postgres started, suites ran; the admin history test exposed a pre-existing ordering flake (SQL `now()` vs injected clock in history rows), fixed by threading `Clock` into `OrdersService` (ADR-0002 caveat). Full server suite now green: 131 tests.

## Verification

**Commands:**
- `npm run check:ts -w shared && npm run check:ts -w server && npm run check:ts -w web` -- all workspace TypeScript checks pass.
- `npm run lint` -- shared/server/web lint passes.
- `npm run test -w server -- --runInBand src/features/orders/service.test.ts` -- resolver unit suite, 4 tests pass.
- `npm run test -w web -- --runInBand` -- all 9 frontend suites, 76 tests pass.
- `npm run test -w server -- --runInBand src/features/payments/api.spec.ts src/features/admin/api.spec.ts` -- attempted, but DB-backed suites cannot initialize because Postgres is unavailable locally (`AggregateError` at harness schema creation).
