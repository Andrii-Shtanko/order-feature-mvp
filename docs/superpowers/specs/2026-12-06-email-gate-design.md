# Email gate for the catalog — design (small change)

Date: 2026-12-06
Status: approved (approach A picked by Andrii)

## Intent and why

The buyer should land on a modal asking for their email before the catalog
is accessible. After the email is submitted, the catalog loads and the whole
session is scoped to that email — the email entered at the gate **is** the
buyer email used at checkout (REQ-02/03 flow stays server-side; no second
email field conflict).

## Goals

- On first open of `localhost:5173` the catalog is not visible until an
  email is submitted.
- The submitted email becomes the session buyer email.
- Checkout form shows the email prefilled (read-only) — one email per
  session, no divergence between gate and checkout.
- Email survives a page reload (sessionStorage, like `orderId` today).

## Non-goals

- No password, no real auth, no server session — the gate is UI-level.
- No change to server contracts (`/checkout/context`, `POST /orders`
  behave exactly as before).
- No admin/mailbox changes beyond hiding nav links until the gate is
  passed.

## Anti-goals (failure modes)

- A "gate" that merely overlays the catalog while it loads underneath
  (rejected approach C) — must be a real gate.
- Two emails in one flow (gate email ≠ checkout email).

## Constraints

- Existing stack only: React state, sessionStorage, Tailwind classes from
  DESIGN.md tokens. No modal library.
- TDD per superpowers; `npm run check` must stay green.

## Approaches considered

- **A. Gate in `App.tsx` + `EmailGate` component (picked):** while
  `buyerEmail === null`, render the modal instead of the catalog; nav links
  to Mailbox/Admin hidden until passed. CheckoutForm gets `sessionEmail`
  prop; email input prefilled + read-only. Minimal diff, native to the
  app's phase pattern.
- **B. Full login phase:** email gate as a phase alongside
  `catalog`/`review`. Cleaner isolation but more navigation churn in
  `App.tsx` for the same behavior.
- **C. Overlay wrapper around the catalog:** least code but not a real
  gate (catalog reachable underneath) — rejected.

## Decided

- Approach A.
- Persist the email in `sessionStorage` under `buyerEmail` (proposed by
  assistant, not objected to): reload lands back in the catalog, same as
  the existing `orderId` behavior.
- Passing the gate: submit in the modal → `setBuyerEmail` +
  sessionStorage write. Superseded during review (I-5): a "Not you? Change
  email" affordance clears `buyerEmail` and returns to the gate — a typo at
  the gate must not lock the tab.

## Left to the builder

- Exact `EmailGate` markup/validation (basic email format check is enough;
  server still owns REQ-03 unknown-email behavior at checkout).
- Test placement: gate behavior in `App.test.tsx`, session-email wiring in
  `CheckoutForm.test.tsx`.
- Copy of the modal text (short, generic — assessment-grade).
