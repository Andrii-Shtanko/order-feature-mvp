import { Pool } from 'pg';
import { MailboxMessageDto } from '@order-mvp/shared';

/**
 * Worker-side notification delivery (S2, AD-1).
 *
 * The worker claims one `queued` intent at a time with
 * `FOR UPDATE SKIP LOCKED` so multiple worker instances never deliver the
 * same intent (OKR-2), composes the email body, hands it to the
 * injectable `MailboxTransport`, and records the message with
 * `ON CONFLICT (intent_id) DO NOTHING` (OQ-3) plus `status = 'delivered'`
 * in the same transaction — a retry after a transport failure can never
 * create a second message (REQ-36).
 *
 * Delivery failure rolls the claim back: the intent simply stays `queued`
 * for the next tick, and payment/order state is untouched (REQ-37, INV-6).
 */

/** The transport seam the worker delivers through. Injectable for tests. */
export interface MailboxTransport {
  /**
   * Delivers one message. Throwing models a temporary delivery failure;
   * the caller rolls back and the intent stays queued for a retry.
   */
  deliver(message: { to: string; body: string }): Promise<void>;
}

/** Postgres-backed default transport: the local mailbox seam. */
export class PostgresMailboxTransport implements MailboxTransport {
  constructor(private readonly pool: Pool) {}

  async deliver(message: { to: string; body: string }): Promise<void> {
    // The transport is the seam that would talk to an email provider in a
    // real system; locally it just hands the message back for persistence.
    void message;
  }
}

/** Composes the confirmation-email body from the order data. */
export function composeEmailBody(input: {
  orderId: string;
  total: string;
  currency: string;
  lines: Array<{ name: string; qty: number }>;
}): string {
  const lineText = input.lines.map((l) => `- ${l.qty} x ${l.name}`).join('\n');
  return (
    `Thanks for your order ${input.orderId.slice(0, 8)}.\n` +
    `${lineText}\n` +
    `Total: ${input.total} ${input.currency}. Your order is confirmed.`
  );
}

const STATUS_LINES: Record<string, string> = {
  processing: 'Your order is now being prepared.',
  completed: 'Your order has been completed. Thank you!',
};

/** Composes the status-change-email body an admin transition sends. */
export function composeStatusEmailBody(input: {
  orderId: string;
  status: string;
}): string {
  const what = STATUS_LINES[input.status] ?? `Your order status changed to ${input.status}.`;
  return `Order ${input.orderId.slice(0, 8)} update.\n${what}`;
}

export class NotificationService {
  constructor(
    private readonly pool: Pool,
    private readonly transport: MailboxTransport,
  ) {}

  /**
   * One worker notification tick: claims and delivers every queued intent
   * currently visible, one transaction per intent. Returns the number of
   * intents delivered.
   */
  async tick(): Promise<number> {
    let delivered = 0;
    for (;;) {
      // claimAndDeliver resolves false when no queued intent remains.
      const progressed = await this.deliverNextQueued();
      if (!progressed) break;
      delivered += 1;
    }
    return delivered;
  }

  /**
   * Claims the oldest queued intent (FOR UPDATE OF ni SKIP LOCKED —
   * multi-instance safe, OKR-2), delivers through the transport, and marks
   * delivered — all in one transaction. A transport throw rolls the claim
   * back so the intent stays queued for the next tick.
   */
  private async deliverNextQueued(): Promise<boolean> {
    const client = await this.pool.connect();
    let currentIntentId: string | null = null;
    try {
      await client.query('BEGIN');

      // Claim the oldest queued intent of either kind: payment-backed
      // intents resolve their order through the payment; status-change
      // intents carry order_id directly (migration 0004).
      const claimed = await client.query<{
        intent_id: string;
        kind: string;
        order_id: string | null;
        status_at_creation: string | null;
      }>(
        `SELECT ni.id AS intent_id, ni.kind, ni.status_at_creation,
                COALESCE(p.order_id, ni.order_id) AS order_id
         FROM notification_intents ni
         LEFT JOIN payments p ON p.id = ni.payment_id
         WHERE ni.status = 'queued'
         ORDER BY ni.created_at
         FOR UPDATE OF ni SKIP LOCKED
         LIMIT 1`,
      );
      const row = claimed.rows[0];
      if (!row || !row.order_id) {
        await client.query('ROLLBACK');
        return false;
      }
      currentIntentId = row.intent_id;

      const detail = await client.query<{
        email: string;
        currency: string;
        total: string | null;
        status: string;
      }>(
        `SELECT c.email, o.currency, o.status,
                (SELECT SUM(ol.line_total) FROM order_lines ol WHERE ol.order_id = o.id) AS total
         FROM orders o
         JOIN customers c ON c.id = o.customer_id
         WHERE o.id = $1`,
        [row.order_id],
      );
      const info = detail.rows[0]!;
      const lines = await client.query<{ name: string; qty: number }>(
        `SELECT p.name, ol.qty
         FROM order_lines ol
         JOIN products p ON p.id = ol.product_id
         WHERE ol.order_id = $1
         ORDER BY ol.id`,
        [row.order_id],
      );
      // The status-change letter reports the transition captured at intent
      // creation — by delivery time the order may have moved on again.
      const message =
        row.kind === 'order_status_changed'
          ? {
              to: info.email,
              body: composeStatusEmailBody({
                orderId: row.order_id,
                status: row.status_at_creation ?? info.status,
              }),
            }
          : {
              to: info.email,
              body: composeEmailBody({
                orderId: row.order_id,
                total: Number(info.total ?? 0).toFixed(2),
                currency: info.currency,
                lines: lines.rows,
              }),
            };

      // REQ-36: a throwing transport models a temporary delivery failure —
      // the ROLLBACK below leaves the intent queued for the next tick, and
      // payment/order state is untouched (REQ-37, INV-6).
      await this.transport.deliver(message);

      // OQ-3: dedup at the DB level — a retried intent can never create a
      // second mailbox message.
      await client.query(
        `INSERT INTO mailbox_messages (intent_id, to_email, body)
         VALUES ($1, $2, $3)
         ON CONFLICT (intent_id) DO NOTHING`,
        [row.intent_id, message.to, message.body],
      );
      await client.query(
        `UPDATE notification_intents SET status = 'delivered'
         WHERE id = $1 AND status = 'queued'`,
        [row.intent_id],
      );

      await client.query('COMMIT');
      return true;
    } catch (err) {
      // Temporary delivery failure (B.10): roll back, stay queued, retry on
      // the next tick — but never swallow the error silently; the intent id
      // is logged so a poison intent can be traced.
      console.error(
        `[notifications] delivery failed for intent ${currentIntentId ?? 'unknown'}:`,
        err,
      );
      await client.query('ROLLBACK');
      return false;
    } finally {
      client.release();
    }
  }
}

/** Maps a delivered mailbox row onto the read-side DTO (REQ-35). */
export function toMailboxMessage(row: {
  id: string;
  to_email: string;
  body: string;
  delivered_at: Date;
}): MailboxMessageDto {
  return {
    id: row.id,
    to: row.to_email,
    body: row.body,
    deliveredAt: row.delivered_at.toISOString(),
  };
}

export function notificationService(
  pool: Pool,
  transport: MailboxTransport,
): NotificationService {
  return new NotificationService(pool, transport);
}
