import { MigrationBuilder } from 'node-pg-migrate';

/**
 * 0002_payments_notifications — S2 schema.
 *
 * Adds the payment seam and the worker-side delivery tables from the arch
 * data schema:
 * - `payments` with the partial unique index on successful outcomes, making
 *   a duplicate success impossible at the DB level (OQ-2, INV-1, REQ-28/32).
 * - `notification_intents` — the durable outbox row written in the same
 *   transaction as the payment success (REQ-38, INV-6).
 * - `mailbox_messages` with a unique `intent_id` so a delivery retry never
 *   duplicates a message (OQ-3, REQ-35/36).
 * - `order_status_history` — append-only transition log (worker writes the
 *   pending → expired transition; payment writes pending → paid).
 * - `stock_reservations.released_at` — nullable marker used by the expiry
 *   worker's guarded "release exactly once" UPDATE (REQ-27, REQ-33).
 */

export const migration = {
  up: (pgm: MigrationBuilder): void => {
    pgm.sql(`
    CREATE TABLE payments (
      id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      order_id      UUID NOT NULL REFERENCES orders(id),
      status        TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'paid', 'refunded')),
      paid_at       TIMESTAMPTZ,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    /* OQ-2 / INV-1: at most one successful (paid|refunded) payment per
     * order — the DB itself rejects a second success row. */
    CREATE UNIQUE INDEX payments_one_success_per_order
      ON payments (order_id)
      WHERE status IN ('paid', 'refunded');

    CREATE TABLE notification_intents (
      id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      payment_id    UUID NOT NULL REFERENCES payments(id),
      status        TEXT NOT NULL DEFAULT 'queued'
                    CHECK (status IN ('queued', 'delivered')),
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE INDEX notification_intents_queued_idx
      ON notification_intents (status)
      WHERE status = 'queued';

    CREATE TABLE mailbox_messages (
      id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      intent_id     UUID NOT NULL UNIQUE REFERENCES notification_intents(id),
      to_email      TEXT NOT NULL,
      body          TEXT NOT NULL,
      delivered_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE TABLE order_status_history (
      id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      order_id      UUID NOT NULL REFERENCES orders(id),
      from_status   TEXT NOT NULL,
      to_status     TEXT NOT NULL,
      changed_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
      actor         TEXT NOT NULL
    );

    /* REQ-27: release marker. NULL = still reserved; the worker's release
     * UPDATE is guarded with WHERE released_at IS NULL so a repeat tick is
     * a no-op. */
    ALTER TABLE stock_reservations
      ADD COLUMN released_at TIMESTAMPTZ NULL;
    `);
  },
  down: (pgm: MigrationBuilder): void => {
    pgm.sql(`
      ALTER TABLE stock_reservations DROP COLUMN IF EXISTS released_at;
      DROP TABLE IF EXISTS order_status_history;
      DROP TABLE IF EXISTS mailbox_messages;
      DROP TABLE IF EXISTS notification_intents;
      DROP TABLE IF EXISTS payments;
    `);
  },
};
