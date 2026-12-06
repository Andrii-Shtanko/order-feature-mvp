---
title: "Order Lifecycle MVP"
type: epic
parent: ""
template: prd-epic
label: "Epic PRD"
version: 1.2.0
description: "One capability's requirements, with or without a parent PRD: journeys, EARS requirements, rules, measures."
not_for: "An initiative needing an outcome and epic map (`prd`); a prototype (`prototype-plan`); a single story (`bmad-agent-po`); regulated requirements (`srs`)."
agents: [bmad-agent-pm]
facilitation_order: [context, invariants, journeys-and-flows, rules-edge-cases-and-failure-modes, requirements, instrumentation, seams, product-specifics, changes-to-the-parent, chunky-story-slice-map, open-questions]
guidance: /Users/a.shtanko/Projects/order-feature-mvp/.claude/skills/bmod-method/doc-templates/guidance-method.md
rubric: /Users/a.shtanko/Projects/order-feature-mvp/.claude/skills/bmod-method/doc-templates/rubric-planning.md
lint: uv run "{project-root}/_bmad/method/scripts/spec_lint.py" "{doc}"
status: draft
created: "2026-12-05"
updated: "2026-12-05"
sources:
  - ../../epic-order-lifecycle-mvp.md
  - ../../initiative-order-feature-mvp/initiative-order-feature-mvp.md
  - /Users/a.shtanko/Projects/order-feature-mvp/Fena — Full-Stack Engineering Assessment.pdf
companions: []
view: offer
mode: step-by-step
---

# Order Lifecycle MVP — Epic PRD

## Table of Contents
<!-- open -->

## Context

**Purpose and reader.** Deliver a working local order lifecycle for the Fena assessment. Buyers place and pay for orders; administrators review, process, and confirm full-refund requests. The assessment reviewer uses the README, browser flows, architecture materials, and automated tests to evaluate the MVP.

**Success evidence.** One end-to-end browser workflow, production-oriented architecture and readiness notes, and meaningful test evidence are all required. The reviewer must be able to clone the repo, follow README with Node.js/npm and Docker, open `localhost`, and run tests plus a coverage report.

**Source and altitude.** This is a standalone Epic derived from the accepted Initiative PRD and Fena assessment. It owns buyer checkout, payment and expiry, admin order management, and full refunds. Customer/product management, real payment/email providers, partial refunds, and deployment/cloud provisioning are out of scope.

**Known acceptance risks to resolve here or in its architecture companion:** IE VAT 23% is an assessment default, not production tax advice; architecture must make payment/job updates safe across concurrent requests and restarts; expiry must be testable without waiting ten real minutes.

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

## Journeys and flows

**Buyer order and payment.** The buyer browses the existing catalog, enters an existing customer's email, chooses delivery country and currency, selects products/quantities, applies an eligible coupon, reviews the server-calculated total, and creates an order. The buyer can then simulate payment success or failure. Success immediately confirms the order; an asynchronous email with order details appears in the local test mailbox. Failure leaves the order pending and allows retry until the ten-minute deadline. An unpaid order expires automatically, independent of browser activity.

**Buyer full refund.** From the current browser session's confirmation page, the buyer requests one full refund for any successfully paid order, including while its order status is `Paid`, `Processing`, or `Completed`. The buyer does not get an order-history or email-lookup screen. The order-confirmation email contains order details only; it does not send refund updates.

**Administrator.** After demo login, the administrator lists orders and opens details to review current order and payment status. The administrator moves paid orders through `Paid → Processing → Completed`. The administrator confirms eligible full-refund requests with a local simulation; the system preserves order status and changes payment status to `Refunded`.

## Rules, edge cases and failure modes

- **Available stock:** `inStock` must be a non-negative integer. Reject missing, malformed, or negative stock data; never treat invalid stock as zero or use it to allow a backorder. If out-of-stock selling is disabled, reject requested quantity above available stock. Reserve accepted stock atomically.
- **Backorders:** If out-of-stock selling is enabled and quantity exceeds stock, reserve the available portion atomically; mark only the excess as backorder. Never record negative stock.
- **Expiry and backorder:** Track reserved units separately from backordered units. On expiry, release only reserved units and preserve the backordered quantity in order history.
- **Stock lifecycle:** On order creation, reserve available stock. On successful payment, convert the reservation to a stock decrement. At expiry, mark the order `Expired` and reject payment even if a worker is delayed. Release its reservation exactly once. A full refund does not restock items.
- **Pricing:** Use server-owned prices and totals. Prices exclude VAT. Apply eligible coupon discount before country VAT. Round each line discount and tax to two decimal places using half-up rounding; sum rounded line totals. Delivery charge is zero.
- **VAT configuration failure:** If a country VAT rate is missing or invalid, reject checkout; do not apply zero VAT or accept client-provided tax.
- **Country/currency:** Customer values are editable defaults for each order. Country determines VAT; currency selects the product price. Accept any GB/IE × GBP/EUR combination when an explicit product price exists. Reject missing prices without conversion or fallback.
- **Coupons:** Accept one coupon only when it belongs to the matched customer, is unexpired, and applies to at least one line. A category coupon applies only to matching lines; `null` applies to all lines. Reject an ineligible coupon without revealing customer-private data.
- **Payment and expiry race:** Expiry is order creation time plus ten minutes. Payment recorded strictly before expiry wins; at or after expiry the order is expired and payment is rejected. Failed payment stays pending and may be retried before expiry.
- **Idempotency and concurrency:** Repeated payment/refund requests and duplicate worker jobs must not duplicate successful payment/refund or stock movements. Concurrent order creation must not over-reserve available stock.
- **Email processing:** Successful payment must not wait for email generation/delivery. The background system automatically retries temporary delivery failures until the confirmation appears in the local mailbox; retries must not alter payment/order state or lose notification intent. Application restarts must preserve payment and queued notification work.
- **Refunds:** A successfully paid order may have one full-refund request in any order status, including `Paid` before processing starts. Admin confirms locally. The confirmation simulation always succeeds. After confirmation, preserve order status and set only payment status to `Refunded`; no `Refunded` order-status transition exists. Reject repeats. Partial refunds, admin rejection, and restocking are excluded.
- **Customer counters:** Full refunds do not change `completedOrdersCount` or `abandonedOrdersCount`.

## Requirements

- **REQ-01 — Browse products:** The Order System shall show active product names, descriptions, categories, stock availability, and explicit GBP/EUR prices. *(Interpretation clarified 2026-12-06: the requirement mandates explicit per-currency prices being available and truthful, not a simultaneous display of both GBP and EUR figures. The UI shows the price in the order's currency (`orderCurrency`) as primary; showing the second currency alongside is optional/reference — a product decision, not a requirement.)*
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

## Instrumentation

All OKRs are assessed locally during the final assessment review; the MVP does not add production telemetry or SLAs.

| OKR | Evidence source | Read point | What the evidence verifies |
|---|---|---|---|
| **OKR-1 — Working assessment flow** | README walkthrough and local browser | Final assessment review | Buyer checkout/payment/expiry/refund paths and administrator order/refund actions work. |
| **OKR-2 — Defensible engineering** | Architecture diagram, decision notes, limitations, production-readiness notes | Final assessment review | Components, responsibilities, data flows, production scaling, and implemented/simulated/future boundaries are explained. |
| **OKR-3 — Verifiable quality** | README test commands and generated automated-test/coverage report | Final assessment review | Critical behavior has automated evidence; report records actual coverage without a minimum threshold. |

## Seams

| Other side / owner | Information or action exchanged | If unavailable |
|---|---|---|
| Buyer browser | Browse catalog, submit checkout/payment/refund requests, receive confirmation | Order state remains server-owned; retry safely or show a recoverable error. |
| Existing customer/product/coupon records (fixture data; no management here) | Read customer by email, product prices/stock/categories, and customer coupons | Reject checkout with a generic, non-enumerating error; never trust client totals. |
| Durable local store and background worker | Order/payment/refund state, expiry, stock reservation, notification intent | Preserve committed state and queued work across restart; worker resumes/retries. |
| Payment Simulator | Return simulated payment/refund success or payment failure; refund confirmation always succeeds in MVP | No external provider is called; failures must not corrupt order/payment state. |
| Local Mailbox | Receive order-confirmation email after successful payment | Retry temporary delivery failure; never delay or undo payment. |

No external API integration is required. Production component boundaries, shared state, scaling, and infrastructure are defined in the architecture companion.

## Product specifics


- UX/UI is out of this PRD. Before story slicing, hand off to Sally in a fresh session for this UI-bearing Epic to settle buyer/admin screen flows, states, accessibility needs, currency presentation, and supporting mockups. No prior UX system or artifacts exist.

## Changes to the parent
<!-- settled out: this is a standalone epic without a parent initiative contract -->

## Chunky story slice map
<!-- open -->

**Story map — user-approved S1–S3 order:**

| Story | Vertical outcome | Journey beats | Depends on | Capabilities | Owned requirements | Invariants | OKRs |
|---|---|---|---|---|---|---|---|
| **S1 — Browse and place an order** | Buyer completes guest checkout with server-calculated prices, coupon, VAT, and stock handling. | Browse → choose country/currency → review lines/discount/VAT/total → create order. | None. | CAP-1 | REQ-01–REQ-23 | INV-4, INV-8 | OKR-1, OKR-3 |
| **S2 — Pay or expire an order** | Buyer simulates successful/failed payment, gets immediate confirmation, email retries asynchronously, and unpaid order expires independently. | Pending order → payment attempt → Paid or Expired; local mailbox confirmation. | S1 order creation. | CAP-2 | REQ-24–REQ-39 | INV-1–INV-3, INV-6–INV-7 | OKR-1, OKR-2, OKR-3 |
| **S3 — Manage orders and full refunds** | Admin reviews/processes paid orders; buyer requests a full refund in-session and admin confirms locally. | Admin list/detail → `Paid → Processing → Completed`; eligible refund request → payment `Refunded`. | S2 payment/order states. | CAP-3, CAP-4 | REQ-40–REQ-56 | INV-5, INV-9–INV-11 | OKR-1, OKR-3 |

Integrated checks, retry/recovery, README-backed setup, and coverage reporting belong in these vertical stories; no separate infrastructure/setup story is proposed. S2 additionally verifies the S1 stock reservation racing with S2 expiry (REQ-08, REQ-09, REQ-27); the requirements remain owned once as listed.

## Open questions
<!-- open -->

- **Assumption:** Story Coverage Matrix is canonical: each REQ has one owning story. S2 verifies the S1 stock-reservation/REQ-27 expiry race.
- **OQ-1 — Expiry test clock:** How will tests reproduce the ten-minute expiry without waiting in real time? Owner: architecture/test design. Needed before expiry implementation.
- **OQ-2 — Atomic payment and notification intent:** What persistence/queue contract guarantees that a restart cannot separate successful payment from queued email intent? Owner: architecture. Needed before payment/worker implementation.
- **OQ-3 — Mailbox retry deduplication:** What delivery/idempotency rule prevents duplicate mailbox messages while retrying after temporary errors? Owner: architecture. Needed before notification worker implementation.
