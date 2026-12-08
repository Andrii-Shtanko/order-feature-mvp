# order-feature-mvp

Order Lifecycle MVP — a full-stack local assessment MVP (monorepo: `shared/`, `server/`, `web/`).

This repository uses the [BMAD Method](https://github.com/bmad-code-org/BMAD-METHOD) for AI-driven agile development. Planning artifacts live in `_bmad-output/`.

## Stack

| Layer | Choice |
|---|---|
| API | Node.js 22 + TypeScript + Express |
| Database | PostgreSQL 16 (Docker) |
| Buyer UI | React 18 + Vite + Tailwind (tokens from the epic DESIGN.md) |
| Shared types | `@order-mvp/shared` — snapshot DTOs, `OrderStatus`/`PaymentStatus` enums, `contract.yaml` seam |
| Tests | Jest + ts-jest (unit: `*.test.ts`, integration: `*.spec.ts`), React Testing Library on the web |

Versions are pinned in the workspace `package.json` files (S1 scaffolding decision recorded per the epic architecture "Stack" note).

## Prerequisites

- Node.js >= 22.13.0 (`.nvmrc` provided)
- Docker (for the Postgres container)

## Run locally

Setup — safe to run as one block (each command finishes):

```bash
# 1. Start Postgres
docker compose up -d postgres

# 2. Install dependencies
npm install

# 3. Apply the schema migration
npm run migrate -w server
```

Then start each long-running process in its **own terminal** (or run button
click) — they never exit, so bundling them into one block runs them on top
of each other and the second server instance dies with `EADDRINUSE`:

```bash
# Terminal 1 — the API (seeds fixture data idempotently at startup)
npm run dev -w server # http://localhost:4000, /healthz returns 200
```

```bash
# Terminal 2 — the worker (expiry + confirmation-email delivery ticks)
npm run dev:worker -w server # polls Postgres every WORKER_POLL_INTERVAL_MS (default 5s)
```

```bash
# Terminal 3 — the buyer UI
npm run dev:web # http://localhost:5173 (proxies /api -> :4000)
```

## Buyer checkout walkthrough (S1)

1. Open `http://localhost:5173` — the catalog shows active products with names, descriptions, categories, stock, and the price in the order currency (the other currency's explicit price, when it exists, stays visible as a muted reference).
2. Pick quantities, then in the checkout panel enter **`alice@example.com`** (fixture customer). As the email is typed, the UI loads Alice's delivery defaults from `GET /checkout/context?email=` and prefills the editable **GB / GBP** selects — you can still change either value. Enter coupon code **`ALICE10`** (owned by Alice, 10% off `furniture` lines only). On submit the UI resolves the code to its UUID via `GET /coupons/ALICE10` and sends `couponId` to `POST /orders`.
3. Submit **Place order**. The confirmation renders the server-calculated snapshot: per-line `unit price / discount / VAT / line_total`, server-owned `subtotal`, order discount, VAT, and total — all computed from DB records, never from client input. Delivery shows **Free**.
4. The order is created **pending** with `expiresAt` = creation + 10 minutes; in-stock units were reserved atomically and `products.stock` decremented.

## Pay or expire walkthrough (S2)

1. After checkout you land on the **order review** screen: the snapshot plus a `m:ss` countdown chip computed from the server-owned `expiresAt` (display-only — every state decision is a server response). Reloading the page restores the order from sessionStorage and refetches the snapshot.
2. **Pay successfully** — click **Pay now**. The confirmation is immediate: payment `Paid`, order `paid`, the reservation consumed, and the notification intent persisted in the same transaction. Within a few worker ticks the confirmation email appears under **Mailbox** (`GET /mailbox`) — delivery retries asynchronously and a temporary failure never duplicates the message and never touches payment state.
3. **Simulate a failed payment** — click **Simulate failed payment** before the deadline. The order stays `pending` with the retry message "Payment failed. You can try again until the order expires." and another attempt is allowed.
4. **Let an order expire** — leave a second order unpaid. To see it quickly, either shorten the deadline with `ORDER_EXPIRY_MINUTES=1 npm run dev -w server` or move `expires_at` into the past with SQL; on the next worker tick the order flips to `expired` regardless of any open browser, reserved stock is returned to the catalog exactly once, the review screen shows the expired explanation, and a late payment attempt is rejected with `409`.

The S2 API surface is `POST /orders/:id/payments` (`{ "outcome": "success" | "failure" }`) and `GET /mailbox` — see `shared/contract.yaml` for the exact seams.

## Admin walkthrough (S3)

1. Open `http://localhost:5173` and click **Admin** in the header. Sign in with the demo credentials — **`admin` / `admin-demo`** (override with `ADMIN_USERNAME` / `ADMIN_PASSWORD` env vars on the API). Invalid or missing credentials are rejected with a generic 401.
2. After login you land on the **orders list** (`GET /admin/orders`): every order with its order status, payment status, refund-request column and server-owned total. Every admin call carries the bearer token issued at login; without it, any `/admin/*` call is a 401 and the UI returns to the login screen. The token is held in memory only — reloading the page returns you to login.
3. Click an order id to open the **admin order detail** (`GET /admin/orders/:id`): customer, lines, amounts, country/currency, coupon, the append-only status history (actor `buyer`/`admin`/`worker`) and the refund-request flag. Unknown ids render "Order not found".
4. **Process a paid order** — on a `Paid` order, click **Mark processing**, then **Mark completed**. Each transition is a guarded `UPDATE … WHERE status = <expected>` plus a history row with actor `admin` in one transaction. On an unpaid (`Pending`) order the buttons are disabled with an explanation, and the server would reject the call with 409 anyway. Invalid or repeated transitions are rejected with 409.

## Refund walkthrough (S3)

1. **Buyer request** — after paying an order (S2 walkthrough step 2), the order review screen shows **Request full refund**. The server accepts the request only while the payment is `Paid` and the order is `Paid`, `Processing` or `Completed`, and only once per order — a repeat is a 409. After the request the surface switches to a read-only "requested" note.
2. **Admin confirm** — sign in as admin, open the order: the refund-requested panel shows **Confirm full refund**. Confirming runs a rowcount-guarded `UPDATE payments SET status = 'refunded' WHERE id = $1 AND status = 'paid'`: the payment becomes `Refunded`, the order status is preserved, the refund is simulated locally — no external provider and no notification emails are created, and the customer's completed/abandoned counters never change.
3. **Rejections** — confirming without a buyer request, or after the payment is already `Refunded`, is a 409. The buyer review screen reads "This order has been fully refunded." once the snapshot refetches.

The S3 API surface is `POST /admin/login`, `GET /admin/orders`, `GET /admin/orders/:id`, `POST /admin/orders/:id/transitions` (`{ "to": "processing" | "completed" }`), `POST /orders/:id/refund-request` and `POST /admin/refunds/:paymentId/confirm`.

### Fixture data (seeded at API start, idempotent)

- Customers: `alice@example.com` (GB/GBP), `brendan@example.com` (IE/EUR), `sinead@example.com` (IE/GBP)
- Products: furniture (Oak Dining Chair, Walnut Desk) and electronics (Bluetooth Speaker, USB-C Hub with backorder allowed, Studio Lamp priced EUR-only)
- Coupons: `ALICE10` (10%, furniture, owned by Alice), `WELCOME5` (5%, no category, owned by Alice), `BRENDAN15` (15%, electronics, owned by Brendan), `OLDCODE` (expired, owned by Alice)

Useful negative paths to try: an unknown email → generic identity error; a coupon the customer does not own (`BRENDAN15` as Alice) → one generic coupon error with no reason revealed; the EUR-only lamp in a GBP order → line rejected without conversion.

## Tests and checks

```bash
npm test # all workspaces (server jest includes DB integration tests)
npm run check # tsc + eslint + jest in shared, server, web
npm run lint # eslint only
npm run check:ts # TypeScript only

# Server test coverage (pricing logic etc.)
npm run test:coverage -w server
npm run test:coverage -w web
```

Integration tests (`server/src/features/checkout/api.spec.ts`, `server/src/features/payments/api.spec.ts`, `server/src/worker.spec.ts`, `server/src/features/admin/api.spec.ts`, `server/src/features/payments/refunds.spec.ts`) run against the Docker Postgres and cover the S1+S2 I/O matrices: catalog, identity, country/currency, stock limits/reservation/backorder, coupons, VAT, rounding, the pending snapshot with `expiresAt` (+10 min), server-owned totals, and the buyer order view (`GET /orders/:id`); the S2 suites cover the payment transaction, idempotent repeat, late rejection, failure + retry, manual-clock expiry with release-exactly-once, and flaky-transport retry with mailbox dedup. The S3 suites cover the admin I/O matrix: demo login success/failure, unauthenticated admin access, orders list/detail with history, valid/unpaid/invalid transitions, refund request eligibility/once/order-states, admin confirm and repeat rejection and unchanged customer counters — each run isolated in a throwaway Postgres schema (`PG_SEARCH_PATH`).

Coverage reports actual (non-thresholded) figures for review:

```bash
npm run test:coverage -w server # lcov + text summary, written to server/coverage/
npm run test:coverage -w web # lcov + text summary, written to web/coverage/
```

Latest measured figures (full suites green at measurement time, Docker Postgres running for the DB-backed integration suites):

| Workspace | Statements | Branches | Functions | Lines |
|---|---|---|---|---|
| server (141 tests) | 90.89% | 79.78% | 91.08% | 90.95% |
| web (76 tests) | 75.86% | 70.19% | 65.3% | 77.68% |

## Architecture deliverable

The epic's technical design — production components, infrastructure, responsibilities, and data flows (including the refund and admin flows) — lives in [`_bmad-output/epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp.md`](\_bmad-output/epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp.md).

## Demo security perimeter

This is a local demo MVP; its exposure boundaries are deliberate and accepted:

- **`/mailbox` is unauthenticated by design** — there is no real email delivery and no real recipient data. Without parameters `GET /api/mailbox` returns the whole demo inbox; the UI passes the session email as `?email=` so each signed-in buyer sees only their own mail.
- **Order endpoints are scoped by knowledge of the order UUID** — `GET /orders/:id`, `POST /orders/:id/payments` and `POST /orders/:id/refund-request` enforce the server-side eligibility rules (payment state, expiry deadline, one-refund-per-order), but there is no buyer login: possession of the UUID is the only "session". The UI adds browser-level scoping on top (the refund surface appears only in the sessionStorage session that placed the order), which is a UX boundary, not a security one.
- **Admin tokens are in-memory with a 24h TTL** — `POST /admin/login` issues an opaque bearer token held in the API process's memory only (a restart logs admins out; multi-instance deployments would need a shared store), and a token stops validating 24h after issue.

These caveats are also recorded in `_bmad-output/epic-order-lifecycle-mvp/deferred-work.md` as accepted MVP scope.

## Engineering decisions recorded

- **Postgres-backed durable state, not an in-process queue**: orders, lines, and stock reservations commit in one transaction; the ten-minute expiry is server-recorded (`expires_at`) and browser-independent. S2 adds the worker that enforces it.
- **Pure pricing function**: `priceOrder(lines, coupon, vatRate)` (server/src/features/checkout/pricing.ts) has no I/O, so the pricing edge cases are unit-tested separately from the transaction.
- **Stock reservation race guard**: `UPDATE products SET stock = stock - $qty WHERE id = $id AND stock >= $qty` — rowcount 0 means a concurrent checkout raced below our snapshot, the line is rejected and the transaction rolls back. Backordered units never decrement stock.
- **Simulated boundaries**: no real payment/email integration and no admin/refund logic (S3 scope) by design; S1 creates the pending order state, S2 the payment/worker/mailbox seams they run on.
- **Injected clock**: every deadline and expiry decision reads a `Clock` (`server/src/time/clock.ts`) — `systemClock` in production, `ManualClock` in tests — so expiry behavior never depends on wall-clock waiting and tests never sleep.
- **One-transaction payment**: payment success, order flip, reservation commit, and the notification intent commit together; the partial unique index `(order_id) WHERE status IN ('paid','refunded')` makes a second success impossible at the DB level.
- **Prices in integer minor units at rest, major units at the boundary**: `products.prices` JSONB stores pence/cents (`{"GBP": 7999}`); checkout pricing and the catalog service scale `/100` at the DTO boundary, so API output and UI amounts stay two-decimal major units. Migration `0005` converts existing data and aborts with an explicit error on invalid legacy prices (non-numeric, negative, >2 decimal places, null, non-integer after scaling). Historical `order_lines` snapshots remain major-unit `NUMERIC(12,2)`.
- **Expired payment status is read-model-derived**: `paymentStatus: 'expired'` for expired unpaid orders is computed from `orders.status` in buyer/admin read models — no payment row is created for expiry, and a recorded `paid`/`refunded` status always wins.

## AI-assisted development

This project was built with AI tools in the roles described by the assessment: AI supported requirements analysis and planning (the BMAD-method artifacts under `_bmad-output/`), implementation, and review (independent review passes flagged issues that were then fixed, e.g. the minor-unit migration validation gaps found by a review pass and closed in the same change).

Representative prompts from the final assessment-compliance follow-up (Claude Code; excerpts are from this follow-up only, not a complete history):

> "передивись пдф завдання і перевір чи повністю задовольняє проект це завдання" — review the assessment PDF against the project and report the gaps.

> "Виправ знайдені невідповідності та перевір проєкт повторно" — fix the found mismatches and re-verify the project; the follow-up then chose BMAD execution and ordered fixes as separate stories (expired payment status first, then minor-unit prices).

> "і давай все таки вкористаємо підхід minorUnits" — switch the price-model decision to storing integer minor units internally while keeping the two-decimal major-unit API/UI boundary.

> "а на UI будемо показувати так як зараз і є" — keep UI prices displayed exactly as they are today.

> "ні, ти мав процювати по BMAD" — correction to run the work through the BMAD build workflow instead of ad-hoc planning.

Planning artifacts (initiative, epic, PRD, architecture, UX companions, story plans, retrospectives) live in `_bmad-output/` and were produced and revised through AI-facilitated BMAD sessions with human approval at each checkpoint.

## Status

- S1 "Browse and place an order" — implemented (this tree)
- S2 "Pay or expire an order" — implemented (this tree): payments, expiry worker, notification delivery, mailbox
- S3 "Manage orders and full refunds" — implemented (this tree): admin login/list/detail/transitions, buyer refund request, admin refund confirm
