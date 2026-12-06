---
title: 'Fix payment idempotency seam (S2↔S3)'
type: bugfix
ticket: ''
created: '2026-12-06'
status: built
baseline_revision: '9b5484d'
route: 'oneshot'
route_source: 'auto'
risk: 'medium'
review: 'none'
review_source: 'pinned'
lenses_ran: []
review_loop_iteration: 0
context:
  - '_bmad-output/epic-order-lifecycle-mvp/epic-order-lifecycle-mvp-retrospective.md'
  - '_bmad-output/epic-order-lifecycle-mvp/tickets/story-pay-or-expire-order-plan.md'
  - '_bmad-output/epic-order-lifecycle-mvp/tickets/story-manage-orders-full-refunds-plan.md'
---

<!-- oneshot route: Intent + tasks; frozen block, Boundaries, I/O matrix, Code Map and
     Review Triage sections are omitted per oneshot. Implementation Notes carries the
     reasoning that would otherwise sit in Design Notes. -->

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-32, INV-1, INV-3, INV-11 (retro finding A.1 / action item 1)

**Problem:** Повторний `POST /orders/:id/payments {outcome:'success'}` після S3-переходів повертає неправильний результат: для `processing`/`completed` — 409 «order has expired» (оманливо про оплачене замовлення); для refunded — 200 з hardcoded `status:'paid', paymentStatus:'paid'`, що суперечить GET /orders/:id. Ідемпотентний pre-check прив'язаний до `orders.status`, а не до платіжного рядка.

**Approach:** Ключувати ідемпотентність за платіжним рядком: у `payInTransaction` після блокування order-рядка перевіряти наявність payments-рядка `status IN ('paid','refunded')` — якщо є, повертати снапшот, зібраний з фактичного стану БД (order status як є, paymentStatus з рядка). Deadline-перевірка (INV-3) лишається тільки для unpaid-шляху.

</frozen-after-approval>

## Tasks

**Execution:**
- [x] `server/src/features/payments/service.ts` -- у `payInTransaction` замінити pre-check `order.status === 'paid'` на запит платіжного рядка `SELECT id, status FROM payments WHERE order_id=$1 AND status IN ('paid','refunded') FOR UPDATE`; при наявності — повертати snapshot з фактичним `order.status` і `paymentStatus` з рядка; видалити hardcoded `status:'paid'`/`paymentStatus:'paid'` у `snapshotFor` (параметризувати); deadline/pending-гілки лишаються тільки для unpaid-шляху -- REQ-32/INV-1/INV-3
- [x] `server/src/features/payments/api.spec.ts` + `server/src/features/payments/refunds.spec.ts` -- seam-тести: (1) repeat success після `paid→processing→completed` → 200, `status: processing/completed`, `paymentStatus: paid`, один payments-рядок; (2) repeat success після refund confirm → 200 з `paymentStatus: 'refunded'` і збереженим order status; (3) existing REQ-32/INV-3 тести лишаються зеленими -- ретро action item 1

**Acceptance Criteria:**
- REQ-32: WHEN payment completion повторюється після admin-транзишена (processing/completed), the system shall повернути існуючий success без запису другого платіжного рядка
- REQ-32/INV-11: WHEN payment completion повторюється після confirmed refund, the system shall повернути снапшот з `paymentStatus: 'refunded'` і незміненим order status
- INV-3: WHEN unpaid-замовлення прострочене, the system shall відхилити payment з 409 незалежно від outcome (як зараз)

## Implementation Notes

- Дефект підтверджений behavior check ретро (2026-12-06): repeat-pay на refunded повернув `{status:'paid', paymentStatus:'paid'}`; на processing — 409 «expired».
- `paidStatus()` (позатранзакційний, для failure-гілки) вже читає `IN ('paid','refunded')` — новий транзакційний pre-check узгоджується з ним. Існуючі тести REQ-32 (`returns the same success on repeat…`) и INV-3 (late payment) мають лишитися зеленими без змін — це регресійний маяк.
- `snapshotFor` після параметризації повертає `status: order.status` (це може бути processing/completed) — узгоджено з GET /orders/:id derivation. Delivery лишається 0.
- Семантика 409 для unpaid-processing-спроб залишається без змін (не в периметрі).
- Risk medium через темпераментний harness (per-connection schema isolation); усі зміни в одному файлі + spec-и.
- [2026-12-06, імплементація] Fresh-pay path потребував `{ ...order, status: 'paid' }` у виклику snapshotFor — параметризація зробила старий рядок order (status `pending`) видимим у відповіді; виявлено падінням існуючого S2-тесту (свідомо залишений регресійний маяк спрацював).
- [2026-12-06, рев'ю quick] Reviewer: 0 functional findings; 2 style-ноти. Застосовано: `rows[0]!` у refunds.spec.ts:296 (консистентність). Відхилено як не-дію: trusted cast `recordedPaymentStatus` у snapshotFor — захищений SQL-фільтром + DB CHECK; подальше розширення CHECK-ENUM і так вимагатиме свідомої зміни контракту.
- [2026-12-06, верифікація] 113/113 server тестів (включно з 2 новими seam-тестами), `npm run check` exit 0.

## Triage Log

- Review pass 1 (quick, 2026-12-06): counts 0 high / 0 medium / 2 low / 0 false / 0 maybe-false. Note 1 (`rows[0]!` у refunds.spec.ts) — patch, застосовано. Note 2 (trusted cast у service.ts:382) — reject as not-actionable: захищений SQL-фільтром `IN ('paid','refunded')` і DB CHECK; якби ENUM розширювався, зміна контракту і так свідома.
