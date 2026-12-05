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

```bash
# 1. Start Postgres
docker compose up -d postgres

# 2. Install dependencies
npm install

# 3. Apply the schema migration
npm run migrate -w server

# 4. Start the API (seeds fixture data idempotently at startup)
npm run dev -w server          # http://localhost:4000, /healthz returns 200

# 5. Start the buyer UI (in another terminal)
npm run dev:web                # http://localhost:5173 (proxies /api -> :4000)
```

## Buyer checkout walkthrough (S1)

1. Open `http://localhost:5173` — the catalog shows active products with names, descriptions, categories, stock, and explicit GBP **and** EUR prices (REQ-01).
2. Pick quantities, then in the checkout panel enter **`alice@example.com`** (fixture customer). As the email is typed, the UI loads Alice's delivery defaults from `GET /checkout/context?email=` and prefills the editable **GB / GBP** selects (REQ-04) — you can still change either value. Enter coupon code **`ALICE10`** (owned by Alice, 10% off `furniture` lines only). On submit the UI resolves the code to its UUID via `GET /coupons/ALICE10` and sends `couponId` to `POST /orders` (finding #1: the API contract takes a UUID, not a code).
3. Submit **Place order**. The confirmation renders the server-calculated snapshot: per-line `unit price / discount / VAT / line_total`, server-owned `subtotal`, order discount, VAT, and total — all computed from DB records, never from client input (REQ-15, INV-4). Delivery shows **Free** (REQ-23).
4. The order is created **pending** with `expiresAt` = creation + 10 minutes (REQ-25, INV-2); in-stock units were reserved atomically and `products.stock` decremented (REQ-09).

### Fixture data (seeded at API start, idempotent)

- Customers: `alice@example.com` (GB/GBP), `brendan@example.com` (IE/EUR), `sinead@example.com` (IE/GBP)
- Products: furniture (Oak Dining Chair, Walnut Desk) and electronics (Bluetooth Speaker, USB-C Hub with backorder allowed, Studio Lamp priced EUR-only)
- Coupons: `ALICE10` (10%, furniture, owned by Alice), `WELCOME5` (5%, no category, owned by Alice), `BRENDAN15` (15%, electronics, owned by Brendan), `OLDCODE` (expired, owned by Alice)

Useful negative paths to try: an unknown email → generic identity error (REQ-03); a coupon the customer does not own (`BRENDAN15` as Alice) → one generic coupon error with no reason revealed (REQ-12/13/14, INV-8); the EUR-only lamp in a GBP order → line rejected without conversion (REQ-06).

## Tests and checks

```bash
npm test              # all workspaces (server jest includes DB integration tests)
npm run check         # tsc + eslint + jest in shared, server, web
npm run lint          # eslint only
npm run check:ts      # TypeScript only

# Server test coverage (pricing logic etc.)
npm run test:coverage -w server
npm run test:coverage -w web
```

Integration tests (`server/src/features/checkout/api.spec.ts`) run against the Docker Postgres and cover the S1 I/O matrix: catalog (REQ-01), identity (REQ-02/03), country/currency (REQ-04/05/06), stock limits/reservation/backorder (REQ-07..11), coupons (REQ-12..17, INV-8), VAT (REQ-18/19), rounding (REQ-21/22), the pending snapshot with `expiresAt` (+10 min) (REQ-15/24/25, INV-2), server-owned totals (INV-4), and the buyer order view (`GET /orders/:id`).

## Engineering decisions recorded

- **Postgres-backed durable state, not an in-process queue** (epic AD-1): orders, lines, and stock reservations commit in one transaction; the ten-minute expiry is server-recorded (`expires_at`) and browser-independent (INV-2). S2 adds the worker that enforces it.
- **Pure pricing function**: `priceOrder(lines, coupon, vatRate)` (server/src/features/checkout/pricing.ts) has no I/O, so the REQ-16..22 edge cases are unit-tested separately from the transaction.
- **Stock reservation race guard**: `UPDATE products SET stock = stock - $qty WHERE id = $id AND stock >= $qty` — rowcount 0 means a concurrent checkout raced below our snapshot, the line is rejected and the transaction rolls back. Backordered units never decrement stock (REQ-11).
- **Simulated boundaries**: no payment/email/admin/refund logic exists in S1 by design; S1 creates only the pending order state those stories consume.

## Status

- S1 "Browse and place an order" — implemented (this tree)
- S2 "Pay or expire an order" — pending (consumes `GET /orders/:id` and the pending state)
- S3 "Manage orders and full refunds" — pending
