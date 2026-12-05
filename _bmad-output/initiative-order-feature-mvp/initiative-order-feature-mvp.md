---
title: "Order Feature MVP"
type: initiative
status: in-progress
template: prd
label: "Initiative PRD"
version: 1.5.0
description: "Outcomes, guardrails and the epic map for work with several capabilities."
not_for: "Multi-initiative programs (`prd-program`); one capability's detailed requirements (`prd-epic`); deciding whether to build (`opportunity`) or writing down why (`brief`); a hobby project, or an idea to try before committing (`prototype-plan`); a regulated or contracted baseline (`srs`); what a business requires when the builder is a separate party (`brd`)."
agents: [bmad-agent-pm]
facilitation_order: [problem-and-users, journeys, scope-and-non-goals, okrs, invariants, shared-nouns-and-seams, capabilities-matrix, epic-map, deferred-decisions-and-risks]
guidance: /Users/a.shtanko/Projects/order-feature-mvp/.claude/skills/bmod-method/doc-templates/guidance-method.md
rubric: /Users/a.shtanko/Projects/order-feature-mvp/.claude/skills/bmod-method/doc-templates/rubric-planning.md
forbid_id_prefixes: [FR, REQ]
lint: uv run "{project-root}/_bmad/method/scripts/spec_lint.py" "{doc}"
status: in-progress
created: "2026-12-05"
updated: "2026-12-05"
sources:
  - /Users/a.shtanko/Projects/order-feature-mvp/Fena — Full-Stack Engineering Assessment.pdf
  - /Users/a.shtanko/Projects/order-feature-mvp/README.md
view: offer
mode: freeform
---

# Order Feature MVP

## Table of Contents

- [Problem and users](#problem-and-users)
- [OKRs](#okrs)
- [Scope and non-goals](#scope-and-non-goals)
- [Invariants](#invariants)
- [Shared nouns and seams](#shared-nouns-and-seams)
- [Journeys](#journeys)
- [Capabilities Matrix](#capabilities-matrix)
- [Epic map](#epic-map)
- [Deferred decisions and risks](#deferred-decisions-and-risks)

## Problem and users

**Purpose.** Deliver the Fena full-stack engineering assessment as a working local MVP, with a defensible production-oriented architecture and meaningful automated tests. The assessment owner confirmed all three outcomes are required: a working scenario, architecture, and tests.

**Users and reader.** The product serves buyers placing orders and administrators managing paid orders and refund requests. The assessment evaluator must be able to run the project, inspect its architecture and trade-offs, and verify behavior and test evidence.

## Journeys

**Buyer journey.** The buyer browses existing products and identifies themself with the email of an existing customer. They review and submit an order for delivery to Great Britain or Ireland with an eligible coupon, then complete a simulated payment. Successful payment immediately confirms the order. The system queues an order-details email asynchronously; email failure does not undo payment or lose a notification after a temporary failure. The buyer can request a full refund for a successfully paid order from the current confirmation session. An unpaid order expires ten minutes after creation, regardless of browser activity.

**Administrator journey.** The administrator reviews order lists, payment/order statuses, and details. The administrator processes paid orders and confirms requested full refunds using a local simulation.

## Scope and non-goals

**In scope:** the buyer/admin order lifecycle, locally simulated full refunds of successfully paid orders, and assessment evidence. Required deliverables include source code, clone-to-browser setup instructions, an architecture diagram with component responsibilities and data flows, documented technical decisions and limitations, automated tests with actual coverage reported, production-readiness notes, and a concise AI-assisted-development report. Include representative prompts or interaction excerpts where useful; do not include sensitive information.

**Explicitly out of scope:** customer management, product management, real payment or email-provider integrations, partial refunds, deployment, hosting, and cloud-infrastructure provisioning. MVP delivery is free; do not add a delivery fee.

**Full refund flow, confirmed by the user:** a buyer may request one full refund for any successfully paid order, including orders in `Paid`, `Processing`, or `Completed`. The buyer submits the request from the current confirmation session; an administrator confirms it using a local simulation. After confirmation, preserve the order status and set payment status to `Refunded`. The MVP has no admin rejection action, partial refunds, or restocking of returned items.

**AI-assisted-development report:** summarize how AI tools supported analysis, planning, implementation, and review; include representative prompts or interaction excerpts where useful and omit sensitive information.

**Technical constraints from the assessment:** use a Node.js/TypeScript backend and a React frontend. Use synthetic customer, product, and coupon fixtures for the local reviewer; do not require imported private records.

**MVP tax assumptions, confirmed by the user:** catalog prices exclude VAT. Use 20% for GB and 23% for IE for the assessment; these are not production tax determinations. [GOV.UK](https://www.gov.uk/vat-rates) confirms 20% for GB. Verify the IE rate, product exceptions, and legal calculation rules before real-world use; Revenue.ie could not be reached during this session.

**Assessment execution environment, confirmed by the user:** require Node.js/npm and Docker. The README must take the reviewer from a fresh clone through local dependencies and sample data to `localhost`, and document test and coverage-report commands.

## OKRs

**Outcome.** The assessment is complete only when the buyer/admin workflow works end to end, the architecture and production-readiness choices are clearly explained, and automated tests provide evidence for important behavior. None of these three dimensions substitutes for another.

**Assessment evidence.** At the final assessment review, evaluate the results locally using the README, application, architecture artifacts, and automated test report. This is a delivery acceptance check, not a production telemetry or SLA measure.

**Test evidence, confirmed by the user:** publish the actual test-coverage percentage/report and ensure meaningful coverage of critical behavior; do not impose an arbitrary numeric minimum.

| ID | Key result and evidence | Passable | Good | Excellent | Evidence source and read point |
|---|---|---|---|---|---|
| **OKR-1 — Working assessment flow** | Buyer and admin journeys run end-to-end in the local browser via README steps. | Buyer can create/pay an order; admin can inspect and process that paid order. | Expiry, refund, and email behavior are reproducible locally. | Reviewer repeats success, failure, expiry, and email scenarios; verifies successful refund, duplicate refund rejection, and ineligible refund rejection. | README and local browser scenarios; read during final assessment review. |
| **OKR-2 — Defensible engineering** | Architecture explains local execution, background work, and multi-instance production design. | Diagram, decisions, limitations, and production-readiness steps are documented. | Design addresses concurrency, transient failures, idempotency, and worker scaling. | Diagram shows components, responsibilities, and data flows; docs separate implemented, simulated, and production-introduced components. | Architecture diagram and written decisions/readiness notes; read during final assessment review. |
| **OKR-3 — Verifiable quality** | Tests evidence important behavior; actual coverage is reported. | Critical pricing, order, payment, expiry, refund, admin, and notification paths have tests and a report. | Tests cover persistence, duplicate work, retries, and recovery, including successful, duplicate, and ineligible refund requests. | README enables repeatable checks and the report identifies untested limitations. | README test commands and generated test/coverage report; run and read during final assessment review. |

All three outcomes are required: a working flow, an explained architecture, and test evidence.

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

## Shared nouns and seams


**Shared nouns.**

| Noun | Initiative-level meaning | Record owner |
|---|---|---|
| Customer | Existing buyer record identified by email; customer management is outside this initiative. | Existing customer data |
| Product | Existing item with category, stock rule, and prices in GBP/EUR minor units; product management is outside this initiative. | Existing product data |
| Coupon | Existing customer-eligible percentage discount, optionally limited to a product category. | Existing customer coupon data |
| Order | Customer snapshot of selected products, quantities, country, currency, coupon, tax, total, refund request, and lifecycle. | Order capability |
| Confirmation notification | Asynchronous email with order details after successful payment; failure does not reverse payment and retry must not silently drop the message. | Background processing |
| Payment | Simulated outcome associated with an order; repeated completion cannot duplicate success; a full refund changes payment status to `Refunded` without changing the order status. | Payment capability |
| Background job | Durable scheduled expiry or retryable post-payment notification work; processing is independent of browser activity. | Order capability |
| Administrator | Reviewer-facing actor who can inspect orders and manage processing only after successful payment. | Local demo authentication |

**Seams.** The initiative reads customer, product, price, and coupon data but does not manage it; assessment fixtures provide synthetic local records. The local browser communicates with the application; scheduled expiry and post-payment notification retries must not depend on browser activity. Temporary application restarts or component failures must not lose successful payments or queued notification intent. There are no required external payment or email integrations. Production architecture and infrastructure boundaries belong to the child epic's architecture contract.

## Capabilities Matrix

| ID | Capability | Owning Epic(s) | OKRs moved |
|---|---|---|---|
| **CAP-1 — Browse and place an order** | Buyer selects products and submits a server-priced order for an existing customer with supported destination, currency, stock, and coupon rules. | E01 — Order lifecycle MVP | OKR-1, OKR-3 |
| **CAP-2 — Complete or expire payment** | Buyer completes simulated payment and receives immediate confirmation; unpaid orders expire independently; confirmation email retries asynchronously. | E01 — Order lifecycle MVP | OKR-1, OKR-2, OKR-3 |
| **CAP-3 — Review and manage orders** | Reviewer signs into the local demo admin, inspects orders and payment/order states, and processes paid orders. | E01 — Order lifecycle MVP | OKR-1, OKR-2, OKR-3 |
| **CAP-4 — Request and confirm a full refund** | Buyer requests a full refund for a successfully paid order; admin confirms it with a local simulation. Partial refunds are excluded. | E01 — Order lifecycle MVP | OKR-1, OKR-3 |

## Epic map

### E01: Order lifecycle MVP

- Owns CAP-1, CAP-2, CAP-3, and CAP-4.
- Delivers the buyer checkout, payment/refund, expiry, and admin-review journey locally.
- Done when the reviewer starts a fresh clone from the README, completes buyer/admin/payment/refund flows, runs tests and coverage, and inspects the architecture, readiness, and AI-use report.
- Moves OKR-1, OKR-2, and OKR-3.
- Depends on synthetic customer, product, and coupon fixtures; no upstream management system.

**Saved for this epic:**

- **Tax:** Use 20% for GB and 23% for IE on VAT-exclusive prices. Verify rates and tax treatment before real-world use.
- **Coupons:** Accept one customer-owned, unexpired coupon. A category coupon discounts matching net lines; `null` applies to all lines. Reject expired, foreign, or unmatched coupons.
- **Rounding:** Apply discounts before VAT. Round each line's discount and VAT to two decimal places using half-up rounding; sum rounded line totals.
- **Order country/currency:** Use customer values as editable defaults. Support all GB/IE × GBP/EUR pairs only when prices exist. Snapshot selections; do not modify customer records. Delivery is free.
- **Expiry and payment:** Expire unpaid orders ten minutes after creation. Payment recorded before expiry succeeds; payment at or after expiry fails. A failed payment leaves the order pending, displays an error, and can be retried before expiry.
- **Stock:** Reserve available units atomically. Permit backorders only when product policy allows. Do not record negative stock. Release reservations once on expiry.
- **Guest privacy:** Use existing customer email without buyer registration. Do not reveal lookup results or offer buyer history. Show order confirmation and refund request only in the submitting browser session.
- **Full refunds:** Permit one full-refund request for a successfully paid order in any order status. Admin confirms by local simulation. Preserve order status and set payment status to `Refunded`. Reject another request for that payment; partial refunds and restocking are out of scope.
- **Admin processing:** Use documented local demo credentials. Paid orders transition `Paid → Processing → Completed`; reject repeated or invalid transitions.
- **Email:** Retry confirmation emails in a local mailbox. Email work must not delay or undo payment.
- **Reviewer setup:** Require Node.js/npm and Docker; document clone-to-browser and test steps in README.

## Deferred decisions and risks

| ID | Decision or risk | Owner / resolution point |
|---|---|---|
| OQ-1 | Define test time advancement for expiry without waiting ten minutes. | Order Epic; normal operation remains ten minutes. |
| R-1 | Browser timers cannot satisfy autonomous order expiry. | Architecture uses durable background processing and tests browser-independent behavior. |
| R-2 | Duplicate payment or job delivery can cause duplicate effects. | Epic/architecture define idempotent transitions and test repeated requests/jobs. |
| R-3 | Tax defaults may not represent current legal rates or every product. | Mark as non-production assumptions; verify before real-world use. |
| R-4 | README or local setup may fail on a clean checkout. | Validate clone-to-browser steps and tests from a clean environment. |
| R-5 | Demo credentials are unsuitable for production. | Restrict them to local development; define production authentication separately.
