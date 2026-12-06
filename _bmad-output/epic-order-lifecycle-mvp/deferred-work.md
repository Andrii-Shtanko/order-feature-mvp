# Deferred Work

Записи, відкладені з review-проходів bmad-build. Не є тікетами; переглядаються на Close епіку.

 none

## З eпіку order-lifecycle-mvp

- **З S1 review pass 1 (2026-12-05, finding #10, verdict low):** REQ-07 integration-тест ликає мутований стан при падінні assertion (drop CONSTRAINT + stock=-5 відновлюються лише після assertions); schema-ізоляція тестів спирається на `ALTER DATABASE order_mvp SET search_path` і hardcoded `ALTER DATABASE order_mvp RESET search_path` у afterAll — крихко при іншому імені БД у DATABASE_URL чи при конкурентних прогонах на ту саму БД. Продукт-дефекту немає; для solo-прогонів MVP працює. Actions: обгорнути restore у try/finally, імя БД парсити з DATABASE_URL.

- **З S2 review pass 1 (2026-12-06, finding #5-adjacent, verdict low):** S1 checkout spec (`server/src/features/checkout/api.spec.ts`) still uses `ALTER DATABASE order_mvp SET/RESET search_path` (global, breaks under parallel jest workers); the S2 specs pin the schema per-connection via pool `options` instead. Product defect: none. Action: migrate the S1 spec to the per-connection pinning pattern when next touched.
