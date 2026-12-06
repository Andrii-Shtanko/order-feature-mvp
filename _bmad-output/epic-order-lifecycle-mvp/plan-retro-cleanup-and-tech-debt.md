---
title: 'Retro cleanup fixes + tech debt (items 4-6)'
type: chore
ticket: ''
created: '2026-12-06'
status: built
baseline_revision: 'f143768'
route: 'full'
route_source: 'auto'
risk: 'medium'
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context:
  - '_bmad-output/epic-order-lifecycle-mvp/epic-order-lifecycle-mvp-retrospective.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** ретро-епіку epic-order-lifecycle-mvp — action items 4, 5, 6 (findings A.7/A.8, B.9–B.17, C.18–C.21)

**Problem:** Ретро залишила три невичерпані items: (4) demo-периметр (unauth `/mailbox`, UUID-scoping) не зафіксований як свідоме рішення; (5) вісім малих дефектів: env-валідація, notification catch без логу, TTL admin-сесій, qty-ліміт, `err.name` замість instanceof, refundRequested відсутній у buyer snapshot (reload показує кнопку знову), prefill перезаписує вручну обраний country/currency, React keys колізують при дублікатах продуктів; (6) тех-борг: StatusPill дублюється ×4, App.tsx — god component, snapshot-mapping ×3, тест-харнес ×4.

**Approach:** Item 4 — запис у deferred-work.md (рішення ухвалене користувачем: прийняти як задокументований MVP-caveat). Items 5–6 — код: вісім точкових фіксів + консолідація (StatusPill-компонент, useAdminSession hook + винесення admin-фаз, спільний mapOrderSnapshot, спільний інтеграційний test-harness). Усі зміни behavior-preserving, крім трьох свідомих покращень: TTL на сесіях, лог у catch, dirty-flag на prefill.

</frozen-after-approval>

## Boundaries & Constraints

**Always:** Behavior-preserving рефакторинги: ті самі DTO-відповіді для існуючих полів (нове поле `refundRequested` на buyer snapshot — тільки додавання), ті самі статус-коди, ті самі повідомлення. Кожен фікс покривається/не ламає існуючі тести; 118/118 мають лишитися зеленими.

**Never:** Не змінювати OrderSnapshotDto existing-поля (тільки нове опціональне-для-споживачів поле); не міняти семантику seam-ів (idempotency, refund, transitions); не вводити router-бібліотеку; не консолідувати harness цінною зміною поведінки тестів — ті самі fixture-и і ті самі schema-isolation гарантії.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| B.9 | TTL admin-сесії | токен старший за 24h | 401 на всіх admin-запитах | resetAdminSessions у тестах |
| B.11 | ORDER_EXPIRY_MINUTES=0/negative/WORKER_POLL_INTERVAL_MS<=0 у env | невалідні значення | fallback на дефолти | warn-лог при старті |
| B.12 | qty = 2^31 | валідний продукт | 422 замість 500 | unprocessable |
| B.16 | email prefill після ручної зміни country | debounce вогонь | ручний вибір збережено | — |
| A.7 | GET /mailbox | без auth | як і раніше — повний список (зафіксовано README + deferred-work) | — |

## Code Map

- `server/src/config.ts` -- positiveIntFromEnv + warn -- B.11
- `server/src/features/notifications/service.ts` -- catch з console.error -- B.10
- `server/src/features/admin/auth.ts` -- TTL 24h на перевірку токена + evict -- B.9
- `server/src/features/checkout/validate.ts` -- qty <= 999 (розумна demo-межа; INTEGER-safe) -- B.12
- `server/src/features/checkout/service.ts` -- instanceof VatRateError -- B.14
- `server/src/features/checkout/service.ts` (checkout і payment create) + `orders/service.ts` (getOrder, getForAdmin, getForAdminWithClient) + `payments/service.ts` (snapshotFor) -- спільний mapOrderSnapshot у `server/src/features/shared/order-snapshot.ts` (новий) -- C.19
- `shared/src/index.ts` -- `refundRequested: boolean` на OrderSnapshotDto -- B.15
- `server/src/features/orders/service.ts` -- getOrder: JOIN + refund_requested_at → refundRequested у buyer snapshot -- B.15
- `web/src/api.ts` -- типи оновлюються автоматично (shared)
- `web/src/features/checkout/CheckoutForm.tsx` -- dirty-ref у selects -- B.16
- `web/src/format.tsx` (новий компонент у format.ts? — окремий файл `web/src/components/StatusPill.tsx`) -- StatusPill({label, kind}) -- C.21
- `web/src/features/orders/OrderReview.tsx`, `OrderConfirmation.tsx`, `admin/AdminOrders.tsx`, `admin/AdminOrderDetail.tsx` -- заміна pill-розмітки на StatusPill; key=`${productId}-${index}` -- B.17, C.21
- `web/src/App.tsx` -- `useAdminSession()` hook (token + AuthError reset) у `web/src/features/admin/useAdminSession.ts` (новий) + `<ErrorBanner>` локальний компонент; admin-фази лишаються в App (повний винос — поза периметром, зменшує ризик) -- C.20
- `server/src/testing/harness.ts` (новий) -- createIntegrationHarness({schemaPrefix}) → {schema, seedRefs, pool helpers, adminLogin, paymentIdOf} -- C.18
- 4 spec-файли -- перехід на harness (механічний, ті самі fixture-и) -- C.18
- `README.md` -- розділ "Demo security perimeter" (unauth /mailbox, UUID-scoping, in-memory admin tokens) -- item 4
- `_bmad-output/epic-order-lifecycle-mvp/deferred-work.md` -- запис item 4 (прийнятий caveat) -- item 4

## Tasks & Acceptance

**Execution:**
- [x] `server/src/config.ts` -- positiveIntFromEnv + console.warn при fallback -- B.11
- [x] `server/src/features/notifications/service.ts` -- catch: console.error з intent id -- B.10
- [x] `server/src/features/admin/auth.ts` -- SESSION_TTL_MS=24h; isAdminTokenValid перевіряє createdAt і evict-ить прострочені -- B.9
- [x] `server/src/features/checkout/validate.ts` -- qty <= 999 → інакше unprocessable -- B.12
- [x] `server/src/features/checkout/service.ts` -- instanceof VatRateError -- B.14
- [x] `shared/src/index.ts` + `server/src/features/orders/service.ts` -- refundRequested у buyer snapshot (JOIN refund_requested_at) -- B.15
- [x] `web/src/features/checkout/CheckoutForm.tsx` -- dirty-ref у country/currency onChange; prefill пропускає dirty -- B.16
- [x] `web/src/components/StatusPill.tsx` (новий) + 4 споживачі -- C.21; key=`${productId}-${index}` у 3 файлах -- B.17
- [x] `web/src/features/admin/useAdminSession.ts` (новий) + App.tsx -- hook замість 4 копій AuthError-fallback; ErrorBanner замість 3 копій JSX -- C.20
- [x] `server/src/features/shared/order-snapshot.ts` (новий) + 3 сервіси -- спільний mapOrderSnapshot -- C.19
- [x] `server/src/testing/harness.ts` (новий) + 4 spec-и -- спільний harness -- C.18
- [x] `README.md` + `deferred-work.md` -- demo-perimeter розділ + запис -- item 4
- [x] Тести: unit на TTL (admin/auth), qty-ліміт (validate), prefill-dirty (CheckoutForm), StatusPill render; seam-и не змінюються

**Acceptance Criteria:**
- B.9: WHEN admin-токен старший за TTL, the system shall відповісти 401 на всі admin-seam-и
- B.11: WHEN ORDER_EXPIRY_MINUTES або WORKER_POLL_INTERVAL_MS містить 0/негативне/не-число, the system shall використати дефолт і залогувати warn
- B.12: WHEN qty > 999, the system shall відповісти 422, а не 500
- B.14: WHEN VatRateError виникає, the system shall відповісти 422 (instanceof, незалежно від мінифікації)
- B.15: WHEN buyer отримує snapshot після refund-request, the system shall повернути `refundRequested:true` (кнопка після reload не рендериться)
- B.16: WHEN користувач змінив country вручну і prefill повертається, the system shall не перезаписувати вибір
- B.17: WHEN замовлення містить 2 позиції одного продукту, the system shall рендерити обидва рядки (унікальні keys)
- Item 4: WHEN рев'юер читає README і deferred-work, shall бачити зафіксований demo-периметр
- 118+ існуючих тестів зелені; `npm run check` exit 0

## Implementation Notes

- Усі item-5 фікси виконані по одному файлу: positiveIntFromEnv+warn (`server/src/config.ts`; PORT/ORDER_EXPIRY_MINUTES/WORKER_POLL_INTERVAL_MS), catch+console.error з intent id (`notifications/service.ts` — intent id зчитується через локальну змінну `currentIntentId`, бо `row` не видно в catch), SESSION_TTL_MS 24h + evict в `isAdminTokenValid` (`admin/auth.ts`; resetAdminSessions не чіпано), qty<=999 → 422 (`checkout/validate.ts`), instanceof VatRateError (`checkout/service.ts`, клас імпортовано з ./pricing).
- B.15: `refundRequested: boolean` додано на OrderSnapshotDto (shared/src/index.ts). Buyer snapshot у `orders/service.ts getOrder` тепер читає `(p.refund_requested_at IS NOT NULL)` з того самого LEFT JOIN; getForAdmin/getForAdminWithClient мають власні поля (перевірено) — не змінювано; `payments/service.ts snapshotFor` додав окремий SELECT refund-прапорця з payments-рядка; checkout повертає `refundRequested: false` (нове замовлення не може мати refund).
- C.19: мапер — `server/src/features/shared/order-snapshot.ts`: `mapOrderSnapshot` (ядро: DTO-лінії + опційний totals-override) + `mapOrderSnapshotFromDb` (order row + сирі line rows + mapOrderLineDbRows). checkout підсовує totals від pricing-движка (priced.subtotal/... — вони використовують round2, а не `Number((x).toFixed(2))`; числова поведінка ідентична, бо обидва half-up 2dp). orders/getOrder, orders/getForAdminWithClient, payments/snapshotFor — на mapOrderSnapshotFromDb; статуси передаються параметрами (checkout: status 'pending'/'pending').
- C.18: harness — `server/src/testing/harness.ts`: `createIntegrationHarness({schemaPrefix?, defaultLines?})` → {schema, refs (getter), pool (=getPool), buyerEmail, checkoutPayload, createPendingOrder, createPaidOrder, adminLogin, paymentIdOf, teardown}. Той самий per-connection search_path патерн (PG_SEARCH_PATH env + pool options `-c search_path=`), runMigrationsInSchema + seed у setup; DROP SCHEMA CASCADE + delete env + closePool у teardown. Міграція 4 spec-ів механічна; worker.spec.ts не чіпано (окрім моку console.error у flaky-transport тесті — новий B.10-лог ламав чистий вивід).
- Fixture-відмінності збережено: checkout spec — oak-chair payload + adminPool()/refs() обгортки над harness; admin/payments — дефолтні bt-speaker×2; refunds — bt-speaker×1 через власний checkoutPayload + локальні createPendingOrder/createPaidOrder (fixture-параметризація замість глобального defaultLines, щоб не ховати відмінність у harness).
- C.21: `web/src/components/StatusPill.tsx` ({label, status}, STATUS_COLORS з format.ts, той самий className-шейп і fallback 'bg-surface-raised text-text-secondary'); замінено pill-розмітку в OrderReview/OrderConfirmation/AdminOrders/AdminOrderDetail. Unique keys `${productId}-${index}` в OrderReview, OrderConfirmation, AdminOrderDetail (AdminOrders — tr за order.id, не змінювано).
- C.20: `useAdminSession.ts` ({adminToken, setAdminToken, handleAdminError}) — hook тримає токен і reset на AuthError; усі 4 admin-обробники в App.tsx викликають handleAdminError і самі ставлять фазу 'admin-login' (того самого повідомлення, та сама поведінка). ErrorBanner (`web/src/components/ErrorBanner.tsx`) замінює 3 однакові JSX-блоки (2× admin, 1× catalog loadError). Admin-фази лишаються в App.tsx.
- B.16: dirty-режим — `selectsDirtyRef` у CheckoutForm; country/currency onChange ставлять його, prefill (.then після debounce 400мс) пропускає setCountry/setCurrency коли ref true; debounce не змінено.
- Нові тести: `server/src/features/admin/auth.test.ts` (3 тести: fresh valid / TTL expiry+evict через jest.spyOn(Date,'now') / невідомі+malformed headers), qty>999 у validate.test.ts (включно з 2^31 і межовим 999), `web/src/features/checkout/CheckoutForm.test.tsx` (2 тести, fake timers + advanceTimers у userEvent), `web/src/components/StatusPill.test.tsx` (5 тестів).
- Документація: README «Demo security perimeter» (unauth /mailbox, UUID-scoping, in-memory admin tokens з 24h TTL) + прийнятий caveat у deferred-work.md у форматі існуючих записів, source_plan → цей план.
- Верифікація: npm test -w server — 122 green (118 існуючих + 4 нових), npm test -w web — 44 green (37 + 7 нових), npm run check — exit 0. сюрприз: новий console.error у notifications з'явився у виводі flaky-transport тесту worker.spec — заглушено точковим jest.spyOn(console,'error') лише на час першого tick.

## Plan Change Log

## Review Triage Log

### Review pass 1 (quick, 2026-12-06)

Counts: 1 major / 0 high / 4 minor / 1 nit / 0 false / 0 maybe-false. Усі вербіфіковані independently.

| # | Finding | Verdict | Route | Evidence / Action |
|---|---------|---------|-------|-------------------|
| 1 | B.15 мертвий у UI: OrderReview не читає `snapshot.refundRequested` — reload-баг, ціль фікса, не виправлений | major | patch | Підтверджено (grep + читання OrderReview.tsx:57,275,291). Виправлено: `refundRequested = refundRequestedLocal \|\| snapshot.refundRequested === true`; новий web-тест «snapshot з refundRequested:true ховає кнопку» |
| 2 | `refundRequested` required, план обіцяв optional | low | reject (accepted deviation) | Усі in-repo конструктори оновлені; out-of-repo споживачів нема (assessment); optional ускладнив би всіх читачів (`?? false`) |
| 3 | TTL через raw Date.now() — AD-2 divergence лишається | low | reject (accepted divergence) | auth.ts не має Clock-залежності; додавання DI тягне middleware-фабрику; AD-2 стосується доменних expiry-рішень; тест пінає час через jest.spyOn(Date,'now') |
| 4 | config warn на кожен loadConfig (пер-login), план казав «при старті» | minor | patch | Виправлено: warn тільки коли змінна присутня але невалідна; відсутня/порожня — тихий fallback |
| 5 | Оманливий коментар у refunds.spec.ts про defaultLines | minor | patch | Коментар переписано (фактично local checkoutPayload) |
| 6 | console.error spy у worker.spec може витекти при throw | nit | patch | try/finally навколо tick() |

## Design Notes

- TTL 24h — довше за будь-яку demo-сесію, але кінцеве; resetAdminSessions і надалі чистить для тестів.
- qty-межа 999: demo-каталог має стоки ≤ 40; 999 достатньо від найбільшого INTEGER overflow, не ламає жоден існуючий тест.
- mapOrderSnapshot: одна функція, 3 виклики; кожен сервіс передає свій row-тип через generic або явну адаптацію полів (unit_price string → number зберігається в мапері).
- harness: не змінює тести семантично — ті самі per-connection search_path, ті самі schema name патерн, ті самі fixture refs; просто прибирає ~180 рядків дублювання.
- App.tsx: hook прибирає дублікати AuthError-fallback (4×) і error-banner JSX (3×), але admin-фази лишаються в App — повний винос в окремий компонент зробимо, якщо hook не знизить складність достатньо (перевіряється в реалізації).

## Verification

**Commands:**
- `npm test -w server -- --runTestsByPath src/features/admin/api.spec.ts src/features/payments/refunds.spec.ts src/features/payments/api.spec.ts src/features/checkout/api.spec.ts src/worker.spec.ts` -- expected: green
- `npm test -w web` -- expected: green
- `npm run check` -- expected: exit 0
