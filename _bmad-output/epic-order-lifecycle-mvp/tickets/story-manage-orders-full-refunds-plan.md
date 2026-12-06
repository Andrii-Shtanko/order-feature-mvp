---
title: 'Manage orders and full refunds'
type: feature
ticket: '3'
created: '2026-12-06'
status: built
review: quick
review_source: pinned
baseline_revision: '9de3a80'
route: 'full'
route_source: 'auto'
risk: 'medium'
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context:
  - '_bmad-output/epic-order-lifecycle-mvp/tickets/story-manage-orders-full-refunds.md'
  - '_bmad-output/epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp.md'
  - '_bmad-output/epic-order-lifecycle-mvp/ux-epic-order-lifecycle-mvp/EXPERIENCE.md'
  - '_bmad-output/epic-order-lifecycle-mvp/ux-epic-order-lifecycle-mvp/DESIGN.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-40–REQ-56, INV-5, INV-9, INV-10, INV-11, OKR-1, OKR-2, OKR-3

**Problem:** Немає адмін-поверхні (login, список, деталі, транзишени) і механізму refund: buyer не може запросити full refund із confirmation-сесії, admin не може його підтвердити; README не documenting admin/refund journeys (REQ-54).

**Approach:** Додати demo-admin auth (bearer token), admin endpoints (list/detail/transitions), buyer refund-request + admin confirm (rowcount-guarded `UPDATE payments … WHERE status='paid'`, `refund_requested_at` flag), admin UI в наявній Phase-моделі App.tsx, refund-кнопку в buyer flow, README journeys. Усе state-зміни — server in-transaction.

## Boundaries & Constraints

**Always:** INV-5 (admin-транзишени лише для paid-замовлень, демо-креденшели обов'язкові), INV-9 (один refund-запит на замовлення; порядок `Paid/Processing/Completed` приймається, інший — reject), INV-10 (refund симулюється локально, без зовнішнього провайдера), INV-11 (refund зберігає order status, payment стає `Refunded`). Статус-зміни лише guarded UPDATE in-transaction + запис в `order_status_history` (actor `admin`). Тест-схеми — лише per-connection `PG_SEARCH_PATH` isolation (як в `payments/api.spec.ts`).

**Never:** Не змінювати `OrderSnapshotDto` (нові DTO для admin), не чіпати expiry worker, notification/mailbox поведінку (refund не створює intents/листів), не додавати інкремент `completed/abandoned_orders_count` (REQ-53 — лише assert unchanged), не вставляти другий success-платіж (частковий unique index), не додавати router-бібліотеку.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-42 | Admin login success | валідні demo-креденшели | `200 {token}` | — |
| REQ-42 | Admin login failure | невалідні/відсутні креденшели | `401` | generic error, без деталей |
| INV-5 | Admin call без token | будь-який `/admin/*` без валідного bearer | `401` | redirect на login в UI |
| REQ-40 | Admin orders list | `GET /admin/orders` | список: order + payment статуси | — |
| REQ-41 | Admin order detail | `GET /admin/orders/:id` | snapshot-поля + status history + refund-запит | 404 якщо немає |
| REQ-43 | Valid transition | `POST /admin/orders/:id/transitions {to:'processing'}` при `paid` | order → `processing`, history actor `admin` | — |
| REQ-44 | Unpaid processing | transition при `pending`/`expired` payment unpaid | reject | 409/422 |
| REQ-45 | Invalid/repeat transition | `completed`→`processing` або повтор | reject | 409 |
| REQ-47 | Refund request once | `POST /orders/:id/refund-request` при payment `paid`, перший раз | запит зареєстровано (`refund_requested_at`) | 409 при повторі (INV-9) |
| REQ-48 | Refund request order states | order `paid`/`processing`/`completed` | accept | 409 при `pending`/`expired` |
| REQ-49/50/51 | Admin confirm refund | `POST /admin/refunds/:paymentId/confirm` при paid-платежі із запитом | payment → `refunded`, order status без змін, `200` | 409 якщо не paid/немає запиту (INV-9/11) |
| REQ-52 | Repeat refund | confirm після `refunded` | reject | 409 |
| REQ-53 | Counters unchanged | після refund | `completed/abandoned_orders_count` не змінились | — |

</frozen-after-approval>

## Code Map

- `shared/src/index.ts` — DTO; додати admin/refund DTO, не чіпати snapshot
- `server/src/db/migrations/` — додати `0003_refunds.ts` (`refund_requested_at` на payments)
- `server/src/config.ts` — demo-креденшели admin
- `server/src/http/errors.ts` — додати `unauthorized` (формат `{error}` як інші)
- `server/src/features/orders/service.ts`+`routes.ts` — list/detail/transitions (detail включає history)
- `server/src/features/payments/service.ts`+`routes.ts` — refund-request + admin confirm (патерн FOR UPDATE + rowcount guard як у `pay`)
- `server/src/index.ts` — реєстрація нових роутів у `createApp()`
- `server/src/features/payments/api.spec.ts` — патерн тест-харнесу (schema isolation, `seed()`)
- `web/src/App.tsx` — Phase-машина: додати admin phases + header Admin link
- `web/src/features/orders/OrderReview.tsx` — «Request full refund» при `Paid` (sessionStorage-сесія)
- `web/src/format.ts` — кольори статусів уже є (`refunded`, `processing`)
- `README.md` — admin + refund journeys (REQ-54), лінк на arch deliverable (REQ-55)

## Tasks & Acceptance

**Execution:**
`- [x] `shared/src/index.ts` -- додати `AdminOrderListItemDto`, `AdminOrderDetailDto` (snapshot-поля + `history` + `refundRequested`), `TransitionDto` -- нові DTO без зміни snapshot
`- [x] `server/src/db/migrations/0003_refunds.ts` -- колонка `payments.refund_requested_at TIMESTAMPTZ` -- прапорець одного запиту (INV-9)
`- [x] `server/src/config.ts` + `server/src/http/errors.ts` -- demo-креденшели env; `unauthorized()` helper -- REQ-42
`- [x] `server/src/features/admin/auth.ts` (новий) -- `POST /admin/login` → opaque in-memory token; `requireAdmin` middleware bearer-перевірка -- REQ-42, INV-5
`- [x] `server/src/features/orders/service.ts` + `routes.ts` -- `GET /admin/orders`, `GET /admin/orders/:id` (+history), `POST /admin/orders/:id/transitions` (guarded UPDATE `WHERE status=очікуваний`, history actor `admin`) -- REQ-40/41/43/44/45
`- [x] `server/src/features/payments/service.ts` + `routes.ts` -- `POST /orders/:id/refund-request` (FOR UPDATE order; accept якщо payment `paid` і order `paid|processing|completed`; set `refund_requested_at`) та `POST /admin/refunds/:paymentId/confirm` (`UPDATE payments SET status='refunded' WHERE id AND status='paid'` rowcount-guard) -- REQ-47–52, INV-9–11
`- [x] `server/src/index.ts` -- зареєструвати нові роути -- єдина точка реєстрації
`- [x] `server/src/features/admin/api.spec.ts` + `server/src/features/payments/refunds.spec.ts` -- интеграційні тести I/O-матриці (login, transitions, refund request/confirm, repeat-reject, counters unchanged) -- REQ-42–53
`- [x] `web/src/api.ts` + `web/src/App.tsx` + нові `web/src/features/admin/` (Login, Orders, OrderDetail) -- admin UI у Phase-моделі, bearer у пам'яті, disabled-кнопки для невалідних транзишенів -- REQ-40–45, 49–52, UX State Patterns
`- [x] `web/src/features/orders/OrderReview.tsx` + `OrderConfirmation.tsx` -- кнопка «Request full refund» при payment `Paid` лише в сесії (sessionStorage), read-only після `Refunded` -- REQ-46–48, 52
`- [x] `web/src/features/admin/admin.test.tsx` + оновити `web/src/features/orders/OrderReview.test.tsx` -- unit-тести admin-флоу та refund-кнопки -- REQ-42/47/52 UI
`- [x] `README.md` -- admin journey (login → list → detail → transitions), refund journey (buyer request → admin confirm), coverage-команди -- REQ-54, REQ-56

**Acceptance Criteria:**
- REQ-54: WHEN рев'юер проходить README, shall завершити buyer, admin, expiry, notification і refund journeys локально
- REQ-55: WHEN рев'юер відкриває arch deliverable (лінк у README), shall бачити компоненти, інфраструктуру, відповідальності та data flows
- REQ-56: WHEN рев'юер запускає задокументовані test-команди, suite shall показати результати та фактичне покриття без мінімального порогу

## Implementation Notes

- Реалізовано за Code Map; жодних змін у `<frozen-after-approval>` (окрім цього append-only розділу). Не комітилося.
- **Файли:** shared/src/index.ts (4 нові DTO); server: migrations/0003_refunds.ts (новий), migrate-cli.ts, test-migrate.ts (реєстрація 0003), config.ts (adminUsername/adminPassword, env ADMIN_USERNAME/ADMIN_PASSWORD, дефолти `admin`/`admin-demo`), http/errors.ts (`unauthorized()`), features/admin/{auth,routes}.ts (нові), features/orders/{service,routes}.ts (listForAdmin/getForAdmin/transition + admin-роути), features/payments/{service,routes}.ts (requestRefund/confirmRefund + роути), index.ts (реєстрація), features/admin/api.spec.ts (новий, 19 тестів), features/payments/refunds.spec.ts (новий, 9 тестів); web: api.ts (admin/refund клієнт + AuthError), App.tsx (admin phases), features/admin/{AdminLogin,AdminOrderDetail,AdminOrders,admin.test.tsx} (нові), features/orders/OrderReview.tsx (refund-кнопка) + OrderReview.test.tsx (+5 тестів), OrderConfirmation.tsx (refunded read-only); README.md (admin/refund journeys, coverage-команди, arch-лінк), shared/contract.yaml (S3 seams).
- Рішення: переходи — карта `{paid→processing, processing→completed}` на боці сервісу; guarded UPDATE з `WHERE status=$from` у транзакції, history actor `admin`; невідомий `to` → 409, не-статус → 400. Refund request: FOR UPDATE на order і payment, `refund_requested_at` як єдиний маркер (INV-9); refunded-платіж також відхиляє повторний request. Confirm: rowcount-guard `UPDATE payments … WHERE status='paid'`, order status не змінюється (INV-11).
- Рішення (UI): admin bearer лише в пам'яті (перезавантаження → login, INV-5); AuthError (401) повертає на login-фазу без router-бібліотеки. Refund-кнопка в OrderReview лише коли `sessionStorage.orderId === snapshot.id` і `paymentStatus === 'paid'`; після request — read-only note; `paymentStatus === 'refunded'` → read-only note.
- Сюрприз: у refunds.spec перший варіант «no new intents» рахував інти по всій тест-схемі (6 рядків з попередніх тестів того ж файлу) — звужено до `WHERE payment_id = $1` (по 1 інту на платіж). Іншого роду сюрпризів немає; S1/S2 suites не зламались (111 server + 37 web тестів зелені).
- Прикріплена міграція 0003 до dev-DB (`npm run migrate`) — dev-оточення готове до README-walkthrough. Контейнери/сервери не запускались (Postgres вже працював).
- Verification: `npm test -w server` (7 suites / 111 tests), `npm test -w web` (5 suites / 37 tests), `npm run check` — все зелені; coverage без порогів: `npm run test:coverage -w server` / `-w web`.
- Review pass 1 (4 фікси): `getForAdminWithClient` тепер читає реальні `payment_id`/`refund_requested` у тому ж client-scoped SELECT (панель refund-confirm не втрачається після transition); expired-тест у refunds.spec виставляє `status='expired'` прямо (worker не тікає) + asserts нічого не записано; REQ-45 тест має явний `expect(firstInvalid.status).toBe(409)`; casts у api.spec замінено на `AdminOrderListItemDto` (зайвий імпорт прибрано — lint). Finding 5 (constant-time credentials) — deferred. Після фіксів: server 111 green, `npm run check` exit 0.

## Plan Change Log

## Review Triage Log

### Pass 1 (quick lens, 2026-12-06)

Counts: 0 high / 1 medium / 3 low / 0 false / 0 maybe-false (5 findings, усі вербіфіковані independently — підтверджені).

| # | Finding | Verdict | Route | Evidence / Action |
|---|---------|---------|-------|-------------------|
| 1 | `getForAdminWithClient` (orders/service.ts:300-301) повертає `refundRequested: false, paymentId: null` після transition — UI втрачає refund-confirm панель (App.tsx:177-178 замінює state відповіддю) | medium | patch | Підтверджено читанням service.ts:295-302 та App.tsx. DB-стан коректний (INV-9/11), але DTO хибний. Fix: у client-scoped detail читати paymentId/refund_requested_at так само, як `getForAdmin` |
| 2 | Тест «expired order» (refunds.spec.ts:172-182) не створює expired-стан: worker не запускається, order лишається `pending`, 409 спрацьовує з pending-гілки — REQ-48 expired-рядок непокритий | medium | patch | Підтверджено: spec не імпортує worker, order.status='pending'. Fix: прямо виставити `status='expired'` в UPDATE і додати assert |
| 3 | REQ-45 тест (admin/api.spec.ts:263-271) не ассертить перший invalid-виклик `paid→completed` — не розрізняє «rejected» і «accepted потім repeat-rejected» | low | patch | Підтверджено читанням spec. Fix: явний `expect(firstInvalid.status).toBe(409)` |
| 4 | List-тест кастить рядки до `AdminOrderDetailDto` замість `AdminOrderListItemDto` (api.spec.ts:151) — type-only | low | patch | Підтверджено. Fix: замінити тип у cast |
| 5 | Демо-креденшели порівнюються не в constant-time (admin/auth.ts:36) | low | defer | Підтверджено, але для demo-MVP з публічними креденшелами в README — negligible; не дефект матриці/intent |

## Design Notes

- Refund = один guarded UPDATE наявного paid-рядка (частковий unique index унеможливлює другий success). Rowcount 1 → success; 0 → 409. Order status не торкаємося (INV-11) — buyer-views побачать `Refunded` через derive `paymentStatus` у snapshot.
- Сесія REQ-46/47: серверної session-моделі немає; scoping = UI (кнопка лише при `sessionStorage.orderId === order.id` у тій самій вкладці), сервер перевіряє eligibility (payment paid, порядок статусів, один запит). Документувати як MVP-caveat у README.
- Admin token: криптовипадковий, in-memory Map у процесі API (MVP, один інстанс у docker-compose).
- Транзишени: карта валідних переходів `{paid→processing, processing→completed}`; guarded `UPDATE orders SET status=$to WHERE id AND status=$from` + history в одній транзакції.
- Тест-схеми: нові spec-файли копіюють harness `payments/api.spec.ts` (PG_SEARCH_PATH + runMigrationsInSchema + seed), ManualClock для детермінізму.

## Verification

**Commands:**
- `npm test -w server -- --runTestsByPath src/features/admin/api.spec.ts src/features/payments/refunds.spec.ts` -- expected: усі нові тести зелені
- `npm test -w web` -- expected: admin + refund UI тести зелені
- `npm run check` -- expected: TS + lint + тести всіх workspace зелені
- `npx jest --coverage -w server` -- expected: coverage-звіт для README (REQ-56)
