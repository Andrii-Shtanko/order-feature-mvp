---
title: 'Close retro verification gaps (test-only)'
type: chore
ticket: ''
created: '2026-12-06'
status: built
baseline_revision: '5c3d433'
route: 'oneshot'
route_source: 'auto'
risk: 'low'
review: 'none'
review_source: 'pinned'
lenses_ran: []
review_loop_iteration: 0
context:
  - '_bmad-output/epic-order-lifecycle-mvp/epic-order-lifecycle-mvp-retrospective.md'
---

<!-- oneshot: test-only change; Intent + tasks. Ніяких змін у продакшн-коді. -->

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-40/41/48, INV-2/3/6/11, ретро-епіку epic-order-lifecycle-mvp findings A.2–A.5 (action item 2)

**Problem:** Чотири регресійні gaps, які верифікаційна лінза ретро знайшла між тікетами: (1) admin list/detail ніколи не ассертяться у refunded-стані; (2) expiry-tick не тікає на paid замовленні; (3) late payment з `outcome:'failure'` не тестований (INV-3 «regardless of outcome»); (4) notification tick після refund не фіксує «refunded замовлення все одно отримує confirmation email».

**Approach:** Лише нові тести в існуючих spec-файлах, без змін продакшн-коду: 2 тести в `admin/api.spec.ts` (post-refund list + detail), 1 тест у `worker.spec.ts` (expiry tick на paid), 1 тест у `payments/api.spec.ts` (late failure → 409), 1 тест у `worker.spec.ts` (notification tick після refund — delivered рівно один лист).

</frozen-after-approval>

## Tasks

**Execution:**
- [x] `server/src/features/admin/api.spec.ts` -- тест A: paid → refund-request → confirm → `GET /admin/orders` ассертить рядок `{status:'paid', paymentStatus:'refunded', refundRequested:true}`; тест B: після того ж confirm → `GET /admin/orders/:id` ассертить `refundRequested:true, paymentStatus:'refunded', paymentId` non-null, `status:'paid'`, history без admin-рядків -- ретро A.2
- [x] `server/src/worker.spec.ts` -- тест C: paid замовлення з backdated `expires_at` + expiry tick → tick 0, status лишається `paid`, немає history-рядка `to_status='expired'`, stock без змін -- ретро A.3 (INV-2)
- [x] `server/src/features/payments/api.spec.ts` -- тест D: backdated unpaid + `{outcome:'failure'}` → 409 з 'expired', 0 рядків payments -- ретро A.4 (INV-3)
- [x] `server/src/worker.spec.ts` -- тест E: pay → refund-request → admin confirm → notification tick → лист delivered рівно один раз (mailbox_messages 1 рядок, intent `delivered`) -- ретро A.5 (INV-6 семантика зафіксована)

**Acceptance Criteria:**
- REQ-40/48: WHEN admin list/detail запитуються після confirmed refund, the system shall показати `paymentStatus:'refunded'` + `refundRequested:true` (зафіксовано тестами A/B)
- INV-2: WHEN expiry tick біжить по paid замовленню за дедлайном, the system shall не змінювати його стан (тест C)
- INV-3: WHEN late payment приходить з failure outcome, the system shall відхилити 409 (тест D)
- INV-6: WHEN refund стався після queued intent, the system shall доставити confirmation email рівно один раз (тест E)
- Усі існуючі тести лишаються зеленими; `npm run check` exit 0

## Implementation Notes

- Тест E фіксує поточну семантику (refunded замовлення отримує лист — claim не фільтрується по payment status); якщо семантику колись змінено свідомо, тест змінюється тоді ж.
- Worker-тести використовують ManualClock; HTTP-тести — backdating даних (deadline-is-data), як склалися конвенції (ретро aggregate finding 12).
- Тест E потребує admin login + confirm у worker.spec.ts — копіюється 4-рядковий helper `login()` (задокументований дублікат; консолідація харнесів — окремий item 6 ретро, не тут).
- [2026-12-06, рев'ю quick] 3 findings: (1) medium — gap C піняв clock на hardcoded дату; leftover pending-замовлення з real-clock deadline спливало б глобальним tick'ом → time bomb. Замінено на clock = власний expires_at; (2) medium — gap E робив одиночний tick, який забирає найстаріший queued intent схеми (ordering-залежність) → замінено на drain-цикл; (3) low — helpers після тестів → перенесено до function declarations перед beforeAll.
- [2026-12-06, верифікація після фіксів] Глобальний tick у shared schema виявився ще небезпечнішим за оцінку рев'юера: спливання чужого order міняє і product stock — глобальні ассерти (tick count, stock) прибрані з gap C повністю; регресію пінає стан власного order (status + history). worker.spec 3× підряд зелений; 118/118 server, `npm run check` exit 0.
- [2026-12-06, triage] Finding 3 (near-circular paymentId assert, low) — відхилено: assert не vacuous (ловить випадіння 'refunded' з production predicate), незалежний oracle вимагав би DTO-змін поза периметром тестового PR.

## Triage Log

- Review pass 1 (quick, 2026-12-06): counts 0 high / 2 medium / 2 low / 0 false / 0 maybe-false. F1 (hardcoded clock) — patch, застосовано + поглиблено (глобальні ассерти прибрані). F2 (одиночний tick) — patch, застосовано (drain-цикл). F3 (near-circular assert, low) — відхилено з обґрунтуванням. Style-note (helpers) — patch, застосовано.
