---
title: 'Store product prices in integer minor units'
type: feature
ticket: ''
created: '2026-12-07'
status: built
baseline_revision: '6f20bd6'
route: full
route_source: auto
risk: high
review: quick
review_source: auto
lenses_ran: []
review_loop_iteration: 0
context:
  - '_bmad-output/epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp.md'
  - 'shared/contract.yaml'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-01, REQ-06, REQ-07, REQ-15, REQ-21, REQ-22; INV-4; OKR-1, OKR-3

**Problem:** The assessment stores product prices in integer minor units (`gbpMinor`/`eurMinor`), while this repo keeps decimal major units (e.g. `79.99`) end to end — a documented data-model departure.

**Approach:** Store `products.prices` JSONB values as integer minor units and do checkout money arithmetic in integers, converting to the existing two-decimal major-unit DTO/snapshot/UI amounts only at the boundary. Catalog API output and visible UI amounts stay unchanged.

**Always:** INV-4 — all amounts are server-calculated from trusted records. REQ-21/22 rounding semantics are preserved (half-up per line, totals sum rounded lines). Catalog DTO, order snapshot DTO shapes, and UI display format are unchanged.

**Never:** Do not convert `order_lines` historical snapshots (they stay `NUMERIC(12,2)` major units); do not change product names/keys, coupon semantics, VAT rates, or any order/payment/expiry/refund behavior; do not silently round, drop, or normalize invalid legacy price data during migration; do not introduce currency conversion.

</frozen-after-approval>

## Code Map

- `server/src/db/seed.ts` -- fixture products with major-unit `prices` (`{"GBP": 79.99, ...}`); switch to integer minor units (`7999`).
- `server/src/db/migrations/0001_init.ts` -- defines `products.prices` JSONB; do NOT edit (already applied). New migration `0005_product_prices_minor_units` converts existing rows; register in `migrate-cli.ts` and `test-migrate.ts`.
- `server/src/features/checkout/service.ts:115-164` -- line resolution reads `product.prices[currency]` as major-unit number; must scale `/100` to feed the existing pricing engine.
- `server/src/features/checkout/pricing.ts` -- pure engine works in major units; keep its math but feed it unitPrice `/100`; snapshot stays major units.
- `server/src/features/catalog/service.ts` -- reads `prices` straight through; must convert minor->major (`/100`) for the unchanged `ProductDto`.
- `shared/src/index.ts` -- `ProductDto.prices` doc comment updates (values remain major units in DTO).
- `server/src/features/checkout/api.spec.ts` -- DB-backed suites assert catalog prices (`GBP: 79.99`) and checkout totals; must keep passing unchanged (proves DTO stability) plus new migration/conversion cases.
- `web/src` -- NO changes: DTO already major units; `formatMoney` unaffected.

## Implementation Notes

- Migration 0005 validated and applied against the running Postgres: fixture rows now read `{"GBP": 7999, "EUR": 9250}` etc. Validator probe with an invalid 3-decimal price (`79.999`) aborted with the explicit error as designed; probe row removed afterwards.
- One test fixture updated (`Penny Stool` in checkout/api.spec.ts): it inserted a major-unit `{"GBP": 0.01}` directly — under minor-unit storage that reads as £0.0001, so the line was rejected. The fixture now stores the new form `{"GBP": 1}`; no assertions changed.
- `web/` untouched: catalog API output stayed major-unit, proven by the untouched integration assertions (`79.99`, `£109.20`) passing on migrated data.
- Quick review pass 1 findings and their fixes:
  1. Required migration tests were missing — added `server/src/db/migrations/0005_product_prices_minor_units.spec.ts` (real Postgres, isolated schema): conversion, explicit abort + rollback on 3-decimal / JSON-null / negative prices, and the up/down round trip for non-GBP/EUR keys.
  2. JSON null slipped the validator (`jsonb_each_text` yields SQL NULL, not `'null'`) — added `kv.value IS NULL` branch; probe confirmed null now aborts with the explicit error.
  3. The up/down `ELSE` branch crashed on non-numeric values under non-GBP/EUR keys — it now passes the original JSON value through untouched (`to_jsonb(kv.value)`), probed with `{"zz": "note"}`.
  4. `::int` overflow aborted with an implicit error — cast changed to `::bigint`; large-but-valid prices (e.g. 5e9) convert correctly within validator bounds.
  5. Seed-before-migrate ordering could double-scale prices on a fresh DB. Accepted for this MVP (README documents migrate-first, and the dev flow is unchanged from before); recorded as a known caveat rather than adding migration auto-run to the API.
- Verification nuance: node-pg-migrate executes collected statements after `up()` returns, so the spec's shim awaits every statement promise inside a real transaction (BEGIN/COMMIT/ROLLBACK) before asserting rollback.

## Tasks & Acceptance

**Execution:**
- [ ] `server/src/db/migrations/0005_product_prices_minor_units.ts` (new) + register in both runners -- convert valid major-unit values to integers; fail transaction on invalid data (non-numeric, negative, >2 fractional digits, non-integer after scaling); down divides by 100.
- [ ] `server/src/db/seed.ts` -- fixture prices become integer minor units.
- [ ] `server/src/features/checkout/service.ts` -- scale stored minor-unit price to major-unit `unitPrice` before pricing; reject non-integer/negative stored prices as a line data error (REQ-06/07 style).
- [ ] `server/src/features/catalog/service.ts` -- convert stored minor units to major-unit DTO values; skip/omit invalid values.
- [ ] `shared/src/index.ts` + `shared/contract.yaml` -- document minor-unit storage with major-unit DTO boundary.
- [ ] Tests: migration conversion + invalid-data rollback; catalog conversion keeps API output identical; checkout totals identical for same products; unit tests for the scaling helper.

**Acceptance Criteria:**
- REQ-01: WHEN the reviewer opens the catalog, the API and UI shall show the same GBP/EUR prices as before the change.
- REQ-06/07: WHEN a stored price is not a valid non-negative integer minor-unit value, the system shall reject the checkout line with a data error.
- INV-4: WHEN checkout prices a line, the system shall derive unit price from the stored integer minor units and keep all DTO amounts in the existing two-decimal major-unit form.
- REQ-15/21/22: WHEN a coupon and VAT apply, the system shall produce the same per-line discount, VAT, and totals as the current engine (half-up per line, summed rounded lines).

## Design Notes

- Storage keeps keys `GBP`/`EUR`; only values change: `{"GBP": 79.99}` -> `{"GBP": 7999}`. DTO keeps major units, so `web/` needs zero changes.
- Scaling helper (pure, unit-tested): `minorUnitsToMajor(n) = n / 100` with an integer guard; used by catalog + checkout.
- Migration scales in SQL (`ROUND(value * 100)` after validating `value = ROUND(value, 2)`), inside the existing per-migration transaction; invalid data aborts with an explicit error.
- Existing DB-backed suites assert `79.99` in API output — they must stay untouched and green, proving boundary stability.

## Verification

**Commands:**
- `npm run check:ts -w shared && npm run check:ts -w server` -- types pass.
- `npm run lint` -- lint passes.
- `npm run test -w server -- --runInBand src/features/checkout src/features/catalog` -- pricing + DB-backed checkout/catalog suites green.
- `npm run migrate -w server` (against the running Postgres) -- expected: `Applied migration 0005_product_prices_minor_units.`
- `npm run test -w web -- --runInBand` -- web suites green (no web changes expected).
- Full server suite: all tests pass.
