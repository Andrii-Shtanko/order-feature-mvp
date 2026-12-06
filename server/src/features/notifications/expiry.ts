import { Pool, PoolClient } from 'pg';
import { Clock } from '../../time/clock';

/**
 * Expiry worker service (S2, AD-1): one tick expires unpaid orders whose
 * deadline has passed on the injected clock and releases their reserved
 * stock exactly once.
 *
 * The deadline is data (`orders.expires_at`), so a delayed tick changes
 * nothing about the outcome — the order still becomes `expired` (REQ-26,
 * REQ-39), independent of any open browser.
 */

export class ExpiryService {
  constructor(
    private readonly pool: Pool,
    private readonly clock: Clock,
  ) {}

  /**
   * One worker expiry tick. Returns the number of orders transitioned to
   * `expired` by this tick.
   */
  async tick(): Promise<number> {
    const client = await this.pool.connect();
    try {
      return await this.tickInTransaction(client);
    } finally {
      client.release();
    }
  }

  private async tickInTransaction(client: PoolClient): Promise<number> {
    try {
      await client.query('BEGIN');
      const now = this.clock.now();

      // Guarded transition: only still-`pending` orders past their deadline
      // flip to `expired` (REQ-26/39). The UPDATE returns the ids it
      // actually transitioned, so an already-expired order is never touched
      // twice (repeat tick no-op).
      const expired = await client.query<{ id: string }>(
        `UPDATE orders
         SET status = 'expired'
         WHERE status = 'pending' AND expires_at <= $1
         RETURNING id`,
        [now],
      );

      for (const row of expired.rows) {
        await client.query(
          `INSERT INTO order_status_history (order_id, from_status, to_status, changed_at, actor)
           VALUES ($1, 'pending', 'expired', $2, 'system')`,
          [row.id, now],
        );
        // REQ-27: release reserved units exactly once — the guard on
        // released_at IS NULL makes a repeat tick a no-op, and the returned
        // ids let us restore the stock the reservation took at checkout.
        const released = await client.query<{
          product_id: string;
          qty: number;
        }>(
          `UPDATE stock_reservations
           SET released_at = $2
           WHERE order_id = $1 AND released_at IS NULL
           RETURNING product_id, qty`,
          [row.id, now],
        );
        for (const reservation of released.rows) {
          await client.query(
            `UPDATE products
             SET stock = stock + $1
             WHERE id = $2`,
            [reservation.qty, reservation.product_id],
          );
        }
      }

      await client.query('COMMIT');
      return expired.rows.length;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    }
  }
}

export function expiryService(pool: Pool, clock: Clock): ExpiryService {
  return new ExpiryService(pool, clock);
}
