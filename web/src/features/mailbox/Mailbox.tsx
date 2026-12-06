import { useEffect, useState } from 'react';
import { MailboxMessageDto } from '@order-mvp/shared';
import { fetchMailbox } from '../../api';

/**
 * Local mailbox page (S2, REQ-35): lists delivered confirmation emails
 * oldest first. An empty mailbox renders "No messages yet." Delivery
 * happens on the worker; a temporary failure simply delays the message
 * (REQ-36) and is never visible as an error here. When the app passes a
 * session email, the list is scoped to that recipient — one UI serves
 * several demo buyers, and each sees only their own mail.
 */

export default function Mailbox({ sessionEmail }: { sessionEmail?: string }) {
  const [messages, setMessages] = useState<MailboxMessageDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchMailbox(sessionEmail)
      .then((data) => {
        if (!cancelled) setMessages(data.messages);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [sessionEmail]);

  return (
    <section aria-label="Mailbox" className="space-y-6">
      <h2 className="text-text-primary text-[24px] font-semibold">Mailbox</h2>

      {error && (
        <div
          role="alert"
          className="rounded-md border border-status-expired bg-status-expired/10 px-4 py-3 text-sm text-status-expired"
        >
          {error}
        </div>
      )}

      {!messages && !error && (
        <div aria-busy="true" className="space-y-3">
          {[1, 2].map((n) => (
            <div key={n} className="bg-surface-raised h-16 animate-pulse rounded-md" />
          ))}
        </div>
      )}

      {messages && messages.length === 0 && (
        <p className="text-text-secondary text-sm" data-testid="mailbox-empty">
          No messages yet.
        </p>
      )}

      {messages && messages.length > 0 && (
        <ul className="divide-border-default divide-y rounded-md border">
          {messages.map((message) => (
            <li key={message.id} className="px-4 py-3">
              <div className="flex items-center justify-between">
                <p className="text-text-primary text-sm font-medium">{message.to}</p>
                <p className="font-mono text-text-secondary text-xs">
                  {new Date(message.deliveredAt).toLocaleString()}
                </p>
              </div>
              <pre className="text-text-secondary mt-1 whitespace-pre-wrap font-sans text-sm">
                {message.body}
              </pre>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
