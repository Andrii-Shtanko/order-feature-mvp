import request from 'supertest';
import { createApp } from '../../index';
import { getPool } from '../../db/pool';
import { createIntegrationHarness, IntegrationHarness } from '../../testing/harness';
import { notificationService, PostgresMailboxTransport } from '../notifications/service';

/**
 * S2 payment API integration tests (real Postgres, isolated schema).
 * Covers the I/O matrix: success before expiry (REQ-28/33), idempotent
 * repeat (REQ-32/INV-1), late rejection (REQ-29/INV-3), simulated failure
 * + retry (REQ-30/31), stock-restore release (REQ-27) via the worker tick,
 * and notification intent durability (REQ-34/38).
 */

describe('S2 payments API', () => {
  let harness: IntegrationHarness;
  const refs = () => harness.refs;

  beforeAll(async () => {
    harness = await createIntegrationHarness();
  });

  afterAll(async () => {
    await harness.teardown();
  });

  async function createPendingOrder(
    overrides: Record<string, unknown> = {},
  ): Promise<{ id: string; expiresAt: string }> {
    return harness.createPendingOrder(overrides);
  }

  it('pays a pending order before expiry: paid snapshot, reservation consumed, intent queued (REQ-28/33/34/38)', async () => {
    const order = await createPendingOrder();
    const admin = getPool();

    const res = await request(createApp())
      .post(`/orders/${order.id}/payments`)
      .send({ outcome: 'success' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'paid', paymentStatus: 'paid' });

    const reservations = await admin.query(
      'SELECT * FROM stock_reservations WHERE order_id = $1',
      [order.id],
    );
    expect(reservations.rows).toHaveLength(0);

    // REQ-33: the stock decrement made at S1 reservation becomes permanent
    // — products.stock reflects exactly the reserved quantity.
    const stock = await admin.query<{ stock: number }>(
      'SELECT stock FROM products WHERE id = $1',
      [refs()['product:bt-speaker']],
    );
    expect(stock.rows[0]!.stock).toBe(40 - 2);

    const payments = await admin.query(
      "SELECT id, status FROM payments WHERE order_id = $1 AND status = 'paid'",
      [order.id],
    );
    expect(payments.rows).toHaveLength(1);

    const intents = await admin.query(
      "SELECT status FROM notification_intents WHERE payment_id = $1",
      [payments.rows[0]!.id],
    );
    expect(intents.rows[0]!.status).toBe('queued');

    const history = await admin.query(
      'SELECT from_status, to_status, actor FROM order_status_history WHERE order_id = $1',
      [order.id],
    );
    expect(history.rows[0]).toMatchObject({
      from_status: 'pending',
      to_status: 'paid',
      actor: 'buyer',
    });
  });

  it('returns the same success on repeat with exactly one payment row (REQ-32, INV-1)', async () => {
    const order = await createPendingOrder();

    const first = await request(createApp())
      .post(`/orders/${order.id}/payments`)
      .send({ outcome: 'success' });
    const repeat = await request(createApp())
      .post(`/orders/${order.id}/payments`)
      .send({ outcome: 'success' });

    expect(first.status).toBe(200);
    expect(repeat.status).toBe(200);
    expect(repeat.body.id).toBe(first.body.id);
    expect(repeat.body.paymentStatus).toBe('paid');

    const admin = getPool();
    const payments = await admin.query(
      "SELECT * FROM payments WHERE order_id = $1 AND status = 'paid'",
      [order.id],
    );
    expect(payments.rows).toHaveLength(1);
  });

  it('rejects a late payment with 409 and records no payment row (REQ-29, INV-3)', async () => {
    const order = await createPendingOrder();
    const admin = getPool();
    // Deadline is data (INV-2): move expires_at into the past without any
    // worker tick, so the rejection depends on the deadline, not the worker.
    await admin.query('UPDATE orders SET expires_at = now() - interval \'1 second\' WHERE id = $1', [
      order.id,
    ]);

    const res = await request(createApp())
      .post(`/orders/${order.id}/payments`)
      .send({ outcome: 'success' });

    expect(res.status).toBe(409);
    expect(JSON.stringify(res.body)).toContain('expired');

    const payments = await admin.query('SELECT * FROM payments WHERE order_id = $1', [
      order.id,
    ]);
    expect(payments.rows).toHaveLength(0);
  });

  it('rejects a late payment with 409 regardless of outcome: failure also conflicts (REQ-29, INV-3, retro gap D)', async () => {
    const order = await createPendingOrder();
    const admin = getPool();
    // Same deadline-is-data setup as the success case above: INV-3 applies
    // to any outcome. assertPayable() must fire before the 422 failure
    // copy, or the buyer would be invited to retry a dead order.
    await admin.query("UPDATE orders SET expires_at = now() - interval '1 second' WHERE id = $1", [
      order.id,
    ]);

    const res = await request(createApp())
      .post(`/orders/${order.id}/payments`)
      .send({ outcome: 'failure' });

    expect(res.status).toBe(409);
    expect(JSON.stringify(res.body)).toContain('expired');

    const payments = await admin.query('SELECT * FROM payments WHERE order_id = $1', [
      order.id,
    ]);
    expect(payments.rows).toHaveLength(0);
  });

  it('rejects payment on an already-expired order with 409 (REQ-29)', async () => {
    const order = await createPendingOrder();
    const admin = getPool();
    await admin.query("UPDATE orders SET status = 'expired' WHERE id = $1", [order.id]);

    const res = await request(createApp())
      .post(`/orders/${order.id}/payments`)
      .send({ outcome: 'success' });

    expect(res.status).toBe(409);
    const payments = await admin.query('SELECT * FROM payments WHERE order_id = $1', [
      order.id,
    ]);
    expect(payments.rows).toHaveLength(0);

    const buyerView = await request(createApp()).get(`/orders/${order.id}`);
    expect(buyerView.status).toBe(200);
    expect(buyerView.body).toMatchObject({ status: 'expired', paymentStatus: 'expired' });
  });

  it('returns the existing success on a repeat request even after expires_at passes (REQ-32, review #2)', async () => {
    const order = await createPendingOrder();
    const admin = getPool();

    const first = await request(createApp())
      .post(`/orders/${order.id}/payments`)
      .send({ outcome: 'success' });
    expect(first.status).toBe(200);

    // Backdate the deadline as data (INV-2) — the idempotent pre-check runs
    // BEFORE the INV-3 deadline check, so the recorded success still stands.
    await admin.query(
      "UPDATE orders SET expires_at = now() - interval '1 hour' WHERE id = $1",
      [order.id],
    );

    const repeat = await request(createApp())
      .post(`/orders/${order.id}/payments`)
      .send({ outcome: 'success' });
    expect(repeat.status).toBe(200);
    expect(repeat.body.paymentStatus).toBe('paid');
    expect(repeat.body.id).toBe(order.id);

    const payments = await admin.query(
      "SELECT * FROM payments WHERE order_id = $1 AND status = 'paid'",
      [order.id],
    );
    expect(payments.rows).toHaveLength(1);
  });

  it('rejects a failure outcome on an already-paid order with 409 (review #2)', async () => {
    const order = await createPendingOrder();
    const admin = getPool();

    const paid = await request(createApp())
      .post(`/orders/${order.id}/payments`)
      .send({ outcome: 'success' });
    expect(paid.status).toBe(200);

    const res = await request(createApp())
      .post(`/orders/${order.id}/payments`)
      .send({ outcome: 'failure' });
    expect(res.status).toBe(409);

    // Exactly one successful payment still recorded (INV-1).
    const payments = await admin.query(
      "SELECT * FROM payments WHERE order_id = $1 AND status = 'paid'",
      [order.id],
    );
    expect(payments.rows).toHaveLength(1);
  });

  it('reflected in the buyer order view: refetched snapshot reports paymentStatus paid (review #1)', async () => {
    const order = await createPendingOrder();

    const before = await request(createApp()).get(`/orders/${order.id}`);
    expect(before.status).toBe(200);
    expect(before.body.paymentStatus).toBe('pending');

    const paid = await request(createApp())
      .post(`/orders/${order.id}/payments`)
      .send({ outcome: 'success' });
    expect(paid.status).toBe(200);

    const refetched = await request(createApp()).get(`/orders/${order.id}`);
    expect(refetched.status).toBe(200);
    expect(refetched.body.status).toBe('paid');
    expect(refetched.body.paymentStatus).toBe('paid');
  });

  it('keeps the order pending on simulated failure and allows a retry that succeeds (REQ-30/31)', async () => {
    const order = await createPendingOrder();
    const admin = getPool();

    const failed = await request(createApp())
      .post(`/orders/${order.id}/payments`)
      .send({ outcome: 'failure' });

    expect(failed.status).toBe(422);
    expect(failed.body.error).toBe(
      'Payment failed. You can try again until the order expires.',
    );

    const afterFailure = await admin.query('SELECT status FROM orders WHERE id = $1', [
      order.id,
    ]);
    expect(afterFailure.rows[0]!.status).toBe('pending');
    const paymentsAfterFailure = await admin.query(
      'SELECT * FROM payments WHERE order_id = $1',
      [order.id],
    );
    expect(paymentsAfterFailure.rows).toHaveLength(0);

    const retry = await request(createApp())
      .post(`/orders/${order.id}/payments`)
      .send({ outcome: 'success' });
    expect(retry.status).toBe(200);
    expect(retry.body.paymentStatus).toBe('paid');
  });

  it('returns 404 for an unknown order id and 400 for a malformed body', async () => {
    const missing = await request(createApp())
      .post('/orders/99999999-9999-9999-9999-999999999999/payments')
      .send({ outcome: 'success' });
    expect(missing.status).toBe(404);

    const malformed = await request(createApp())
      .post('/orders/not-a-uuid/payments')
      .send({ outcome: 'success' });
    expect(malformed.status).toBe(404);

    const badOutcome = await createPendingOrder();
    const res = await request(createApp())
      .post(`/orders/${badOutcome.id}/payments`)
      .send({ outcome: 'bogus' });
    expect(res.status).toBe(400);
  });

  // GET /mailbox recipient scoping: the demo inbox serves several buyers
  // behind one UI, so a viewer with a session email sees only their own mail.
  describe('GET /mailbox scoping', () => {
    it('returns only the requested recipient’s messages when ?email= is passed', async () => {
      const notifications = notificationService(getPool(), new PostgresMailboxTransport(getPool()));

      // Two buyers pay two different orders. The schema is shared with the
      // earlier tests in this file, so their queued intents deliver here
      // too — tick() >= 2, and the assertions below scope by recipient.
      const aliceOrder = await createPendingOrder({ email: 'alice@example.com' });
      const brendanOrder = await createPendingOrder({ email: 'brendan@example.com' });
      for (const order of [aliceOrder, brendanOrder]) {
        const paid = await request(createApp())
          .post(`/orders/${order.id}/payments`)
          .send({ outcome: 'success' });
        expect(paid.status).toBe(200);
      }
      expect(await notifications.tick()).toBeGreaterThanOrEqual(2);

      // Earlier tests in this file also mailed alice — the count is not
      // fixed, but every returned message must belong to the recipient.
      const alice = await request(createApp()).get('/mailbox?email=alice@example.com');
      expect(alice.status).toBe(200);
      expect(alice.body.messages.length).toBeGreaterThanOrEqual(1);
      for (const message of alice.body.messages) {
        expect(message.to).toBe('alice@example.com');
      }

      const brendan = await request(createApp()).get('/mailbox?email=brendan@example.com');
      expect(brendan.status).toBe(200);
      expect(brendan.body.messages).toHaveLength(1);
      expect(brendan.body.messages[0].to).toBe('brendan@example.com');
    });

    it('returns the full mailbox when no ?email= is passed (demo seam stays whole)', async () => {
      const notifications = notificationService(getPool(), new PostgresMailboxTransport(getPool()));
      const order = await createPendingOrder({ email: 'alice@example.com' });
      const paid = await request(createApp())
        .post(`/orders/${order.id}/payments`)
        .send({ outcome: 'success' });
      expect(paid.status).toBe(200);
      expect(await notifications.tick()).toBe(1);

      const all = await request(createApp()).get('/mailbox');
      expect(all.status).toBe(200);
      expect(all.body.messages.length).toBeGreaterThanOrEqual(1);
      expect(all.body.messages.some((m: { to: string }) => m.to === 'alice@example.com')).toBe(
        true,
      );
    });
  });
});
