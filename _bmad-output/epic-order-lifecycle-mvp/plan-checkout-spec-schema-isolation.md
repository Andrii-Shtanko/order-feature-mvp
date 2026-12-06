---
title: 'Migrate checkout spec to per-connection schema isolation'
type: chore
ticket: ''
created: '2026-12-06'
status: built
baseline_revision: '347c90f'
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

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** ретро-епіку epic-order-lifecycle-mvp finding A.6 (action item 3); deferred-work.md (S1 #10)

**Problem:** `server/src/features/checkout/api.spec.ts:43,52` пінає схему через `ALTER DATABASE … SET search_path` — database-wide, роняє ізоляцію паралельних jest workers і лишає dev-БД прикованою до дропнутої схеми після aborted run. Решта 3 інтеграційні spec-и використовують per-connection `options: '-c search_path=…'`.

**Approach:** Механічна міграція harness-у checkout/api.spec.ts на патерн payments/api.spec.ts: per-connection options замість ALTER DATABASE + RESET; прибрати recycle пулу.

</frozen-after-approval>

## Tasks

**Execution:**
- [x] `server/src/features/checkout/api.spec.ts` -- beforeAll: `new Pool({ connectionString, options: '-c search_path=${schema}' })` замість ALTER DATABASE + recycle; afterAll: прибрати `ALTER DATABASE … RESET search_path` -- ретро A.6

**Acceptance Criteria:**
- WHEN suite біжиться паралельно з іншими spec-файлами, жоден database-wide стан не змінюється (не має бути жодного `ALTER DATABASE` у репо)
- Усі S1-тести зелені; `npm test -w server` повністю зелений; `npm run check` exit 0

## Implementation Notes

- [2026-12-06] Міграція механічна, 1:1 з патерном payments/api.spec.ts (per-connection `options: '-c search_path=...'`); ALTER DATABASE + pool recycle + RESET видалені. `grep -rn "ALTER DATABASE" server/src` — єдиний збіг лишився в коментарі admin/api.spec.ts:67 ("not ALTER DATABASE"), що описує саме цей патерн.
- [2026-12-06, верифікація] 118/118 server тестів, `npm run check` exit 0. Рев'ю пропущено (review: none, pinned): зміна механічна, харнес-патерн вже перевірений у 3 інших spec-ах.
