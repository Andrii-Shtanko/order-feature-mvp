---
title: "Order Lifecycle MVP — Experience"
status: final
sources:
  - ../epic-order-lifecycle-mvp.md
  - ../prd-epic-order-lifecycle-mvp/prd-epic-order-lifecycle-mvp.md
  - ../arch-epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp.md
created: "2026-12-05"
updated: "2026-12-05"
---

# Order Lifecycle MVP — Experience

> Experience contract для buyer та admin екранів. Візуальні токени — у [DESIGN.md](DESIGN.md). У конфлікті цей контракт wins. Продукт — локальний assessment MVP: рев'юер проходить сценарії з README; UI англійською.

## Foundation

Single-page React app (`web/` у монорепо) + admin-зона під тим самим origin. Дані — виключно Order Snapshot DTO з REST API ([arch](../arch-epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp.md), Story seam contracts); жодних клієнтських перерахунків цін, знижок чи VAT (INV-4). Без реєстрації buyer'а: identity = email, зматчений на сервері (REQ-02). Admin — demo-креденшели (REQ-42). Стан сесії: `orderId` поточного checkout зберігається у `sessionStorage` — підтвердження і refund-запит видимі лише в submitting-сесії (REQ-46, REQ-47).

## Information Architecture

| Surface | Route | Reached from | Purpose | Covers REQ |
|---|---|---|---|---|
| Catalog | `/` | App open | Активні продукти: назва, опис, категорія, сток, ціна у валюті замовлення (друга валюта — приглушена довідкова) | REQ-01 |
| Checkout | `/checkout` | Catalog → «Checkout» | Email, країна, валюта, рядки, купон; submit створює order | REQ-02–14 |
| Order review & payment | `/orders/:id` | Checkout submit | Снапшот замовлення, countdown expiry, simulate pay, refund-запит | REQ-15–26, 28–32, 34 (UI); REQ-04 (prefill джерело) |
| Local mailbox | `/mailbox` | Header link | Поштова скринька: доставлені confirmation emails | REQ-35–37 (evidence) |
| Admin login | `/admin/login` | Header → Admin | Demo-креденшели | REQ-42 |
| Admin orders | `/admin/orders` | Admin login | Список замовлень з order + payment статусами | REQ-40 |
| Admin order detail | `/admin/orders/:id` | List row | Повний снапшот, status history, транзишени, refund confirm | REQ-41, 43–45, 49–52 |

**Non-UI вимоги** (server/worker, UI не володіє): REQ-27 (release reserved stock, S2 worker), REQ-33 (stock decrement, S2), REQ-38 (notification intent, S2), REQ-39 (expiry воркер, S2), REQ-53 (customer counters не змінюються при refund, S2/S3), REQ-54–56 (README/architecture/test suite — deliverables S3). UI лише відображає їхні ефекти: сток у каталозі, статус payment, стан `Expired`.

→ Composition reference: `mockups/` (див. головний документ, розділ Mockups). Spine wins on conflict.

## Key Flows

**F1 — Guest checkout (buyer).** Клімакс: order створено, снапшот показано.
1. Catalog: buyer бачить активні продукти з цінами у двох валютах і стоком (REQ-01).
2. «Checkout»: форма — email (REQ-02), країна GB/IE (REQ-04/05), валюта GBP/EUR (REQ-04/06), рядки з кількістю (REQ-07/08), поле купона (REQ-12).
3. Submit `POST /orders` → success `201` → redirect на Order review; помилки — інлайн біля поля, generic (REQ-03, 05, 06, 07, 08, 12–14, 20).
4. Order review: снапшот з server-calculated lines/discount/VAT/total (REQ-15–23), статус `Pending`, countdown 10 хв (REQ-25).

**F2 — Payment success (buyer).** Клімакс: миттєве підтвердження (REQ-34).
1. Order review → «Simulate successful payment» → `POST /orders/:id/payments {outcome: 'success'}`.
2. UI миттєво показує `Paid` (INV-7) — без очікування email.
3. Email з'являється у `/mailbox` асинхронно (REQ-35/36); fail доставки не впливає на UI оплати (INV-6).
4. Після `Paid` з'являється «Request full refund» — один раз (REQ-47/48).

**F3 — Payment failure / retry.**
1. «Simulate failed payment» → помилка, статус лишається `Pending`, retry доступний до expiry (REQ-30/31).
2. Якщо deadline минув до успіху → reject; order переходить у `Expired` (REQ-29, INV-3), pay-кнопки disabled.

**F4 — Expiry (browser-independent).** Order, залишений без оплати, спливає на серверному годиннику (REQ-26, 39); після оновлення сторінки buyer бачить `Expired`; сток повертається у каталог (REQ-27 — через оновлені дані, non-UI).

**F5 — Full refund (buyer → admin).** Клімакс: payment `Refunded`, order status збережено (INV-11).
1. Buyer: «Request full refund» з confirmation-сесії (REQ-47/48) → запит зареєстровано.
2. Admin у Order detail бачить refund-запит → «Confirm refund» (REQ-49) → payment status `Refunded` (REQ-50), order status без змін (REQ-51), repeat-reject (REQ-52, INV-9).

**F6 — Admin processing (admin).**
1. Login demo-креденшелами (REQ-42); невалідні → generic error.
2. Orders list: рядки з order + payment статусами (REQ-40) → row click → detail: customer, lines, amounts, country, currency, coupon, status history (REQ-41).
3. Транзишени `Paid → Processing → Completed` кнопками; неоплачене/повторне — reject з поясненням (REQ-43–45, INV-5).

## Voice and Tone

Мікрокопі. Assessment-контекст: нейтрально, коротко, без маркетингу. Generic, non-enumerating для identity і coupon (REQ-03, REQ-14).

| Do | Don't |
|---|---|
| "We couldn't find an account with that email." | "No customer record 404 — check DB fixtures." |
| "This coupon can't be applied to your order." | "Coupon XYZ123 is expired since 2026-01-01 for customer #42." |
| "Payment failed. You can try again until the order expires." | "Gateway timeout, code 502." |
| "Order expired. Reserved items are back in stock." | "Order status changed to EXPIRED by worker tick #8." |
| "One coupon per order." | "You may only apply a single coupon code per transaction." |

## Component Patterns

| Component | Use | Behavioral rules |
|---|---|---|
| Price display | Catalog, checkout, snapshot | Обидві валюти в каталозі (REQ-01); у замовленні — тільки валюта замовлення. Серверне значення as-is, без форматування-перерахунку; лише символ валюти. |
| Stock badge | Catalog, checkout line | `In stock: N` / `Backordered: N` (REQ-10/11) / `Out of stock`. Оновлюється з даними сервера при наступному завантаженні. |
| Coupon field | Checkout | Одне поле; друга спроба застосувати — reject (REQ-13). Помилка — generic (REQ-14), під полем. |
| Totals panel | Checkout review, order views | Рядки: unit price, discount, VAT, line_total, order total — усі з снапшота; жодного клієнтського рахунка (INV-4). Delivery: "Free" (REQ-23). |
| Countdown chip | Order review | `Expires in m:ss` від `expiresAt` снапшота (дедлайн — серверні дані, INV-2). По досягненні 0 — UI показує `Expired`, pay disabled. [ASSUMPTION: клієнтський тік лише для відображення; рішення про оплату — серверне (INV-3).] |
| Pay controls | Order review | Дві дії: success / failure simulation (assessment simulator, [arch] Payment Simulator). Failed → retry дозволений (REQ-31). Expired/paid → disabled. |
| Refund request | Order review | З'являється при `Paid`, один запит (REQ-47); після `Refunded` — read-only статус. |
| Status pill | Всі admin surface + order views | Order: `Pending`/`Paid`/`Processing`/`Completed`/`Expired`; Payment: `Pending`/`Paid`/`Refunded`. Кольори — DESIGN.md. |
| Transition buttons | Admin order detail | Тільки наступний валідний перехід (REQ-43); невалідний стан — кнопки disabled + пояснення (REQ-44/45). Рішення — сервер in-transaction. |
| Refund confirm | Admin order detail | Одна кнопка «Confirm refund» для наявного запиту (REQ-49); після успіху — payment pill `Refunded`, order status без змін (REQ-50/51). |
| Status history list | Admin order detail | Хронологія `from → to` з часовими мітками (REQ-41); append-only. |
| Mailbox list | `/mailbox` | Отримані листи: to, тема, час доставки; ретраї не створюють дублікатів (REQ-36). |

## State Patterns

| State | Surface | Treatment |
|---|---|---|
| Cold load | Catalog, admin lists, order views (`/orders/:id`, `/admin/orders/:id`) | Skeleton на місці контенту; resolve on data. Для order views: поки дані не завантажені — skeleton + countdown не рендериться (немає `expiresAt`). |
| Not found (404) | Order views, admin detail | "Order not found." + посилання назад (каталог / admin list). Окремо від session-lost: id валідний за форматом, але замовлення немає або недоступне. |
| Empty | Catalog (немає активних продуктів), Mailbox, Admin orders (ще немає замовлень) | Один рядок: "No products available." / "No messages yet." / "No orders yet." |
| Validation error | Checkout | Інлайн під полем; generic для identity/coupon (REQ-03/14); форма не сабмітиться. |
| Submission error (мережа/сервер) | Checkout, pay, admin actions | Банер над формою з retry-порадою; стан не «зливається» — order/статус змінює лише сервер. |
| Payment failed | Order review | Error-рядок під pay-кнопками + retry (REQ-30/31); статус `Pending` не змінюється. |
| Expired | Order review, admin lists | Піл `Expired`, pay disabled, пояснення "Order expired. Reserved items are back in stock." |
| Session lost | Order review | `sessionStorage` без `orderId` → "Order not found in this session." (REQ-46; не leak чужих замовлень). |
| Already refunded | Refund flows | "This payment has already been refunded." (REQ-52). |
| Permission denied | Admin surfaces | Redirect на `/admin/login` з neutral message (REQ-42). |
| Offline/retry | Будь-який запит | Стандартний fetch-retry банер; критично: жодних локальних змін статусів — тільки сервер (INV-4/6). |

Keyframe storyboard — Order review (найскладніший екран):
`K0 Default` (снапшот + countdown; pay-кнопки **активні одразу**, поки статус `Pending` і не сплив дедлайн) → `K1 Paying` (кнопки disabled, spinner) → `K2a Success` (payment pill `Paid`, refund-кнопка з'являється) / `K2b Failure` (error + retry) / `K2c Expired` (countdown 0, пояснення). [ASSUMPTION: review і payment — один екран, окремого підтверджувального кроку немає.]

## Accessibility

Базовий рівень (assessment MVP; формальний WCAG-audit — opt-in і не входить): семантичний HTML, видимий focus на всіх інтерактивах, labels на полях, `aria-live="polite"` для помилок і countdown-нуля, статуси pills — текстом, не тільки кольором.

→ Візуальні токени: [DESIGN.md](DESIGN.md).
