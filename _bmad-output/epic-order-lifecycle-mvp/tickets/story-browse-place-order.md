---
id: 1
type: story
title: "Browse and place an order"
parent: "epic-order-lifecycle-mvp"
covers: ["REQ-01", "REQ-02", "REQ-03", "REQ-04", "REQ-05", "REQ-06", "REQ-07", "REQ-08", "REQ-09", "REQ-10", "REQ-11", "REQ-12", "REQ-13", "REQ-14", "REQ-15", "REQ-16", "REQ-17", "REQ-18", "REQ-19", "REQ-20", "REQ-21", "REQ-22", "REQ-23"]
okrs: ["OKR-1", "OKR-3"]
invariants: ["INV-4", "INV-8"]
context:
  - "_bmad-output/epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp.md"
  - "_bmad-output/epic-order-lifecycle-mvp/ux-epic-order-lifecycle-mvp/EXPERIENCE.md"
  - "_bmad-output/epic-order-lifecycle-mvp/ux-epic-order-lifecycle-mvp/DESIGN.md"
after: []
refined: true
hitl: false
risk: medium
---

# Browse and place an order

## Description

A buyer browses the catalog and completes guest checkout; the server calculates prices, coupon discount, and VAT from trusted records and creates a pending order snapshot with stock reserved. This story also scaffolds the monorepo (`server/`, `web/`, shared snapshot types) and emits the `contract.yaml` the arch companion defers to first-story scaffolding.

## Requirements

<!-- Flat atomic EARS clauses citing verbatim parent REQ-NN IDs. -->

- **REQ-01 — Browse products:** The Order System shall show active product names, descriptions, categories, stock availability, and explicit GBP/EUR prices.
- **REQ-02 — Existing customer:** WHEN a buyer submits a checkout email, the Order System shall match it to an existing customer.
- **REQ-03 — Reject unknown customer:** IF no customer matches the checkout email, THEN the Order System shall return a generic identity error.
- **REQ-04 — Default country and currency:** WHEN checkout starts, the Order System shall prefill customer delivery country and currency as editable order values.
- **REQ-05 — GB/IE destinations:** IF a buyer selects a destination outside GB or IE, THEN the Order System shall reject the order.
- **REQ-06 — Explicit currency price:** IF a product lacks a price in the selected currency, THEN the Order System shall reject the line without currency conversion.
- **REQ-07 — Invalid stock data:** IF a product stock value is missing, malformed, or negative, THEN the Order System shall reject the line with a data error.
- **REQ-08 — Enforce stock limit:** IF out-of-stock selling is disabled and requested quantity exceeds stock, THEN the Order System shall reject the line.
- **REQ-09 — Reserve available stock:** WHEN the Order System accepts in-stock quantity, it shall reserve those units atomically.
- **REQ-10 — Permit backorder:** WHEN out-of-stock selling is enabled and requested quantity exceeds stock, the Order System shall accept the excess as a backorder.
- **REQ-11 — Keep stock non-negative:** WHEN the Order System accepts a backorder, it shall keep recorded stock at zero or greater.
- **REQ-12 — Validate coupon ownership:** WHEN a buyer applies a coupon, the Order System shall verify customer ownership and unexpired status.
- **REQ-13 — One coupon:** IF a buyer applies more than one coupon, THEN the Order System shall reject additional coupons.
- **REQ-14 — Reject coupon with no matching lines:** IF a coupon matches no order line, THEN the Order System shall return a generic coupon error.
- **REQ-15 — Calculate totals on server:** WHEN the buyer reviews checkout, the Order System shall calculate prices, discount, VAT, and totals from trusted records.
- **REQ-16 — Discount matching lines:** WHEN a category coupon applies to mixed-category lines, the Order System shall discount only matching lines.
- **REQ-17 — Unrestricted coupon category:** WHEN a coupon has no category, the Order System shall apply it to every line.
- **REQ-18 — GB VAT default:** WHEN delivery country is GB, the Order System shall apply the 20-percent assessment VAT rate to taxable amounts.
- **REQ-19 — IE VAT default:** WHEN delivery country is IE, the Order System shall apply the 23-percent assessment VAT rate to taxable amounts.
- **REQ-20 — Reject invalid VAT rate:** IF a delivery-country VAT rate is missing or invalid, THEN the Order System shall reject checkout without applying zero VAT.
- **REQ-21 — Line rounding:** WHEN the Order System calculates line discount or VAT, it shall round each amount to two decimal places using half-up rounding.
- **REQ-22 — Sum rounded lines:** WHEN the Order System calculates an order total, it shall sum rounded line totals without re-rounding the aggregate.
- **REQ-23 — Free delivery:** The Order System shall set the MVP delivery charge to zero.

## Invariants & Boundaries

- Binding invariants: `INV-4` (server-owned totals), `INV-8` (customer coupon ownership).
- Must not change: expiry, payment, notification, admin, and refund behavior — none exists yet; this story creates only the pending-order state they consume.
- Shared seam: the Order Snapshot DTO and order/payment status enums are defined once in the shared module before other stories start (arch, Story seam contracts).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01 | Catalog view | Active products with names, categories, stock, GBP/EUR prices | Automated test / UI |
| REQ-03 | Unknown email at checkout | Generic identity error, no enumeration | Negative test |
| REQ-05 | Destination outside GB/IE | Order rejected | Negative test |
| REQ-06 | Line without price in currency | Line rejected, no conversion | Negative test |
| REQ-08 | Quantity over stock, no backorder selling | Line rejected | Negative test |
| REQ-09/11 | In-stock qty and backorder | Stock reserved atomically; recorded stock never negative | Automated test |
| REQ-12/13/14 | Unowned / duplicate / non-matching coupon | Coupon rejected with generic error | Negative tests |
| REQ-16/17 | Category coupon on mixed lines; category-less coupon | Discount on matching lines only; applied to every line | Automated test |
| REQ-18/19 | GB and IE delivery | 20% and 23% VAT on taxable amounts | Automated test |
| REQ-20 | Missing/invalid VAT rate | Checkout rejected, no zero VAT | Negative test |
| REQ-21/22 | Mixed lines with discount and VAT | Half-up 2-dp per line; total sums rounded lines | Automated test |

Verify: A reviewer follows the README, browses the catalog, checks out as a fixture customer with an owned coupon in GB/GBP, and the created pending order shows server-calculated lines, discount, VAT, and total.

## References

- parent — _bmad-output/epic-order-lifecycle-mvp/epic-order-lifecycle-mvp.md, section Invariants
- prd — _bmad-output/epic-order-lifecycle-mvp/prd-epic-order-lifecycle-mvp/prd-epic-order-lifecycle-mvp.md, section Requirements
- architecture — _bmad-output/epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp.md (seam contracts, data schema, Stack)

## Notes

- Assumption: Story Coverage Matrix is canonical — each REQ has one owning story (PRD Open questions).
