# ADR-0002: Session scoping is UI-level; the server enforces eligibility

## Decision

The buyer-facing surfaces (order view, payment, refund request) are scoped by knowledge of the order UUID, enforced in the UI through `sessionStorage`: the confirmation and the refund affordance render only in the browser session that submitted the checkout. The server does not model buyer sessions; it enforces the business rules — payment idempotency, the expiry deadline, one refund request per order, refund eligibility — on every call. `contract.yaml` describes the buyer order view as session-scoped; this ADR records what that means in this MVP.

## Context

REQ-46 ("confirmation only in the submitting browser session") and REQ-47 ("one full-refund request from the confirmation session") were planned as UI-level scoping in the S3 design notes, with the server holding no session state. A server-side session would mean issued tokens, a store, and expiry management for a local, single-user assessment demo.

## Why

The assessment runs locally against seeded fixtures; the UUID never crosses users in practice. The rules that protect data (INV-1, INV-3, INV-9) are all server-enforced, so no invariant depends on the UI scoping. This is a consciously accepted MVP caveat, documented in the README's "Demo security perimeter" section and in deferred-work (commit `bd58d19`). A production build would bind the order to a signed session token at `POST /orders` and verify it in the buyer routes.

Governs: REQ-46, REQ-47.
