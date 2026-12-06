---
epic: epic-order-lifecycle-mvp
verdict: accepted-with-open-items
accepted: false
---

# Retrospective — Order lifecycle MVP

## Epic summary

**Epic:** [epic-order-lifecycle-mvp.md](epic-order-lifecycle-mvp.md) — Order lifecycle MVP (Fena full-stack assessment). Derived from the Order Feature MVP initiative; companions: PRD, architecture, UX spine.

**Tickets (build order, усі finished):**

| # | Тікет | Статус | План |
|---|-------|--------|------|
| 1 | Browse and place an order | done | [story-browse-place-order-plan.md](tickets/story-browse-place-order-plan.md) (baseline `a874ca8`) |
| 2 | Pay or expire an order | done | [story-pay-or-expire-order-plan.md](tickets/story-pay-or-expire-order-plan.md) (baseline `d512553`) |
| 3 | Manage orders and full refunds | done | [story-manage-orders-full-refunds-plan.md](tickets/story-manage-orders-full-refunds-plan.md) (baseline `9de3a80`) |

`pending_tickets` порожній — усі три тікети `done`; unfinished-тикетів нема. Epic file `status: in-progress` (закриття епіку — за Sofia/bmad-agent-po, поза цим ретро).

**Evidence inventory:**
- Epic-wide diff range: `a874ca8..9b5484d`, 4 коміти, 0 merge, 92 файли (+~11k net; з них package-lock ~9.9k). Код: server ~2.9k, web ~2.0k, shared ~0.4k, тести ~1.9k рядків.
- Per-plan diff ranges: S1 `a874ca8..d512553`, S2 `d512553..9de3a80`, S3 `9de3a80..9b5484d`.
- `tickets.py trace`: `dangling_covers: []`, `covers_drift: []`, `missing_context: []`. `plan_coverage`: plan 3 має `missing_ids: [REQ-50, REQ-51]` — у frozen Traces записано як `REQ-40–REQ-56` (range), тоді як trace очікує явний перелік; обидва REQ покриті I/O-матрицею та тестами (rowcount-guarded confirm → `refunded`, order status preserved). Форматний артефакт, не дефект покриття.
- `unmapped_okrs: [OKR-1, OKR-2, OKR-3]` — OKR покриті через `claimed_by_stories` (1,2,3 → OKR-1/3; 2,3 → OKR-2). Враховується в Acceptance.
- Run folders: нема (epic вівся через bmad-build). Previous retro: нема. Session logs як артефакти: нема; evidence — плани (Implementation Notes) і коміти.

## Findings

### A. Between-story seams (aggregate + lenses; основні)

1. **[HIGH] Повторний успішний платіж після S3-транзишена або refund'у повертає неправильний снапшот** — idempotent pre-check у `payInTransaction` прив'язаний до `order.status === 'paid'` (server/src/features/payments/service.ts:137), тож для `processing`/`completed` замовлення падає в `order.status !== 'pending'` → 409 з текстом "order has expired" (оманлива відповідь про оплачене замовлення, порушує семантику REQ-32); для refunded — повертає 200 з hardcoded `status:'paid', paymentStatus:'paid'` (snapshotFor, payments/service.ts:363-372), що суперечить GET /orders/:id ('refunded'). **Підтверджено behavior check** (curl, 2026-12-06): `repeat-pay: {status: paid, paymentStatus: paid}` на refunded замовленні. Fix: ключувати idempotency за платіжним рядком (як `paidStatus()`), а снапшот брати з фактичного рядка payments.
2. **[MEDIUM] GET /admin/orders/:id і list ніколи не ассертяться в refunded-стані** (verification-gap): admin/api.spec.ts тестує detail/list лише до refund; post-refund ассерти б'ють buyer view, не admin query path (orders/service.ts:156-187). Регресія в admin-сабквері (випадіння `'refunded'` з join) не впала б жодним тестом.
3. **[MEDIUM] Немає тесту expiry-tick на вже оплаченому замовленні** (verification-gap): worker.spec.ts тікає лише pending; регресія, що розширює guard до `IN ('pending','paid')`, зафарбувала б paid замовлення в Expired при зеленому suites.
4. **[MEDIUM] Late payment з `outcome:'failure'` не протестований** (verification-gap): 409 незалежно від outcome (INV-3) закритий assertPayable у failure-гілці, але тест існує лише для success; падіння assertPayable повернуло б 422 з retry-порадою — без failing тесту.
5. **[MEDIUM] Notification tick на refunded-платежі не покритий** (verification-gap): жоден spec не перетинає worker і refund; семантика «refunded замовлення все одно отримує confirmation email» не зафіксована в жодному напрямку.
6. **[MEDIUM] S1-харнес `checkout/api.spec.ts:43` досі використовує `ALTER DATABASE … SET search_path`** — патерн, який S2/S3 спеки свідомо полишили як небезпечний для паралельних jest workers (adversarial + aggregate); aborted run лишає dev-БД прикованою до дропнутої схеми. Це той самий клас проблеми, що задокументований у deferred-work.md.
7. **[MEDIUM] `/api/mailbox` віддає всі mailbox_messages без auth і scoping** (adversarial + aggregate; **підтверджено behavior check**: GET /mailbox без токена повертає список). Для demo-MVP прийнятно, але це єдиний read-seam без scoping — потребує свідомого рішення (прийняти/задокументувати).
8. **[MEDIUM] REQ-46 session scoping не існує на сервері**: GET /orders/:id, POST payments, POST refund-request — лише володіння UUID як credential (adversarial; contract.yaml деферив на S2/S3, але жодна історія не доставила). Перетинається з Plan-дизайном S3 (UI-рівень scoping задокументований як MVP-caveat) — тому не дефект плану, але contract-текст і код розійшлися.

### B. Дрібніші дефекти (low; зведено)

9. Admin sessions не мають TTL (`createdAt` записується, не читається) + не-constant-time credential check + нема rate limit (admin/auth.ts:24-56).
10. Bare `catch {}` у notifications/service.ts:154-157 ковтає помилки доставки без логу; poison-intent head-of-line blocking без retry-ліміту.
11. `intFromEnv` приймає 0/негативні: `ORDER_EXPIRY_MINUTES=0` → замовлення народжуються простроченими; `WORKER_POLL_INTERVAL_MS=0` → hot loop (config.ts:21-32).
12. `qty` без верхньої межі → INTEGER overflow на order_lines.qty дає 500 замість 422 (checkout/validate.ts:77-79).
13. Два джерела часу в одному рішенні: coupon expiry на DB `now()` (checkout/service.ts:284) та transition history `changed_at` на SQL `now()` (orders/service.ts:216-218) поза injected Clock (AD-2); admin/auth.ts — єдиний non-test файл із raw `new Date()`.
14. `err.name === 'VatRateError'` замість instanceof (checkout/service.ts:175) — ламається під мініфікацією.
15. Buyer refund-кнопка — локальний optimistic state без серверного поля в buyer snapshot: після reload кнопка рендериться знову для вже запитаного refund'у (OrderReview.tsx:56,274).
16. Email prefill у CheckoutForm перезаписує вручну змінені country/currency у debounce-вікні (CheckoutForm.tsx:50-65).
17. React keys за productId — дублікати позицій одного продукту колізують (OrderReview/OrderConfirmation/AdminOrderDetail).

### C. Структурні (maintainability; fix в нових історіях, не в ретро)

18. ~180 рядків тест-харнес бойлерплейту продубльовані в 4 інтеграційних spec-ах (fixture helpers, login(), schema setup) — drift уже проявився у #6.
19. Snapshot-mapping (рядки замовлення + totals reduce) у трьох копіях: orders/service.ts:66-114, orders/service.ts:249-297, payments/service.ts:342-390.
20. App.tsx — god component (354 рядки, 6 фаз, buyer+admin стан, дубльований error-banner JSX ×3).
21. Status-pill markup + fallback дублюється в 4 компонентах замість одного `StatusPill`.

### Clean areas (перевірені — з агрегатора)

- INV-1/3/5/9/10/11 — усі мають знайдені точки enforcement + тести (детальніше в aggregate-звіті; `dangling_invariants: []` у trace).
- Refund × expiry: worker чіпає лише pending; refundable statuses виключають pending/expired — негативні тести є.
- Partial unique index × refund: refund фліпає той самий рядок in place; repeat-refund rowcount-guarded.
- Гоночні вікна, про які питав ретро: pay-on-expiry-boundary, confirm-vs-repeat-confirm, transition-vs-payment — серіалізовані row-lock'ами, перевірені edge-case лінзою як оброблені.
- Error shape `{error}` скрізь; route-реєстрація консистентна; OQ-2/OQ-3 (intent in-transaction, mailbox dedup) — в коді і в worker.spec.

### Behavior check (запуск системи, 2026-12-06)

Повний journey через живий API (docker Postgres, seeded fixtures): checkout → pay → refund-request (one-shot, повтор 409) → admin login → admin detail бачить запит → confirm → buyer view `paid/refunded` → repeat confirm 409 → admin без токена 401. **Виявлено і підтверджено живим прогоном:** повторний платіж на refunded замовленні повертає `{status:'paid', paymentStatus:'paid'}` (finding 1); transition на refunded замовленні проходить 200 (сумісно з INV-11, але семантику варто свідомо зафіксувати); mailbox доступний без auth (finding 7). Сервер зупинено після прогону.

## Action items

*(пропозиції, ухвалені людиною 2026-12-06; усе виконано — follow-through нижче)*

| # | Походження | Дія | Хто | Стан |
|---|-----------|-----|-----|------|
| 1 | Finding 1 (high seam) | Fix idempotent pre-check: ключувати за payments-рядком, снапшот — з фактичного стану payments; seam-тести refund→repeat-pay і transition→repeat-pay | розробник | ✅ виконано — `5c3d433` (plan-payment-idempotency-seam.md, 2 seam-тести) |
| 2 | Findings 2-5 (verification gaps) | Тестовий PR: admin detail/list у refunded-стані; expiry-tick на paid; late failure 409; notification tick після refund | розробник | ✅ виконано — `347c90f` (plan-retro-verification-gaps.md, 5 тестів A–E) |
| 3 | Finding 6 | checkout/api.spec.ts на per-connection search_path | розробник | ✅ виконано — `f143768` (plan-checkout-spec-schema-isolation.md) |
| 4 | Findings 7-8 | Demo-периметр зафіксований як прийнятий MVP-caveat: README «Demo security perimeter» + deferred-work запис | людина (рішення ухвалене) | ✅ виконано — `bd58d19` |
| 5 | Findings 9-17 | Cleanup: env-валідація, notification catch+лог, TTL admin-сесій (24h), qty-ліміт (999), instanceof VatRateError, refundRequested у buyer snapshot (+UI), prefill-dirty flag, React keys | розробник | ✅ виконано — `bd58d19` (+4 нові тести) |
| 6 | Findings 18-21 | Тех-борг: спільний test-harness, спільний snapshot-mapper, useAdminSession + ErrorBanner у App.tsx, StatusPill | PO/розробник | ✅ виконано — `bd58d19` (~180 рядків дублювання прибрано) |

## Decision records

*(ухвалені людиною 2026-12-06; записи в `docs/decisions/`, один файл на рішення)*

| # | Рішення | Звідки | Запис |
|---|---------|--------|-------|
| 1 | Refund зберігає order status, payment стає Refunded; history-рядок для refund не пишеться | S3 plan Design Notes + INV-11; коміт `9b484d`/`5c3d433` | ✅ [adr-refund-preserves-order-status.md](../../docs/decisions/adr-refund-preserves-order-status.md) |
| 2 | REQ-46/47 session scoping — UI-рівень; eligibility на сервері | S3 plan Design Notes; README | ✅ [adr-ui-level-session-scoping.md](../../docs/decisions/adr-ui-level-session-scoping.md) |
| 3 | Deadline-is-data: injected Clock + backdating у HTTP-тестах, ManualClock у worker-тестах | S2/S3 Design Notes; AD-2 | ✅ [adr-deadline-is-data.md](../../docs/decisions/adr-deadline-is-data.md) |
| 4 | Customer counters — reserved schema, не підключені; REQ-53 пінає «не змінюються» | Aggregate finding 2 | ✅ [adr-customer-counters-reserved.md](../../docs/decisions/adr-customer-counters-reserved.md) |

| # | Рішення | Звідки | Пропозиція |
|---|---------|--------|-----------|
| 1 | Refund зберігає order status, payment стає Refunded; order_status_history не пише рядок для refund | S3 plan Design Notes + INV-11; коміт `9b5484d` | Зафіксувати ADR `adr-refund-preserves-order-status.md` (готує ґрунт для «переходу на refunded-стан» семантики) |
| 2 | REQ-46/47 session scoping — UI-рівень (sessionStorage) без серверної session-моделі; eligibility на сервері | S3 plan Design Notes (MVP-caveat, README) | Зафіксувати ADR, бо contract.yaml зараз промовляє інакше (reconciliation у #8) |
| 3 | Deadline-is-data: `expires_at` перевіряється проти injected Clock, у HTTP-тестах емулюється мутацією даних, а не ManualClock | S2/S3 Design Notes; aggregate finding 12 | Зафіксувати як прийняту конвенцію (або додати один clock-advanced API-тест) |
| 4 | REQ-53: counters фіксуються як read-only (dead columns) — жоден флоу їх не змінює | Aggregate finding 2 | Свідомо зафіксувати в PRD/contract («counters reserved, not wired») або тікет на інкременти |

## Acceptance

**Вердикт: `accepted-with-open-items`.**

- `pending_tickets` порожній (усі 3 тікети `done`) — machine-verdict не форсует rejected.
- Epic Requirements: REQ-01–56 покриті деревом (trace: `dangling_covers: []`, `covers_drift: []`); REQ-54/55/56 — README journeys + arch deliverable + coverage-команди в репо.
- OKR-1/2/3 — покриті через claimed stories (OKR-1: README journeys працюють — підтверджено behavior check; OKR-2: Docker Postgres + multi-instance-safe worker pattern FOR UPDATE SKIP LOCKED; OKR-3: suite 148 тестів green, coverage без порогу).
- Invariants INV-1..11: кожен має знайдену точку enforcement + тести (clean-звіт агрегатора).
- Findings 1-8 — **open items**, з них 1 — blocking-якості defect на S2↔S3 seam, але він не руйнує жоден AC епіку: idempotency REQ-32 семантично жива для pending/paid станів, а seam-дефект це некоректна відповідь (не втрата даних, не порушення INV). Тому accepted-with-open-items, не rejected.
- Assessment-периметр (README, arch, tests, coverage) — доставлений; demo-кавети (mailbox unauth, UUID-scoping, in-memory admin tokens) свідомо задокументовані в README як MVP-caveat.

## Previous-retro follow-through

Не застосовно: попередньої ретроспективи епіку не існує (перший епік у дереві).

## Assumptions

*(інтерактивний режим; рішення нижче ухвалені без окремого підтвердження користувача і підлягають його перегляду)*
- Behavior check виконано через живий HTTP (curl) проти запущеного API + docker Postgres з seeded даними; UI-шар (browser) не проганявся.
- Оцінки severity (high/medium/low) — пропозиційні, з lenses/агрегатора; фінальний вибір open items за людиною.
- Знайдений behavior-check'ом дефект (#1) класифіковано як accepted-with-open-items, а не rejected — з міркування у Acceptance.
