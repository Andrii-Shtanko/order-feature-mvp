---
title: "Order Lifecycle MVP — Epic Technical Design"
template: arch-epic
status: final
created: "2026-12-05"
updated: "2026-12-05"
sources:
  - ../../epic-order-lifecycle-mvp.md
  - ../prd-epic-order-lifecycle-mvp/prd-epic-order-lifecycle-mvp.md
  - "../../Fena — Full-Stack Engineering Assessment.pdf"
---

# Order Lifecycle MVP — Epic Technical Design

## Context and inherited spine

This document is the technical design for the **Order lifecycle MVP** epic ([epic ticket](../../epic-order-lifecycle-mvp.md)) of the standalone initiative **Order Feature MVP**. The epic delivers the Fena full-stack engineering assessment as a working local MVP: buyer checkout with simulated payment, browser-independent expiry, asynchronous confirmation email, admin order management, and locally simulated full refunds.

**Inherited from the [Epic PRD](../prd-epic-order-lifecycle-mvp/prd-epic-order-lifecycle-mvp.md):**

- **Outcomes:** OKR-1 (working buyer/admin flow), OKR-2 (defensible architecture incl. multi-instance production design), OKR-3 (verifiable quality with reported coverage) — all three required.
- **Invariants:** INV-1–11 as listed in the PRD, unchanged here; this document binds mechanics to them (AD-1, AD-2, schema guards).
- **Requirements:** REQ-01–56; the story map S1–S3 and its user-approved order.
- **Open questions answered here:** OQ-1 (injected clock, AD-2), OQ-2 (single-transaction payment + notification intent, partial unique index — see Data schema), OQ-3 (`mailbox_messages.intent_id` unique + `ON CONFLICT DO NOTHING`).

**Stack mandate (assessment):** Node.js/TypeScript backend, React frontend, local Docker execution, synthetic fixtures, no real payment/email integrations. No parent `arch-spine` exists; this document founds the architecture (AD-1, AD-2). Stakes: assessment delivery — reviewed locally by the evaluator, not a production launch.

## Table of Contents

- [Context and inherited spine](#context-and-inherited-spine)
- [Codebase grounding](#codebase-grounding)
- [Story seam contracts](#story-seam-contracts)
- [Data schema and migrations](#data-schema-and-migrations)
- [Component and state flows](#component-and-state-flows)
- [Invariants and decisions](#invariants-and-decisions)
- [Stack](#stack)
- [Spine impact and deferred](#spine-impact-and-deferred)
- [Open questions](#open-questions)

## Codebase grounding

This is a **greenfield repository**: at design time it contains only this BMAD ticket tree (`_bmad/`, `_bmad-output/`), a placeholder `README.md`, and the assessment PDF. There is no live code, no data model, no API, no test harness, and no auth/telemetry conventions to inherit or extend.

Consequences:

- No existing patterns constrain the design; this epic **bootstraps** repository conventions — directory layout, DTO conventions, and test setup become the patterns `bmad-build` stories follow.
- "Existing customers and products" from the assessment are synthetic fixture data seeded into Postgres at startup (PRD seams), not migrations of a real database.
- The repo is a **monorepo by composition**: `server/` (API + worker entrypoints), `web/` (React), and shared snapshot types live under one npm root. This decision is recorded in the Stack section.

## Story seam contracts

REST over JSON. All endpoints share one **Order Snapshot DTO** — lines with server-calculated `unit_price`, `discount`, `vat`, `line_total`, plus order-level `country`, `currency`, `coupon`, `totals`, `status`, `paymentStatus`, `expiresAt`. Returned by checkout, buyer confirmation, and admin detail alike; no client-side recalculation anywhere (INV-4). Errors use `{code, message}` with generic, non-enumerating messages for identity and coupon failures (REQ-03, REQ-14). A `contract.yaml` is emitted beside this document when scaffolding starts.

| Seam | Contract | Consumed by |
|---|---|---|
| Checkout | `POST /orders` — `{email, lines[], country, currency, couponId?}` → `201` order snapshot; errors per REQ-03, REQ-05–14 (generic identity error, stock/currency/data errors, coupon rejection) | S1 |
| Simulated payment | `POST /orders/:id/payments` — `{outcome: 'success' \| 'failure'}`; success before expiry → snapshot with `paymentStatus: 'paid'` (idempotent repeat returns same success, REQ-32); failure → error, order stays pending (REQ-30); at/after expiry → rejection, INV-3 | S1 |
| Buyer order view | `GET /orders/:id` — snapshot, session-scoped confirmation context (REQ-46) | S1, S2 |
| Refund request | `POST /orders/:id/refund-request` — buyer, from confirmation session only, paid payment (REQ-47–48); repeat rejected (INV-9) | S3 |
| Admin refund confirm | `POST /admin/refunds/:paymentId/confirm` — rowcount-guarded transition; `200` refunded or `409` already refunded/rejected (INV-10–11) | S3 |
| Admin auth | `POST /admin/login` — demo credentials (REQ-42); session token for admin seams | S2 |
| Admin orders | `GET /admin/orders` (list with order + payment statuses, REQ-40), `GET /admin/orders/:id` (full snapshot + status history, REQ-41), `POST /admin/orders/:id/transitions` — `{to: 'processing' \| 'completed'}` validated against current status in-transaction (REQ-43–45) | S2 |

**Cross-story rules.** The Order Snapshot DTO and the order/payment status enums are the only shared types between S1–S3; they are defined once in a shared module before any story starts. Story S2's admin endpoints consume the snapshot produced by S1's checkout — the DTO is the seam. Worker behavior (expiry, email) is internal to the architecture and is not a story seam; S1–S3 exercise it through its effects on the snapshot.

## Data schema and migrations

All tables live in one PostgreSQL database owned by this epic. Greenfield: migration sequence starts at `0001_init`; no rollback scripts are needed for the MVP — a failed migration aborts container start. Monetary values are integer minor units; timestamps are `timestamptz`; the worker clock is injected (see AD-2).

| Table | Key columns | Closes / binds |
|---|---|---|
| `customers` (fixture) | `id`, `email` unique, `country`, `currency`, `completed_orders_count`, `abandoned_orders_count` | REQ-02, REQ-04; fixtures only, no management UI |
| `products` (fixture) | `id`, `name`, `description`, `category`, `stock`, `allow_selling_when_out_of_stock`, `prices` (GBP/EUR minor units) | REQ-01, REQ-06–08 |
| `coupons` (fixture) | `id`, `discount_percent`, `category` (`furniture`/`electronics`/`null`), `expires_at` | REQ-12, INV-8 |
| `customer_coupons` (fixture) | `customer_id`, `coupon_id`, unique `(customer_id, coupon_id)` | INV-8 — coupon ownership check is a join, not an assumption |
| `orders` | `id`, `customer_id`, `country`, `currency`, `status` (`pending`/`paid`/`processing`/`completed`/`expired`), `coupon_id` nullable, `expires_at` = created + 10 min, `created_at` | Expiry deadline is data, not a timer (INV-2, REQ-25) |
| `order_lines` | `order_id`, `product_id`, snapshot: `name`, `qty`, `unit_price`, `discount`, `vat`, `line_total`; `backordered_qty` | INV-4 (server-owned totals), REQ-16–17, REQ-21–24 |
| `payments` | `id`, `order_id`, `status` (`pending`/`paid`/`refunded`), `paid_at`; **partial unique index** `(order_id) WHERE status IN ('paid','refunded')` | **OQ-2**: duplicate success impossible at DB level; INV-1, REQ-28, REQ-32 |
| `notification_intents` | `id`, `payment_id`, `status` (`queued`/`delivered`); **inserted in the same transaction as the payment success row** | **OQ-2**: restart cannot separate payment from email intent; INV-6, REQ-38 |
| `mailbox_messages` | `id`, `intent_id` unique, `to_email`, `body`, `delivered_at`; insert uses `ON CONFLICT (intent_id) DO NOTHING` | **OQ-3**: retry never creates a second email; REQ-35–36 |
| `stock_reservations` | `id`, `order_id`, `product_id`, `qty`, `released_at` nullable; release is an `UPDATE ... WHERE released_at IS NULL` guarded by `orders.status = 'expired'` transition | REQ-09–11, REQ-27, REQ-33; release runs exactly once |
| `order_status_history` | `id`, `order_id`, `from_status`, `to_status`, `changed_at`, `actor` | REQ-41, REQ-43, REQ-45 |

**Concurrency notes.** Order creation reserves stock in one transaction (`SELECT ... FOR UPDATE` on product rows); concurrent checkouts cannot over-reserve (R-2). Payment success, `orders.status → 'paid'`, reservation commit, and notification intent insert share one transaction. Refund update sets `payments.status = 'refunded'` guarded by `WHERE status = 'paid'` and checks rowcount — a repeated refund is a no-op rejection (INV-9–11).

- **AD-2 — Injected clock for expiry and tests:** All expiry decisions shall read time from an injected `Clock` interface (worker tick, payment deadline check), never from `Date.now()` at call sites. Tests advance the fake clock and invoke the worker tick directly; no test waits ten minutes (OQ-1, OKR-3). Normal operation keeps the real ten-minute deadline (INV-2).

<!-- settled out: ER relationships are fully implied by the schema table's foreign keys; migration list is the single 0001_init sequence recorded above -->

## Component and state flows

**Components.** Four deployment units in local Docker Compose:

1. **API server** (Node/TS, Express or Fastify — pinned at scaffold): checkout, payment, refund request, admin endpoints; owns all state transitions.
2. **Worker** (separate entrypoint of the same codebase): polls `notification_intents` for queued work and `orders` for `expires_at <= clock.now()`; safe to run multiple instances thanks to `SKIP LOCKED` — demonstrating the multi-instance production design (OKR-2).
3. **PostgreSQL** — the only stateful node.
4. **Frontend** (React dev server) — buyer shop and admin console.

**Payment flow (happy + failure).**

```mermaid
sequenceDiagram
    participant B as Buyer browser
    participant A as API
    participant DB as Postgres
    participant W as Worker
    participant M as Mailbox

    B->>A: POST /orders (checkout)
    A->>DB: tx: validate customer/stock/coupon, snapshot lines, reserve stock, set expires_at=now+10min
    A-->>B: 201 order (pending)

    B->>A: POST /orders/:id/payment (simulated)
    alt success before expiry
        A->>DB: tx: payment paid + orders.status=paid + commit reservation + INSERT notification_intents (queued)
        A-->>B: confirmation immediately (does not wait for email) — REQ-34, INV-7
        W->>DB: claim intent (SKIP LOCKED), deliver to mailbox, ON CONFLICT DO NOTHING
    else failure (simulated) before expiry
        A-->>B: error shown; order stays pending — REQ-30, retry allowed (REQ-31)
    else at/after expiry
        A-->>B: payment rejected, order stays expired — REQ-29, INV-3
    end

    Note over W: every tick: expire orders where expires_at <= now; release reservations once
```

**Expiry flow (browser-independent).** Worker tick reads `Clock.now()`; finds `pending` orders with `expires_at <= now`; in one transaction per order: sets status `expired`, appends history, releases reservations (guarded `WHERE released_at IS NULL`), increments `abandoned_orders_count`. A delayed or restarted worker converges to the same state (REQ-26, REQ-39, R-1).

**Email retry flow.** Worker claims a `queued` intent, attempts delivery. On success: `mailbox_messages` insert (`ON CONFLICT DO NOTHING` makes re-delivery a no-op — OQ-3) and intent → `delivered` in one transaction. On simulated temporary failure: nothing written, intent stays `queued`, next tick retries; payment state untouched (INV-6). The mailbox is a local table/page the reviewer can open.

**Refund flow.** Buyer requests refund from confirmation session (REQ-46–47) → order gains `refund_requested` flag. Admin confirms → transaction: `UPDATE payments SET status='refunded' WHERE order_id=$1 AND status='paid'`; rowcount 1 → success (order status preserved, REQ-50–51); rowcount 0 → rejection (INV-9). Counters untouched (REQ-53).

**Admin flow.** Demo login (REQ-42) → order list (REQ-40) → transitions `Paid → Processing → Completed` validated against current status in the same transaction that writes history (REQ-43–45, INV-5).

**Order state machine:** `pending → paid | expired`; `paid → processing → completed`; any paid state accepts admin-confirmed refund (payment becomes `refunded`, order status preserved). `expired` is terminal. All transitions validated in-transaction against current status and written to history.

**Payment state machine:** `pending → paid` (simulated success before expiry, idempotent) ; `pending` stays on simulated failure (retry allowed until expiry); `paid → refunded` (admin confirm, once). `refunded` is terminal.

<!-- settled out: state machines are written out; no further diagram needed for story implementation -->


## Invariants and decisions

- **AD-1 — Postgres-backed queue, not Redis:** The MVP shall run scheduled expiry and retryable notification work from Postgres tables with `FOR UPDATE SKIP LOCKED`, polled by a worker process. This keeps payment and notification intent in one transaction (INV-1, INV-6, INV-7) and makes the expiry clock trivially testable (OKR-3).
  - **Why (user-confirmed):** For a real product the recommended choice is **Redis + BullMQ** with a transactional-outbox relay: delayed jobs model expiry cleanly, retry policies and queue observability come out of the box, and workers scale horizontally. It was deliberately **not** chosen for the assessment MVP because it adds a second stateful node, forces the outbox pattern anyway (the enqueue cannot join the payment transaction), and makes the ten-minute expiry clock harder to control in tests.
  - **Production path:** swap the queue adapter to BullMQ behind the same worker contract; the outbox relay is the only new component. Recorded in README next to this decision.

<!-- settled out: AD-1 and AD-2 are the complete decision set — seams and schema introduced no further two-builders divergence points -->

## Stack

- **PostgreSQL** (pinned version at implementation) — orders, payments, notification intent, and the job tables; single local Docker container.
- **Node.js + TypeScript** backend; worker runs as a separate entrypoint of the same codebase, polling Postgres.
- **React + TypeScript** frontend.
- **Monorepo by composition:** one npm root with `server/`, `web/`, and a shared snapshot-types module (see Codebase grounding).

<!-- settled out: pinned versions are deliberately deferred to S1 scaffolding (see Spine impact and deferred) -->

## Spine impact and deferred

**Spine impact: None.** There is no parent `arch-spine`; this is a standalone epic (PRD: "this is a standalone epic without a parent initiative contract"). This document is the architecture spine for the initiative; AD-1 and AD-2 are its founding decisions. If the initiative later grows a second epic, `arch-spine` inherits AD-1/AD-2 unchanged.

**Deferred to per-story implementation (`bmad-build`):**

- Pinned dependency versions and scaffold (server framework choice Express vs Fastify, migration tooling, test runner) — settled in S1 scaffolding, recorded in Stack.
- Exact request/response field-level validation and error-message copy.
- Frontend component structure, state management, and styling — deferred to the UX companion and stories.
- Fixture data content (specific customers, products, coupons) beyond the schema.
- README walkthrough scripts and test-coverage commands (REQ-54–56) — per-story additions, assembled at Close.

## AI and probabilistic boundaries

<!-- settled out: this epic introduces no LLM, RAG, agent loop, or other probabilistic component; all logic is deterministic -->

## Open questions

None. OQ-1, OQ-2, and OQ-3 from the Epic PRD are answered by AD-2, the payments/notification-intents transaction design, and the mailbox deduplication rule respectively (see Context and inherited spine). Remaining pre-implementation unknowns — pinned dependency versions, server framework choice, test runner — are recorded as deferred to S1 scaffolding in Spine impact and deferred, not open questions.
