import { FormEvent, useState } from 'react';
import { adminLogin } from '../../api';

/**
 * Admin login screen (REQ-42): demo credentials exchanged for a bearer
 * token. Failures show one neutral message — the form never reveals
 * whether the username or the password was wrong.
 */
export default function AdminLogin({ onLogin }: { onLogin: (token: string) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const { token } = await adminLogin(username, password);
      onLogin(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section aria-label="Admin login" className="mx-auto max-w-sm space-y-4">
      <h2 className="text-text-primary text-[24px] font-semibold">Admin login</h2>
      {error && (
        <div
          role="alert"
          className="rounded-md border border-status-expired bg-status-expired/10 px-4 py-3 text-sm text-status-expired"
        >
          {error}
        </div>
      )}
      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label htmlFor="admin-username" className="text-text-secondary mb-1 block text-sm">
            Username
          </label>
          <input
            id="admin-username"
            type="text"
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="border-border-default rounded-sm w-full rounded-md border px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label htmlFor="admin-password" className="text-text-secondary mb-1 block text-sm">
            Password
          </label>
          <input
            id="admin-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="border-border-default rounded-sm w-full rounded-md border px-3 py-2 text-sm"
          />
        </div>
        <button
          type="submit"
          data-testid="admin-login-submit"
          disabled={submitting}
          className="bg-accent hover:bg-accent-hover rounded-md px-4 py-2 text-sm font-medium text-white disabled:bg-[#94A3B8]"
        >
          {submitting ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </section>
  );
}
