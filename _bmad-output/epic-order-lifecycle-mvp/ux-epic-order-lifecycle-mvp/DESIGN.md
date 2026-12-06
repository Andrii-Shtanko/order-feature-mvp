---
name: "Order Lifecycle MVP — Epic Design Tokens"
description: "Local visual tokens for the order-lifecycle assessment MVP. Greenfield: no parent ux-system."
created: "2026-12-05"
updated: "2026-12-06"
status: final
---

# Order Lifecycle MVP — Design Tokens (epic delta)

> Greenfield: батьківського `ux-system` немає, це standalone epic delta. Стек: React + Tailwind. Ставки — assessment review; токени мінімальні, але консистентні. [ASSUMPTION: light mode only; dark mode — не входить в MVP.]

## Style

Чистий мінімалізм "assessment-grade commerce": білий фон, сіра шкала для структури, один зелений акцент для успіху/CTA. Жодних градієнтів, тіней мінімум. Статуси розрізняються кольором + текстом (pills).

## Colors

| Token | Value | Used for |
|---|---|---|
| `colors.surface-base` | `#FFFFFF` | Фон сторінок |
| `colors.surface-raised` | `#F8FAFC` | Картки, рядки таблиць (hover) |
| `colors.border-default` | `#E2E8F0` | Рамки, розділювачі |
| `colors.text-primary` | `#0F172A` | Основний текст |
| `colors.text-secondary` | `#475569` | Другорядний текст, лейбли |
| `colors.accent` | `#16A34A` | Primary CTA (Checkout, Pay), успішні стани |
| `colors.accent-hover` | `#15803D` | Hover CTA |
| `colors.status-pending` | `#D97706` | Pill `Pending` |
| `colors.status-paid` | `#16A34A` | Pill `Paid` |
| `colors.status-processing` | `#2563EB` | Pill `Processing` |
| `colors.status-completed` | `#475569` | Pill `Completed` |
| `colors.status-expired` | `#DC2626` | Pill `Expired`, помилки |
| `colors.status-refunded` | `#7C3AED` | Pill `Refunded` |

## Typography

Системний шрифт-стек (без зовнішніх залежностей — локальний запуск):

| Token | Value |
|---|---|
| `typography.fontFamily` | `system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif` |
| `typography.fontSize.display` | `24px` / `600` |
| `typography.fontSize.title` | `18px` / `600` |
| `typography.fontSize.body` | `14px` / `400` / `1.5` |
| `typography.fontSize.caption` | `12px` / `400` / `1.4` |
| `typography.fontSize.mono` | `14px / 1.4 ui-monospace` — ціни, суми, статуси в таблицях |

Ціни й суми — моноширинно: колонки цифр вирівнюються при читанні снапшота.

## Layout

| Token | Value | Used for |
|---|---|---|
| `spacing.page-gutter` | `24px` desktop / `16px` mobile | Бокові поля |
| `spacing.section-gap` | `32px` | Між секціями екрана |
| `spacing.card-padding` | `16px` | Картки, панелі |
| `layout.max-width` | `960px` | Buyer-екрани (каталог, checkout, order) |
| `layout.admin-width` | `1280px` | Admin (таблиця ширша) |

## Rounded

| Token | Value |
|---|---|
| `rounded.sm` | `4px` — badges, inputs |
| `rounded.md` | `8px` — кнопки, картки |
| `rounded.full` | `9999px` — status pills |

## Components

| Component | Anatomy / tokens |
|---|---|
| `button-primary` | `background: {colors.accent}`, `color: #FFFFFF`, `rounded.md`, `padding: 8px 16px`, `typography.fontSize.body`. Disabled: `#94A3B8` bg. |
| `button-secondary` | `border: 1px {colors.border-default}`, `color: {colors.text-primary}`, `rounded.md`. "Simulate failed payment" використовує `button-secondary` з нейтральним текстом: simulated fail — не destructive дія. |
| `status-pill` | `rounded.full`, `caption` size, bg = status color at 10% opacity, text = status color. Завжди з текстовим лейблом. |
| `input` | `border: 1px {colors.border-default}`, `rounded.sm`, `padding: 8px`; error state: border `status-expired` + підпис під полем. |
| `table-row` | `surface-raised` на hover, `border-default` розділювачі; статуси — pills у статус-колонках. |

## Dos and Don'ts

- Do: у каталозі ціна у валюті замовлення (`orderCurrency`) — основна; друга валюта, якщо явна ціна є, — приглушена довідкова. REQ-01 не вимагає одночасного показу обох GBP та EUR (уточнення 2026-12-06: клієнт має orderCurrency, тож основна ціна — у валюті замовлення, обидві — за потреби). У замовленні — лише одна валюта.
- Do: ціни/суми тільки з снапшота (INV-4), форматування — лише символ валюти.
- Don't: темна тема, кастомні шрифти, градієнти — не в цьому MVP.
- Don't: кольорове кодування статусів без текстового лейбла.
