import { useEffect, useRef, useState } from 'react';
import { fetchMailbox } from '../api';

/**
 * New-mail toast: polls the session-scoped mailbox every POLL_INTERVAL_MS
 * and surfaces one dismissible toast when a message the viewer has not
 * seen before is delivered. The first load seeds "last seen" without
 * toasting — those are old mail. A failed poll just delays: the next tick
 * retries, and dedup by top message id keeps the toast single-shot.
 *
 * UI-level convenience only: the mailbox data itself always comes from the
 * server, and the Mailbox page refetches independently on entry.
 */

const POLL_INTERVAL_MS = 10_000;

export function useMailboxNotifications(sessionEmail?: string): {
  toast: string | null;
  dismissToast: () => void;
  /** Acknowledge and clear the toast (the app navigates to Mailbox alongside). */
  openMailbox: () => void;
} {
  const [toast, setToast] = useState<string | null>(null);
  // Top message id from the most recent successful poll; null until the
  // first load has seeded it.
  const lastSeenTopId = useRef<string | null>(null);

  useEffect(() => {
    if (!sessionEmail) return undefined;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    async function poll() {
      try {
        const data = await fetchMailbox(sessionEmail);
        if (cancelled) return;
        // The mailbox is ordered oldest first (server ORDER BY delivered_at),
        // so the newest message is the LAST element — the one that changes
        // when fresh mail arrives.
        const newest = data.messages[data.messages.length - 1]?.id ?? null;
        // First successful poll seeds the marker — old mail never toasts.
        if (
          lastSeenTopId.current !== null &&
          newest !== null &&
          newest !== lastSeenTopId.current
        ) {
          setToast('You have a new notification.');
        }
        if (newest !== null) lastSeenTopId.current = newest;
      } catch {
        /* temporary failure — the next tick retries (REQ-36 spirit) */
      } finally {
        if (!cancelled) {
          timer = setTimeout(poll, POLL_INTERVAL_MS);
        }
      }
    }

    void poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [sessionEmail]);

  return {
    toast,
    dismissToast: () => setToast(null),
    // Clicking the toast acknowledges it — the same marker the poll uses —
    // so the same message never toasts again.
    openMailbox: () => setToast(null),
  };
}
