# ADR-0001: Full refund preserves the order status

## Decision

An admin-confirmed full refund updates only the payment row: `payments.status` becomes `refunded`. The order keeps its current status (`paid`, `processing`, or `completed`). No `order_status_history` row is written for a refund, because the order status does not change. The buyer sees the refund through `paymentStatus`, not through the order status.

## Context

The order state machine (`pending → paid → processing → completed`, `pending → expired`) is the workflow that admins and the expiry worker act on. A refund is a settlement event, not a workflow event: a refunded order that moved to `completed` stays completed. Retiring the order into a dedicated `refunded` status would break the admin transition map, the expiry guard (`WHERE status = 'pending'`), and the refund eligibility set, which all read `orders.status`.

## Why

The epic's invariant INV-11 states this directly ("the system shall preserve the order status and set the payment status to `Refunded`"), and REQ-51 repeats it. The refund path enforces it with one rowcount-guarded `UPDATE payments … WHERE id = $1 AND status = 'paid'` and never touches `orders` (only a status read for the response). Implemented in S3 ([plan](../../_bmad-output/epic-order-lifecycle-mvp/tickets/story-manage-orders-full-refunds-plan.md), commit `9b5484d`; the idempotency seam fix in `5c3d433` extended the rule to the payment repeat path). Verified by `refunds.spec.ts` end-to-end and the admin post-refund tests.

Governs: INV-11, REQ-50, REQ-51, REQ-52.
