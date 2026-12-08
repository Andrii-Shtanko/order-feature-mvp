# Deferred Work

Записи, відкладені з review-проходів bmad-build. Не є тікетами; переглядаються на Close епіку.

 none

## З eпіку order-lifecycle-mvp

- **З S1 review pass 1 (2026-12-05, finding #10, verdict low):** REQ-07 integration-тест ликає мутований стан при падінні assertion (drop CONSTRAINT + stock=-5 відновлюються лише після assertions); schema-ізоляція тестів спирається на `ALTER DATABASE order_mvp SET search_path` і hardcoded `ALTER DATABASE order_mvp RESET search_path` у afterAll — крихко при іншому імені БД у DATABASE_URL чи при конкурентних прогонах на ту саму БД. Продукт-дефекту немає; для solo-прогонів MVP працює. Actions: обгорнути restore у try/finally, імя БД парсити з DATABASE_URL.

- **З S2 review pass 1 (2026-12-06, finding #5-adjacent, verdict low):** S1 checkout spec (`server/src/features/checkout/api.spec.ts`) still uses `ALTER DATABASE order_mvp SET/RESET search_path` (global, breaks under parallel jest workers); the S2 specs pin the schema per-connection via pool `options` instead. Product defect: none. Action: migrate the S1 spec to the per-connection pinning pattern when next touched.

- **З retro cleanup plan (2026-12-06, item 4 — accepted caveat, verdict accepted-with-open-items):** demo security perimeter зафіксовано в README («Demo security perimeter»): `GET /mailbox` свідомо без автентифікації (локальний demo-ящик, REQ-35), order-endpoints (`GET /orders/:id`, `POST /orders/:id/payments`, `POST /orders/:id/refund-request`) обмежені лише знанням order UUID — сервер забезпечує eligibility-правила (стан платежу, дедлайн, одна refund-заява), але buyer-login немає; UI-скопінг через sessionStorage — UX-межа, не безпека (REQ-46/47). Admin-токени in-memory з TTL 24h (рестарт API логаутить; multi-instance потребував би спільний стор — REQ-42, INV-5, B.9). Продукт-дефекту немає — це прийнятий MVP-периметр; переглянути при будь-якій спробі публічного деплою. Source plan: `_bmad-output/epic-order-lifecycle-mvp/plan-retro-cleanup-and-tech-debt.md`.

- **Відкладено за згодою користувача під час assessment-compliance BMAD build (2026-12-07):** після окремого плану й реалізації виправлення expired payment status виконати дві незалежні історії: (1) міграція каталожних цін на integer minor units у БД і checkout-арифметиці зі збереженням major-unit DTO/UI; (2) README AI-assisted-development disclosure з перевіреними прикладами та фактичний тестовий/coverage-звіт. Не змішувати ці роботи в поточну expiry-історію.
