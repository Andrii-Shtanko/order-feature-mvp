---
title: 'Pay or expire an order (S2 payment + expiry + notification email)'
type: feature
ticket: '2'
created: '2026-12-06'
status: built
baseline_revision: 'd512553d4a11841bddd9b35e707d6642e9f3bdea'
route: full
route_source: auto
risk: high
review: quick
review_source: auto
lenses_ran: ['quick']
review_loop_iteration: 2
context:
  - '_bmad-output/epic-order-lifecycle-mvp/tickets/story-pay-or-expire-order.md'
  - '_bmad-output/epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp.md'
  - '_bmad-output/epic-order-lifecycle-mvp/ux-epic-order-lifecycle-mvp/EXPERIENCE.md'
  - '_bmad-output/epic-order-lifecycle-mvp/ux-epic-order-lifecycle-mvp/DESIGN.md'
  - 'shared/contract.yaml'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-24, REQ-25, REQ-26, REQ-27, REQ-28, REQ-29, REQ-30, REQ-31, REQ-32, REQ-33, REQ-34, REQ-35, REQ-36, REQ-37, REQ-38, REQ-39; INV-1, INV-2, INV-3, INV-6, INV-7; OKR-1, OKR-2, OKR-3

**Problem:** S1 leaves a pending order with reserved stock in limbo: there is no way to pay, no expiry, and no confirmation email. The buyer flow cannot complete its journey.

**Approach:** Add the simulated-payment seam (`POST /orders/:id/payments`), a Postgres-backed worker (AD-1) that expires unpaid orders and delivers notification emails with retries, and an injected `Clock` (AD-2) so tests never wait ten minutes. New tables (`payments`, `notification_intents`, `mailbox_messages`, `order_status_history`) come in migration `0002`; payment success, reservation commit, and notification intent insert share one transaction. UI gains an order-review screen with countdown and pay controls plus a `/mailbox` page.

## Boundaries & Constraints

**Always:** INV-1 (payment idempotency — at most one successful payment per order, guarded by the partial unique index), INV-2 (expiry deadline is data: `expires_at = creation + 10 min`, browser-independent), INV-3 (payment recorded at/after expiry is rejected and expired state preserved), INV-6 (email failure never touches payment/order state), INV-7 (confirmation returned without waiting for email). All expiry and deadline decisions read an injected `Clock`, never `Date.now()` (AD-2). REQ-24 snapshot behavior stays owned by S1 — S2 only verifies it.

**Never:** No real payment or email-provider integration (Payment Simulator + local mailbox only, PRD boundary). No admin endpoints or refund logic (S3 scope: REQ-40–56, INV-5/9/10/11). No server-side session scoping of `GET /orders/:id` (REQ-46 stays S3 scope per S1 plan note). No changes to S1 checkout/pricing/stock-acceptance rules (REQ-01–23) or to the Order Snapshot DTO shape (shared types stay frozen; only contract.yaml and new mailbox DTO grow).

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-28 | Success before expiry | `POST /orders/:id/payments {outcome:'success'}`, order `pending`, `expires_at > clock.now()` | `200` snapshot `paymentStatus: 'paid'`, `status: 'paid'`, reservation committed, intent queued | — |
| REQ-32 | Idempotent repeat | Same success request repeated | `200` same success returned; still exactly one `payments` row (`partial unique index` + pre-check) | No second success recorded |
| REQ-30 | Failure before expiry | `{outcome:'failure'}` before deadline | `422` "Payment failed. You can try again until the order expires."; order stays `pending` | Retry allowed (REQ-31) |
| REQ-29 | Late payment | Payment when `expires_at <= clock.now()` or status already `expired` (even if worker hasn't ticked) | `409` rejected; expiry preserved; no payment row | INV-3 deadline check, not worker state |
| REQ-26/39 | Worker-delayed expiry | Clock past deadline, worker tick delayed; browser closed | Worker tick sets `Expired`; deadline is data so behavior is clock-independent | Worker writes `pending → expired` history |
| REQ-27 | Release once | Unpaid order expires | Reservation units returned to stock, `released_at` set; repeat tick is a no-op (`WHERE released_at IS NULL`) | Exactly-once via guarded UPDATE |
| REQ-34/38 | Immediate confirmation | Payment success | Confirmation returns before any email work; `notification_intents` row inserted in the same transaction as payment success | — |
| REQ-36 | Temporary delivery failure | Injected flaky `MailboxTransport` throws once | Intent stays `queued`, next tick retries, message appears once (`ON CONFLICT (intent_id) DO NOTHING`) | Retry until delivered (REQ-35) |
| REQ-37 | Email failure isolation | Delivery failing repeatedly | Payment `Paid` and order state untouched | INV-6 |
| REQ-35 | Mailbox read | `GET /mailbox` | Messages with `to`, body, `deliveredAt`; empty → `[]` | UI: "No messages yet." |
| REQ-33 | Stock commit | Payment succeeds | Reserved units convert to permanent decrement: reservation consumed; `products.stock` untouched (already decremented at S1 reservation) | In the payment transaction |
| REQ-24/25 | Snapshot + deadline verify | Any created order | Snapshot holds product/qty/country/currency/coupon/tax/total; `expiresAt = createdAt + 10 min` | Verified by tests against S1 checkout |

</frozen-after-approval>

## Code Map

- `server/src/db/migrations/0001_init.ts` -- S1 schema; `stock_reservations` has no `released_at` yet (add in 0002).
- `server/src/db/migrate-cli.ts` + `server/src/db/test-migrate.ts` -- migration runners; add 0002 the same idempotent way (marker per name).
- `server/src/db/pool.ts` -- `withTransaction` helper; reuse for the payment transaction.
- `server/src/features/checkout/service.ts` + `pricing.ts` -- S1 checkout (`expiryFrom` sets `expires_at`); the ONLY allowed change is threading the injected `Clock` through `CheckoutService` so `const now = new Date()` at the `expires_at` origin (service.ts:188 area) reads `clock.now()` instead — AD-2 applies to deadline creation too, not just enforcement. No pricing/stock/validate logic changes.
- `server/src/features/orders/service.ts` -- buyer order view (`GET /orders/:id`) S2's UI refetches after payment.
- `server/src/features/payments/` (новий) -- payment service + routes: deadline check, transaction, idempotency.
- `server/src/features/notifications/` (новий) -- worker-side delivery: claim intent (SKIP LOCKED), deliver, mark; `MailboxTransport` interface + Postgres-backed default.
- `server/src/features/mailbox/` (новий) -- `GET /mailbox` read seam.
- `server/src/time/clock.ts` (новий) -- `Clock` interface, `systemClock`, `manualClock` for tests (AD-2).
- `server/src/worker.ts` (новий) -- worker entrypoint: expiry tick + notification tick, poll interval from config; `npm run dev -w server` variant `dev:worker`.
- `server/src/config.ts` -- add worker poll interval / mailbox flags.
- `web/src/api.ts` -- add `payOrder`, `fetchMailbox`.
- `web/src/features/orders/OrderReview.tsx` (новий) -- K0–K2c keyframe screen: countdown chip `m:ss` from `expiresAt`, pay buttons, pills, error row, expired explanation (EXPERIENCE.md).
- `web/src/features/mailbox/Mailbox.tsx` (новий) -- `/mailbox` list page.
- `web/src/App.tsx` -- route catalog → order review after checkout; read `orderId` from sessionStorage on load.
- `README.md` -- S2 walkthrough (pay, retry, expiry, mailbox) + test commands (OKR-1/OKR-3).

## Tasks & Acceptance

**Execution:**
- [x] `server/src/db/migrations/0002_payments_notifications.ts` (новий) -- tables `payments` (partial unique index `(order_id) WHERE status IN ('paid','refunded')`), `notification_intents`, `mailbox_messages` (unique `intent_id`), `order_status_history`; `ALTER TABLE stock_reservations ADD COLUMN released_at TIMESTAMPTZ NULL` -- arch data schema, OQ-2/OQ-3.
- [x] `server/src/db/migrate-cli.ts`, `test-migrate.ts` -- register 0002 in both runners (marker-name list) -- same idempotent pattern as 0001.
- [x] `server/src/time/clock.ts` (новий) + `server/src/config.ts` -- `Clock` interface with `now(): Date`; thread through payment service and worker; no `Date.now()` at call sites -- AD-2, OQ-1.
- [x] `server/src/features/payments/service.ts` + `routes.ts` (нові) + `server/src/index.ts` wiring -- `POST /orders/:id/payments`: validate id, load order, deadline check against clock, one transaction: idempotent pre-check → insert payment `paid` → `orders.status='paid'` → consume reservation → insert notification intent → history row; failure outcome → 422, no state change -- REQ-28..34, INV-1/3/7, OQ-2.
- [x] `server/src/features/notifications/` (новий) -- `MailboxTransport` interface (injectable, throws on simulated failure), Postgres-backed delivery with `ON CONFLICT DO NOTHING`, claim via `FOR UPDATE SKIP LOCKED`; `server/src/worker.ts` + `config.ts` poll interval + package script -- REQ-35..39, AD-1.
- [x] `server/src/features/mailbox/routes.ts` (новий) -- `GET /mailbox` -- REQ-35 read side.
- [x] `server/src/features/payments/*.spec.ts`, `server/src/worker/*.spec.ts` (нові) -- integration tests: full payment tx, idempotent repeat, late reject, failure+retry, expiry with manual clock (advance, tick, release exactly once — repeat tick no-op), flaky transport retry + dedup -- I/O matrix coverage.
- [x] `web/src/api.ts`, `web/src/features/orders/OrderReview.tsx`, `web/src/features/mailbox/Mailbox.tsx`, `web/src/App.tsx` (нові/змінені) -- order review with countdown + pay controls per keyframes, mailbox page, session orderId restore; unit tests -- EXPERIENCE.md F2/F3/F4, DESIGN.md tokens.
- [x] `shared/contract.yaml` + `shared/src` -- payments/mailbox seams + `MailboxMessageDto` -- seam contract grows for S2.
- [x] `README.md` -- S2 walkthrough section + worker startup + coverage command -- OKR-1/OKR-3.

**Acceptance Criteria:**
- REQ-25/26/39: WHEN the injected clock passes `expires_at`, the system shall expire the unpaid order on a worker tick regardless of tick delay or any open browser.
- REQ-27: WHEN an unpaid order expires, the system shall release reserved units exactly once (a repeated tick changes nothing).
- REQ-28/33: WHEN simulated payment succeeds before expiry, the system shall set payment `Paid` and consume the reservation, all in one transaction.
- REQ-29: WHEN payment is recorded at or after expiry, the system shall reject it and preserve the expired state.
- REQ-30/31: WHEN simulated payment fails before expiry, the system shall keep payment `Pending` and allow another attempt.
- REQ-32: WHEN payment completion repeats, the system shall return the existing success with exactly one successful payment recorded.
- REQ-34/35/38: WHEN payment succeeds, the system shall return the confirmation immediately and durably store the notification intent in the same transaction.
- REQ-36/37: WHEN local email delivery fails temporarily, the system shall retry until the message appears in the mailbox without altering payment or order state.
- OKR-3: `npm run test:coverage -w server` and `-w web` report results including the new suites (documented in README).

## Implementation Notes

<!-- Agent-owned. Append-only during implementation. -->
- server/src/features/checkout/service.ts: Clock threaded into CheckoutService (third constructor arg, default systemClock) so `expires_at`/`created_at` originate from `this.clock.now()` — sanctioned by the amended plan Code Map; pricing/validation logic untouched.
- server/src/features/payments/service.ts: the REQ-32 paid pre-check deliberately runs BEFORE the INV-3 deadline check inside the transaction (a repeat success returns 200 even after expires_at passes), while a `failure` outcome on an already-paid order short-circuits to 409 before any deadline evaluation.
- server/src/features/payments/api.spec.ts: checkout fixture uses `product:bt-speaker` (stock 40), not oak-chair (stock 12) — the payments suite creates ~9 orders × 2 units and exhausts oak-chair stock otherwise.
- server/src/features/orders/service.ts: buyer order view derives `paymentStatus` via `LEFT JOIN payments ON status IN ('paid','refunded')`; do not revert to the hardcoded 'pending' literal.
- server/src/features/{payments,worker} integration specs: pin the test schema per connection (pool `options: -c search_path=`), never `ALTER DATABASE ... SET search_path` — that global setting made parallel jest workers clobber each other's schemas.
- Verification note: the plan's literal `npx jest -w server ...` does not work (npm `-w` is parsed by jest as `--maxWorkers`); use `cd server && npx jest src/features/payments src/worker`.

- 2026-12-06 (implement): plan's literal command `npx jest -w server src/features/payments src/worker` is wrong — jest parses `-w` as `--maxWorkers=server`. Verified equivalent: `cd server && npx jest src/features/payments src/worker`.
- 2026-12-06 (implement): integration specs pin the isolated schema via pool `options` (per-connection), not `ALTER DATABASE`, so parallel jest workers don't clobber each other; S1's checkout spec still uses ALTER DATABASE but passes in the full run.
- 2026-12-06 (implement): all plan verification commands pass — server 5 suites/80 tests, web 4 suites/19 tests, migration 0002 idempotent, coverage reported (payments 95%, notifications 92%, OrderReview 96%).
- 2026-12-06 (review pass 2): web/src/features/orders/OrderReview.tsx K2c recovery loop is PACED — the next refetch attempt is scheduled with setTimeout(2000) (REFETCH_RETRY_MS) on failure or on a still-pending result, cleared on cleanup; `refetch` is read through a ref and kept out of the effect deps so App's `refetchOrder` identity churn (`useCallback([order])`) cannot re-fire the effect. Re-fire is driven only by `refetchAttempt` + status/expiry state. Do not reintroduce refetchAttempt bumps without the delay — that hammered GET /orders/:id in a tight loop.

## Plan Change Log

<!-- Append-only. Populated by step-04 during review loops. -->

- 2026-12-06 (review pass 1, finding #3, route bad_plan): Code Map line "`checkout/service.ts` + `pricing.ts` — do not modify except where the clock is threaded" was ambiguous about which call sites that covers, so the implementation threaded `Clock` into payments/worker but left `checkout/service.ts:188` (`const now = new Date()` — the origin of `expires_at`) on wall-clock time. **Amended:** Code Map now explicitly requires threading `Clock` into `CheckoutService` so `expires_at` originates from the injected clock. **Known-bad state avoided:** an untestable deadline origin and an AD-2 (Always boundary) violation surviving review. **KEEP:** the payment-transaction shape, worker tick semantics, and OQ-2/OQ-3 guards from Design Notes worked well and must survive re-derivation.

## Review Triage Log

<!-- Append-only. Populated by step-04 on every review pass. -->

**2026-12-06 — review pass 1 (quick lens). Verdicts: high 1, medium 3, low 2, maybe-false 0, false 0.**

| # | Finding | Verdict | Route | Evidence / action |
|---|---|---|---|---|
| 1 | `orders/service.ts:86` — buyer order view hardcodes `paymentStatus: 'pending'`; after payment the refetched snapshot lies on a public seam (REQ-28 matrix says snapshot carries `paid`) | medium (confirmed) | patch | Derive `paymentStatus` from the `payments` table (LEFT JOIN paid/refunded row) in the order view; UI check stays honest |
| 2 | `payments/service.ts:103-113` — INV-3 deadline check runs before REQ-32 paid pre-check: idempotent repeat of a paid order after `expires_at` returns 409 instead of the existing 200 success; `failure` outcome on a paid order returns 422 | high (confirmed: unmet traced AC "repeat → existing success") | patch | Move the paid pre-check above the deadline check; failure outcome on an already-paid order → 409, not 422 |
| 3 | `checkout/service.ts:188` — `new Date()` still originates `expires_at`; frozen Always says all expiry/deadline decisions read the injected Clock (AD-2) | medium (confirmed) | bad_plan | Root cause is the plan's Code Map line ("do not modify checkout except where the clock is threaded") — threading was scoped to payments/worker only. Amend Code Map + change log; implementer threads `Clock` into CheckoutService |
| 4 | `OrderReview.tsx:54-67` — K2c refetch catch does not retry (no dep changes after a failed fetch); screen stuck on stale `pending` with 0:00 countdown after one transient failure | medium (confirmed) | patch | Add a retry counter state bumped in catch and included in the effect deps so a failed refetch re-fires |
| 5 | `payments/api.spec.ts:53`, `worker.spec.ts:69` — `process.env.PG_SEARCH_PATH = undefined` coerces to the string `"undefined"`; S1 spec correctly uses `delete` | low (confirmed, test-only, currently masked) | patch | Replace with `delete process.env.PG_SEARCH_PATH` in both suites |
| 6 | `mailbox/routes.ts:3-6` — docblock says "oldest last"; code (ascending) matches contract's "newest last"; comment contradicts both | low (confirmed, comment-only) | patch | Fix comment to "newest last" |

**2026-12-06 — review pass 2 (quick lens re-review after patches). Verdicts: high 1, medium 0, low 0, maybe-false 0, false 0.**

| # | Finding | Verdict | Route | Evidence / action |
|---|---|---|---|---|
| 1 | `OrderReview.tsx:55-71` — pass-1 patch (#4) introduced an unthrottled refetch loop: `refetchAttempt` bump re-fires the effect immediately, and `refetch` identity churn (`refetchOrder` useCallback deps `[order]`, App.tsx:89-94) re-fires it even on success while status stays `pending` — a request storm while API is down or until the worker flips the order. Regression from pass-1 patch | high (confirmed: self-inflicted request loop on a recovery path; verified deps + identity churn in code, no backoff/cap anywhere) | patch | FIXED: recovery loop paced via `REFETCH_RETRY_MS` (2s) setTimeout cleared on cleanup, both on failure and on still-pending success; `refetch` moved to a `useRef` and dropped from deps (identity churn broken); replaced convergence test with two fake-timer tests asserting paced calls. Verified: web 21/21, server 83/83 green after the patch. |

**Pass 2 outcome: 1/1 finding fixed and re-verified; no further review loopback needed (patch was implementer-scoped, no new public surface, no plan-level defect).**

## Design Notes

Payment transaction shape (the heart of the story — OQ-2):

```sql
BEGIN;
  SELECT ... FROM orders WHERE id=$1 FOR UPDATE;      -- lock order row
  -- deadline check against clock.now() happens here (INV-3)
  INSERT INTO payments (order_id, status, paid_at)    -- partial unique index
    VALUES ($1,'paid',now()) RETURNING id;            -- rejects 2nd success (INV-1)
  UPDATE orders SET status='paid' WHERE id=$1 AND status='pending';
  DELETE FROM stock_reservations WHERE order_id=$1;   -- commit: decrement is permanent
  INSERT INTO notification_intents (payment_id, status) VALUES ($1,'queued');
  INSERT INTO order_status_history (...) VALUES (...,'pending','paid','buyer');
COMMIT;                                               -- confirmation returned after COMMIT (INV-7)
```

- S1 already decremented `products.stock` at reservation; "commit" = consume the reservation row; "release" = `UPDATE products SET stock = stock + qty` + set `released_at WHERE released_at IS NULL` (exactly once). Backordered units were never reserved and are not released.
- Worker ticks are independent and idempotent: expiry tick = guarded `UPDATE orders SET status='expired' WHERE status='pending' AND expires_at <= clock.now()` then release per order; notification tick claims one queued intent at a time (`SKIP LOCKED`) so multiple worker instances are safe (OKR-2 evidence).
- Simulated failure: `outcome:'failure'` writes nothing — it is a pure rejection with retry copy. Simulated delivery failure: the injected transport throws; the intent simply stays `queued` for the next tick.
- Frontend countdown is display-only from snapshot `expiresAt` (EXPERIENCE.md assumption); every state decision is a server response — the client never mutates status locally.

## Verification

**Commands:**
- `npm run check -w server && npm run check -w web` -- expected: tsc/lint clean, all tests green including new payments/worker suites.
- `docker compose up -d postgres && npm run migrate -w server` -- expected: `Applied migration 0002_payments_notifications.`
- `npx jest -w server src/features/payments src/worker` -- expected: I/O matrix cases pass (idempotency, late reject, expiry-once, retry+dedup).
- `npm run dev -w server` + `npm run dev:worker -w server` + `npm run dev:web` -- expected: manual journey below works.

**Manual checks (README walkthrough):**
- Create order → pay successfully: confirmation immediate, message later in `/mailbox`, even with a simulated transport failure.
- Second order left unpaid: after injecting an expired deadline (or shortened `ORDER_EXPIRY_MINUTES`) the worker expires it and catalog stock is restored; payment after expiry is rejected.
