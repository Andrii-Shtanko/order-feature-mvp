import { MigrationBuilder } from 'node-pg-migrate';

/**
 * 0003_refunds — S3 schema.
 *
 * Adds the single-request full-refund flag on `payments`:
 * - `refund_requested_at` — nullable; NULL until the buyer requests a full
 *   refund from the confirmation session (REQ-47). The flag is the INV-9
 *   marker: exactly one request per order — a repeat request is rejected
 *   when the column is already set, and the admin refund confirm seam
 *   (`POST /admin/refunds/:paymentId/confirm`) requires it (INV-9/11).
 *
 * No other behavior changes: expiry, payment and notification state are
 * untouched (plan boundary).
 */

export const migration = {
  up: (pgm: MigrationBuilder): void => {
    pgm.sql(`
      ALTER TABLE payments
        ADD COLUMN refund_requested_at TIMESTAMPTZ NULL;
    `);
  },
  down: (pgm: MigrationBuilder): void => {
    pgm.sql(`
      ALTER TABLE payments
        DROP COLUMN IF EXISTS refund_requested_at;
    `);
  },
};
