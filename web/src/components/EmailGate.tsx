import { FormEvent, useState } from 'react';

/**
 * Email gate: shown instead of the catalog until the buyer identifies
 * themselves. The submitted (trimmed) email becomes the session buyer
 * email — App owns persistence and downstream wiring.
 */
export default function EmailGate({
  onSubmit,
}: {
  onSubmit: (email: string) => void;
}) {
  const [email, setEmail] = useState('');

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = email.trim();
    if (trimmed !== '') onSubmit(trimmed);
  }

  return (
    <div className="fixed inset-0 bg-surface-base flex items-center justify-center px-4">
      <div className="bg-surface-base border-border-default w-full max-w-sm rounded-md border p-6">
        <h1 className="text-text-primary mb-1 text-[24px] font-semibold">Welcome</h1>
        <p className="text-text-secondary mb-6 text-sm">
          Enter your email to browse the catalog and place an order.
        </p>
        <form onSubmit={handleSubmit} aria-label="Email gate">
          <label htmlFor="gate-email" className="text-text-secondary mb-1 block text-sm">
            Email
          </label>
          <input
            id="gate-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="border-border-default focus:border-accent w-full rounded-sm px-3 py-2 text-sm focus:outline-none"
            placeholder="you@example.com"
            required
            autoFocus
          />
          <button
            type="submit"
            className="bg-accent hover:bg-accent-hover mt-4 w-full rounded-md px-4 py-2 text-sm font-medium text-white"
          >
            Continue
          </button>
        </form>
      </div>
    </div>
  );
}
