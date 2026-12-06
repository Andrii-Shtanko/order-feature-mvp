# Email Gate for Catalog — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** First-time visitors see an email modal; after submit the catalog loads with the session scoped to that email (checkout email prefilled read-only).

**Architecture:** `App.tsx` holds `buyerEmail` state (restored from `sessionStorage.buyerEmail`). While it is `null`, the app renders a new `EmailGate` component instead of the catalog (real gate — catalog not mounted). After submit, `EmailGate`'s `onSubmit(email)` lifts the email into `App`, which persists it and mounts the catalog. `CheckoutForm` gains a `sessionEmail` prop: initial value, read-only input. Nav Mailbox/Admin links hidden until the gate is passed.

**Tech Stack:** React 18 + TypeScript, Tailwind (DESIGN.md tokens), Jest + RTL. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-06-email-gate-design.md`

## Global Constraints

- No server/contract changes: `GET /checkout/context`, `POST /orders` unchanged (spec: Non-goals).
- No modal library — plain overlay built from DESIGN.md tokens (`surface-base`, `border-default`, `text-secondary`, `accent`).
- sessionStorage keys: existing `orderId` untouched; new key exactly `buyerEmail`.
- All storage reads/writes wrapped in try/catch like the existing `orderId` code (storage may be unavailable).
- User-visible copy carries no spec codes (REQ-xx/INV-x) — house rule established in this session.
- TDD: every task = failing test first, then minimal code; `npm run check` green before each commit.

## Review Focus

1. **Reload with `orderId` set but `buyerEmail` cleared** (or storage cleared between): user lands on review without email — checkout not reachable from review, so behavior is acceptable, but the review screen must not crash without `buyerEmail`. Test: Task 1 asserts review renders when only `orderId` exists.
2. **Whitespace-only email submit** at the gate — must be rejected by the HTML5 `required` + `type="email"` validation on the form input, not silently accepted as `""`. Test: Task 1 asserts empty submit keeps the gate.
3. **Gate bypass via nav** — Mailbox/Admin links must be hidden while `buyerEmail` is null so no phase is reachable that assumes an email. Test: Task 2 asserts links absent pre-gate.
4. **Email with different case/whitespace** (` Alice@Example.com `) — trimmed at the gate before storage and checkout submission. Test: Task 1 asserts trim.
5. **sessionStorage unavailable** (private mode) — gate still works in-memory; reload asks again. Covered by try/catch pattern; pinned by Task 2's storage-failure test following the existing `orderId` fallback style.

---

### Task 1: `EmailGate` component

**Files:**
- Create: `web/src/components/EmailGate.tsx`
- Test: `web/src/components/EmailGate.test.tsx`

**Interfaces:**
- Consumes: nothing (leaf component).
- Produces: `export default function EmailGate({ initialEmail, onSubmit }: { initialEmail?: string; onSubmit: (email: string) => void })`. Renders a labelled email input, a submit button (label: `Continue`), calls `onSubmit` with the **trimmed** email. Trimmed empty string never reaches `onSubmit` (guarded in addition to HTML validation).

- [ ] **Step 1: Write the failing test**

```tsx
// web/src/components/EmailGate.test.tsx
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import EmailGate from './EmailGate';

describe('EmailGate', () => {
  it('calls onSubmit with the trimmed email on submit', async () => {
    const onSubmit = jest.fn();
    const user = userEvent.setup();
    render(<EmailGate onSubmit={onSubmit} />);

    await user.type(screen.getByLabelText('Email'), '  alice@example.com ');
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith('alice@example.com');
  });

  it('does not call onSubmit for a whitespace-only email', async () => {
    const onSubmit = jest.fn();
    const user = userEvent.setup();
    render(<EmailGate onSubmit={onSubmit} />);

    await user.type(screen.getByLabelText('Email'), '   ');
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(onSubmit).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd web && npx jest src/components/EmailGate.test.tsx`
Expected: FAIL — `EmailGate` does not exist (module not found).

- [ ] **Step 3: Implement `EmailGate`**

Full-screen overlay (`fixed inset-0`), centered card: heading (e.g. `Welcome`), one-line explanation copy, `Email` labelled input (`type="email"`, `required`, autofocus), `Continue` button. Tokens: `bg-surface-base`, `border-border-default`, `text-text-secondary`, button `bg-accent hover:bg-accent-hover`. Guard in the submit handler: `const trimmed = email.trim(); if (trimmed !== '') onSubmit(trimmed);`.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd web && npx jest src/components/EmailGate.test.tsx`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add web/src/components/EmailGate.tsx web/src/components/EmailGate.test.tsx
git commit -m "feat(web): add EmailGate component"
```

---

### Task 2: Gate wiring in `App.tsx`

**Files:**
- Modify: `web/src/App.tsx` (state block ~line 54, restore effect ~line 66-89, nav ~line 224-250, final catalog render ~line 325)

**Interfaces:**
- Consumes: `EmailGate` from Task 1 (`onSubmit: (email: string) => void`).
- Produces: `App` internal state `buyerEmail: string | null`; `sessionStorage` key `buyerEmail`; `sessionEmail` prop passed to `CheckoutForm` (`sessionEmail: string` — guaranteed non-null when catalog is mounted). Nav renders Mailbox/Admin buttons only when `buyerEmail !== null`.

- [ ] **Step 1: Write the failing tests (in `web/src/App.test.tsx`)**

Append inside `describe('App (S1 buyer flow)')`:

```tsx
it('shows the email gate instead of the catalog when no session email is stored', async () => {
  mockedFetchCatalog.mockResolvedValue(catalog);
  render(<App />);

  expect(await screen.findByLabelText('Email')).toBeInTheDocument();
  expect(screen.queryByText('Oak Dining Chair')).not.toBeInTheDocument();
});

it('lets a submitted email through to the catalog and prefills checkout read-only', async () => {
  mockedFetchCatalog.mockResolvedValue(catalog);
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  render(<App />);

  await screen.findByLabelText('Email');
  await user.type(screen.getByLabelText('Email'), 'alice@example.com');
  await user.click(screen.getByRole('button', { name: 'Continue' }));

  expect(await screen.findByText('Oak Dining Chair')).toBeInTheDocument();
  expect(sessionStorage.getItem('buyerEmail')).toBe('alice@example.com');
  expect(screen.getByLabelText('Email')).toHaveValue('alice@example.com');
  expect(screen.getByLabelText('Email')).toHaveAttribute('readonly');
});

it('hides Mailbox and Admin nav links until the gate is passed', async () => {
  mockedFetchCatalog.mockResolvedValue(catalog);
  render(<App />);

  expect(await screen.findByLabelText('Email')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Mailbox' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Admin' })).not.toBeInTheDocument();
});

it('restores the session email from sessionStorage on reload', async () => {
  sessionStorage.setItem('buyerEmail', 'alice@example.com');
  mockedFetchCatalog.mockResolvedValue(catalog);
  render(<App />);

  expect(await screen.findByText('Oak Dining Chair')).toBeInTheDocument();
  expect(screen.queryByLabelText('Welcome')).not.toBeInTheDocument();
});
```

Note: `App.test.tsx` uses fake timers (`advanceTimers: jest.advanceTimersByTime`) in existing tests — follow the file's local pattern; if the existing setup mocks timers globally, prefer `userEvent.setup({ advanceTimers: jest.advanceTimersByTime })` for the typing test.

- [ ] **Step 2: Run to verify they fail**

Run: `cd web && npx jest src/App.test.tsx -t "email gate"`
Expected: FAIL — Email input found (catalog renders immediately), sessionStorage empty, nav links present.

- [ ] **Step 3: Implement in `App.tsx`**

- State: `const [buyerEmail, setBuyerEmail] = useState<string | null>(null);`
- In the existing restore effect (~line 66): also read `sessionStorage.getItem('buyerEmail')`; if present, `setBuyerEmail(storedEmail)` (independent of the `orderId` restore, separate try/catch).
- Handler: `handleGateSubmit = useCallback((email: string) => { setBuyerEmail(email); try { sessionStorage.setItem('buyerEmail', email); } catch { /* in-memory only */ } }, []);`
- Nav (`nav` JSX constant): wrap the Mailbox/Admin buttons in `{buyerEmail !== null && (<> ... </>)}`.
- Final render block: before the catalog fallback return, add `if (buyerEmail === null) { return (<main ...><EmailGate onSubmit={handleGateSubmit} /></main>); }` — placed **after** the `review`/admin returns so a restored order review still renders for a returning session; if `buyerEmail` is null but `phase === 'review'`, keep the review render (review needs no email).
- Pass to checkout: `<CheckoutForm ... sessionEmail={buyerEmail} />` — only reachable when `buyerEmail !== null`.

- [ ] **Step 4: Run to verify they pass**

Run: `cd web && npx jest src/App.test.tsx`
Expected: PASS (all, including existing).

- [ ] **Step 5: Commit**

```bash
git add web/src/App.tsx web/src/App.test.tsx
git commit -m "feat(web): gate catalog behind email gate (session email)"
```

---

### Task 3: `CheckoutForm` session email

**Files:**
- Modify: `web/src/features/checkout/CheckoutForm.tsx` (props interface ~line 25, state ~line 43, email input ~line 122)
- Test: `web/src/features/checkout/CheckoutForm.test.tsx`

**Interfaces:**
- Consumes: `sessionEmail` prop passed by `App` (Task 2).
- Produces: `CheckoutFormProps.sessionEmail?: string`. When provided: the email input value starts as `sessionEmail`, is read-only, and the submit payload uses it. When absent: behavior exactly as before (own input, editable) — CheckoutForm must stay usable in isolation/tests without the gate.

- [ ] **Step 1: Write the failing test**

```tsx
it('uses the session email prefilled and read-only when provided', async () => {
  jest.useRealTimers();
  const onSubmit = jest.fn<Promise<void>, [CheckoutRequestDto]>().mockResolvedValue(undefined);
  mockedFetchCheckoutContext.mockResolvedValue({ country: 'GB', currency: 'GBP' });
  render(<CheckoutForm {...baseProps} sessionEmail="alice@example.com" />);

  const emailInput = screen.getByLabelText('Email');
  expect(emailInput).toHaveValue('alice@example.com');
  expect(emailInput).toHaveAttribute('readonly');

  await userEvent.setup().type(screen.getByLabelText('Coupon (optional)'), 'ALICE10');
  await userEvent.click(screen.getByRole('button', { name: 'Place order' }));

  await waitFor(() => {
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'alice@example.com' }),
    );
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd web && npx jest src/features/checkout/CheckoutForm.test.tsx -t "session email"`
Expected: FAIL — TS error: `sessionEmail` does not exist on props.

- [ ] **Step 3: Implement**

- Props: `sessionEmail?: string`.
- State init: `const [email, setEmail] = useState(sessionEmail ?? '');`
- Input: add `readOnly={sessionEmail !== undefined}` and `aria-disabled` styling is unnecessary; keep `required`.
- Prefill effect: leave as-is — it keys off `email`, which is now the session email; context loads for it exactly as before.

- [ ] **Step 4: Run to verify it passes**

Run: `cd web && npx jest src/features/checkout/CheckoutForm.test.tsx`
Expected: PASS (all, including the new one).

- [ ] **Step 5: Commit**

```bash
git add web/src/features/checkout/CheckoutForm.tsx web/src/features/checkout/CheckoutForm.test.tsx
git commit -m "feat(web): CheckoutForm accepts read-only session email"
```

---

### Task 4: Full verification

**Files:** none (verification only).

- [ ] **Step 1: Run the full web workspace check**

Run: `cd web && npm run check`
Expected: TS + ESLint + all tests PASS (baseline was 50 tests; expect 50 + 6 new = 56).

- [ ] **Step 2: Manual smoke (optional, needs dev servers)**

Run: `npm run dev:web` (root) with server running; open `localhost:5173`.
Expected: gate modal first; after email → catalog; reload keeps session; checkout email read-only.

- [ ] **Step 3: Commit (if smoke done) any doc touch-ups**

```bash
git add docs/superpowers/specs/2026-12-06-email-gate-design.md
git commit -m "docs: email gate design record"
```
