# ADR-0004: Customer order counters are reserved schema, not wired

## Decision

`customers.completed_orders_count` and `customers.abandoned_orders_count` exist in the schema but no flow increments them — not checkout, not payment, not expiry, not refund, not admin transitions. REQ-53 ("a full refund preserves the counters") is enforced by tests asserting the counters are unchanged; since nothing ever changes them, the tests pin dead columns at zero.

## Context

The assessment's evaluation criteria include customer order counters in the data model, but no requirement in the PRD defines when they increment. The S1 build seeded them; no later story found a requirement to write them, and the retro's spec-to-implementation reconciliation (aggregate finding 2) confirmed the gap is in the spec, not the code.

## Why

Adding increment logic would be unspecified behavior: which events count as "completed" (admin transition? payment? delivery?) and which as "abandoned" (expiry only?) are product decisions the PRD does not make. Wiring them to a guess would create a claim the assessment cannot defend. The columns stay as reserved schema; a future story that defines the semantics can wire them without a migration. The refund path is explicitly forbidden from touching them (REQ-53), and that part is real, tested behavior.

Governs: REQ-53.
