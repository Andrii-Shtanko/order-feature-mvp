---
title: "Order Lifecycle MVP — Epic UX Design"
template: ux-epic
label: "Epic UX Design"
version: 1.1.0
category: ux-product
description: "Epic UX design: inherits system DESIGN.md; defines epic screens, flows, states, microcopy, and mockups."
not_for: "Initiative-wide design tokens and global IA (`ux-system`); public marketing site (`website-design`); a standalone small tool with no parent system (`ux-quick`); a single story fitting existing screens and tokens (`bmad-build`)."
agents: [bmad-agent-ux-designer]
companions: [EXPERIENCE.md]
facilitation_order: [context-and-inherited-system, screens-and-ia, flows-and-journeys, states-and-edge-cases, component-and-visual-deltas, microcopy-and-accessibility, mockups-and-visual-references, system-impact-and-deferred, open-questions]
guidance: /Users/a.shtanko/Projects/order-feature-mvp/.claude/skills/bmod-method/doc-templates/guidance-method.md
rubric: /Users/a.shtanko/Projects/order-feature-mvp/.claude/skills/bmod-method/doc-templates/rubric-ux.md
lint: uv run "{project-root}/_bmad/method/scripts/spec_lint.py" "{doc}" "{run}/EXPERIENCE.md"
status: final
created: "2026-12-05"
updated: "2026-12-05"
view: offer
mode: freeform
---

<!-- The template, from /Users/a.shtanko/Projects/order-feature-mvp/.claude/skills/bmod-method/doc-templates/template-ux-epic.md. -->

<!-- purpose: Concrete screen, flow, state, microcopy, and interactive mockup contract for one epic — inheriting the initiative `DESIGN.md` read-only and giving Sofia (`tickets.toml`) and Amelia (`bmad-build`) exact `EXPERIENCE.md#<section>` and mockup anchors. -->

<!-- stance: Design strictly inside this epic. Inherit parent `DESIGN.md` and `ux-system` rules read-only without copying tokens or restating global IA. Coach non-UX users with interactive visual previews and concrete flow walkthroughs rather than abstract jargon. Keep per-story task lists and implementation code out — `bmad-build` plans those against live code. -->

<!-- opening: When the user brings an existing `DESIGN.md` or `EXPERIENCE.md`, read it upfront so token, contrast, or structural issues surface early. Read the epic ticket (`epic-*.md`), `prd-epic` (if any), parent `ux-system` (`DESIGN.md` + `EXPERIENCE.md`, if any), `arch-spine`/`arch-epic` constraints, and affected shipped UI before asking anything. Play back what parent UX and code already settle, ask whether to explore lo-fi flows/wireframes first or go straight to styled interactive screens, then focus on the screens, flows, edge states, and microcopy this epic introduces. -->

<!-- inputs: Epic ticket Requirements (`E0X-REQ-xx` / `REQ-NN`, or legacy `R<n>`), `prd-epic` (`E0X-REQ-xx` or legacy `E0X-FR-xx`, journeys, error paths), parent `DESIGN.md` / `ux-system`, live UI components, `imports/`, and user interaction preferences. -->

<!-- companions: Always write `{run}/EXPERIENCE.md` with clean, linkable `##` sections (`EXPERIENCE.md#<section>`) mapped to epic `E0X-REQ-xx` / `REQ-NN` (or legacy `E0X-FR-xx` / `R<n>`) IDs, naming parent `DESIGN.md` in frontmatter `sources:` when inherited. Add a compact `{run}/DESIGN.md` delta or standalone token spec only when no parent `DESIGN.md` exists or this epic introduces net-new tokens/components. -->

<!-- writing:
  - Keep `{doc}` concise as the epic UX run summary/router linking `{run}/EXPERIENCE.md`, parent or delta `DESIGN.md`, and promoted mockups/wireframes.
  - Work section-first (top-down): lock page sections and flow before detailing individual widgets.
  - Use `Key Flows` for journeys *across* screens and add concise keyframe storyboards (`K0 Default -> K1 Loading -> K2 Success/Error`) for complex in-place transformations *within* a single screen.
  - Cite each requirement by short handle and verbatim `E0X-REQ-xx` / `REQ-NN` ID (accepting legacy `E0X-FR-xx` / `R<n>` without renumbering), and backtick `{path.to.token}` in prose; keep `DESIGN.md` YAML frontmatter `{path.to.token}` links resolving against declared or parent-linked tokens.
  - Write behavioral and state rules following `guidance-method.md` ASD-STE100 rules while preserving natural human copy in `## Microcopy and accessibility`.
  - Render interactive wireframes or key-screen prototypes via caller-supplied creative tools (or direct interactive HTML/SVG when invoked standalone, ingesting external design-tool exports via caller-supplied `external-design-tools.md` or `bmad-agent-ux-designer`'s installed copy if present, otherwise following the writing rules here directly) into `{run}/.working/`, verify surface mock coverage before Review, promote keepers to `{run}/mockups/` or `{run}/wireframes/`, link inline at the relevant `EXPERIENCE.md` sections, and state spines-win-on-conflict once.
  - Log any net-new global pattern or token needing parent adoption under `System impact and deferred`, and set companion `status: final` and `updated` at Close.
-->

<!-- done when: Every user-facing epic requirement (`E0X-REQ-xx` / `REQ-NN`, or legacy `E0X-FR-xx` / `R<n>`) maps to concrete screens and flows (mark non-UI requirements such as background telemetry as non-UI and name the ticket or companion that handles them); every surface covers empty, loading, error, focus, offline, and permission states; microcopy and accessibility specifics are settled; promoted mockups/wireframes and `EXPERIENCE.md#<section>` headings are linkable for story tickets; zero broken visual links or token refs remain; and any parent `ux-system` impact is logged. -->

# Order Lifecycle MVP — Epic UX Design

## Table of Contents

- [Context and inherited system](#context-and-inherited-system)
- [Screens and IA](#screens-and-ia)
- [Flows and journeys](#flows-and-journeys)
- [States and edge cases](#states-and-edge-cases)
- [Component and visual deltas](#component-and-visual-deltas)
- [Microcopy and accessibility](#microcopy-and-accessibility)
- [Mockups and visual references](#mockups-and-visual-references)
- [System impact and deferred](#system-impact-and-deferred)
- [Open questions](#open-questions)

## Context and inherited system

- Epic ticket — [epic-order-lifecycle-mvp.md](../epic-order-lifecycle-mvp.md) (refined; INV-1–11, OKR-1–3).
- Epic PRD — [prd-epic-order-lifecycle-mvp.md](../prd-epic-order-lifecycle-mvp/prd-epic-order-lifecycle-mvp.md) (REQ-01–56, story map S1–S3).
- Epic Technical Design — [arch-epic-order-lifecycle-mvp.md](../arch-epic-order-lifecycle-mvp/arch-epic-order-lifecycle-mvp.md) (Order Snapshot DTO, seam contracts, AD-1 Postgres-backed queues, AD-2 injected clock).
- Parent `ux-system`: **none** (greenfield standalone epic). Батьківських DESIGN.md/EXPERIENCE.md немає.
- **Локальний [DESIGN.md](DESIGN.md) включено**: standalone мінімальні токени (Tailwind-сумісні), light mode. [ASSUMPTION: light mode only; dark mode поза MVP.]
- Contract: [EXPERIENCE.md](EXPERIENCE.md) — головний компаньйон (IA, flows, states, компоненти, мікрокопі); цей документ — роутер-самарі.
- Ставки: assessment review — рев'юер проходить buyer/admin journeys локально з README (OKR-1); UI англійською.

## Screens and IA

7 поверхонь (4 buyer + 3 admin), повна інвентаризація з маршрутами й REQ-покриттям — в [EXPERIENCE.md#information-ia](EXPERIENCE.md#information-architecture):

| Surface | Route | Covers REQ | Story |
|---|---|---|---|
| Catalog | `/` | REQ-01 | S1 |
| Checkout | `/checkout` | REQ-02–14 | S1 |
| Order review & payment | `/orders/:id` | REQ-15–26, 28–32, 34, 46–48 | S1 (review) + S2 (pay) + S3 (refund) |
| Local mailbox | `/mailbox` | REQ-35–37 evidence | S2 |
| Admin login | `/admin/login` | REQ-42 | S3 |
| Admin orders | `/admin/orders` | REQ-40 | S3 |
| Admin order detail | `/admin/orders/:id` | REQ-41, 43–45, 49–52 | S3 |

**Non-UI вимоги** (server/worker): REQ-27, 33, 38, 39 (S2), REQ-53 (S2/S3), REQ-54–56 (deliverables, S3). Власники — story tickets S2/S3; UI відображає тільки ефекти (сток у каталозі, payment status, `Expired`).

Session-контракт: `orderId` у `sessionStorage` — confirmation і refund-запит видимі тільки в submitting-сесії (REQ-46/47); admin бачить усі замовлення.

## Flows and journeys

6 flows з клімаксами, гілками відновлення і verbatim REQ-цитатами — в [EXPERIENCE.md#key-flows](EXPERIENCE.md#key-flows). Протагоніст — buyer та admin assessment-ревʼюера:

| Flow | Клімакс | Гілки відновлення |
|---|---|---|
| F1 Guest checkout | order створено (pending) | інлайн-помилки identity/coupon/stock (generic, REQ-03/14) |
| F2 Payment success | миттєве підтвердження (INV-7) | email асинхронно у mailbox (INV-6) |
| F3 Payment failure / retry | — | retry до expiry (REQ-31); пізній — reject (REQ-29) |
| F4 Expiry | `Expired` на серверному годиннику | сток повертається (через оновлений каталог) |
| F5 Full refund | payment `Refunded`, order status збережено (INV-11) | repeat-reject (REQ-52); unpaid/не-сесія — reject |
| F6 Admin processing | `Paid → Processing → Completed` | unpaid/invalid — reject (INV-5, REQ-45) |

## States and edge cases

Повна матриця станів (cold load, empty, validation, submission error, payment failed, expired, session lost, already refunded, permission denied, offline) — в [EXPERIENCE.md#state-patterns](EXPERIENCE.md#state-patterns).

Keyframe storyboard найскладнішого екрана (Order review): `K0 Default` → `K1 Paying` → `K2a Success` / `K2b Failure` / `K2c Expired` — там само. Ключове правило всіх станів: жодних локальних змін статусів/цін — UI тільки відображає серверний стан (INV-4/6); countdown клієнтський тік — display-only.

## Component and visual deltas

12 компонентних патернів з поведінковими правилами (price display, stock badge, coupon field, totals panel, countdown chip, pay controls, refund request, status pill, transition buttons, refund confirm, status history, mailbox list) — в [EXPERIENCE.md#component-patterns](EXPERIENCE.md#component-patterns).

Візуальні дельти — standalone токени в [DESIGN.md](DESIGN.md) (greenfield, батька немає): кольорова шкала + 6 статусних кольорів, системний шрифт-стек, mono для цін, `max-width` 960px buyer / 1280px admin, `rounded.full` pills.

## Microcopy and accessibility

Do/Don't таблиця мікрокопі (neutral assessment-тone; generic non-enumerating для identity/coupon — REQ-03/14) — в [EXPERIENCE.md#voice-and-tone](EXPERIENCE.md#voice-and-tone). Ключові формулювання:

- Identity: "We couldn't find an account with that email." (без натяку на причину)
- Coupon: "This coupon can't be applied to your order."
- Expired: "Order expired. Reserved items are back in stock."
- Repeat refund: "This payment has already been refunded."

Accessibility (базовий рівень, без формального WCAG-audit): семантичний HTML, видимий focus, labels, `aria-live="polite"` для помилок і countdown-нуля, статуси текстом + кольором — в [EXPERIENCE.md#accessibility](EXPERIENCE.md#accessibility).

## Mockups and visual references

[ASSUMPTION: інтерактивні HTML-мокапи не створювалися в цьому рані — Smart Defaults за замовчуванням дає текстові контракти; текстових контрактів (EXPERIENCE.md + DESIGN.md) достатньо для bmad-build, бо arch-компаньйон фіксує DTO і seam-контракти.]

Якщо потрібні візуальні мокапи для ревʼюера — запусти окремий мокап-ран (`key-screens`) або попроси Саллі згенерувати HTML-прототипи в `mockups/`; сюди вони ляжуть після промоції.

→ Екранні контракти для build: [EXPERIENCE.md#information-architecture](EXPERIENCE.md#information-architecture) (surface таблиця) і [EXPERIENCE.md#component-patterns](EXPERIENCE.md#component-patterns) (поведінка кожного компонента).

## System impact and deferred

**System impact: None** — батьківського ux-system немає; локальні токени самодостатні в [DESIGN.md](DESIGN.md).

**Deferred past this epic:**
- Dark mode і формальний WCAG-audit — не входять в MVP (assessment stakes).
- Інтерактивні HTML-мокапи ключових екранів — за потреби, окремим раном.
- Responsive-поведінка мобільної ширини — базова (single-column stack), без окремих mobile-патернів.
- Мобільна навігація (burger/drawer) — не потрібно: навігація = header links (Catalog, Mailbox, Admin).

## Open questions

Немає блокуючих. [ASSUMPTION] теги зафіксовані в контрактах і покриті Smart Defaults:

- [ASSUMPTION] Light mode only — DESIGN.md. Розблокувати dark mode можна пізніше без переробки IA.
- [ASSUMPTION] Review і payment — один екран `/orders/:id`, окремого step немає (S1 реалізує, S2 додає pay-controls).
- [ASSUMPTION] Countdown — display-only клієнтський тік; рішення pay/expiry — серверне (INV-3).
