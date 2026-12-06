import { MigrationBuilder } from 'node-pg-migrate';

/**
 * 0004_order_status_notifications — status-change notifications for buyers.
 *
 * Generalizes the notification outbox beyond payment confirmations:
 * - `payment_id` becomes nullable — an intent may now describe an order
 *   transition instead of a payment;
 * - `kind` distinguishes the two intents ('order_confirmation' default keeps
 *   every existing row and code path unchanged);
 * - `order_id` links a status-change intent to its order (the buyer email
 *   and the letter body are composed from the order at delivery time).
 *
 * Dedup and retry semantics are inherited unchanged: mailbox_messages
 * keeps its unique intent_id, a throwing transport leaves the intent
 * queued for the next tick.
 */

export const migration = {
  up: (pgm: MigrationBuilder): void => {
    pgm.sql(`
      ALTER TABLE notification_intents
        ALTER COLUMN payment_id DROP NOT NULL,
        ADD COLUMN kind TEXT NOT NULL DEFAULT 'order_confirmation'
          CHECK (kind IN ('order_confirmation', 'order_status_changed')),
        ADD COLUMN order_id UUID NULL REFERENCES orders(id),
        ADD COLUMN status_at_creation TEXT NULL;
    `);
  },
  down: (pgm: MigrationBuilder): void => {
    pgm.sql(`
      ALTER TABLE notification_intents
        DROP COLUMN IF EXISTS status_at_creation,
        DROP COLUMN IF EXISTS order_id,
        DROP COLUMN IF EXISTS kind,
        ALTER COLUMN payment_id SET NOT NULL;
    `);
  },
};
