import request from 'supertest';
import { Pool } from 'pg';
import { createApp } from './index';
import { closePool, getPool } from './db/pool';
import { runMigrationsInSchema } from './db/test-migrate';
import { FixtureRef, seed } from './db/seed';
import { ManualClock } from './time/clock';
import { expiryService } from './features/notifications/expiry';
import {
  MailboxTransport,
  notificationService,
} from './features/notifications/service';

/**
 * S2 worker integration tests (real Postgres, isolated schema) — expiry and
 * notification ticks with the injected manual clock (AD-2), so no test ever
 * waits the real ten minutes.
 *
 * Covers: expiry past the deadline despite tick delay (REQ-25/26/39), stock
 * released exactly once with a repeat-tick no-op (REQ-27), pending → expired
 * history written by the worker, flaky transport retry with message dedup
 * (REQ-35/36) and payment/order isolation on delivery failure (REQ-37,
 * INV-6).
 */

process.env.DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgres://order_mvp:order_mvp@localhost:5432/order_mvp';

jest.setTimeout(30000);

describe('S2 worker (expiry + notifications)', () => {
  let refs: FixtureRef;
  const schema = `test_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const buyer = 'alice@example.com';

  const checkoutPayload = () => ({
    email: buyer,
    country: 'GB',
    currency: 'GBP',
    lines: [{ productId: refs['product:oak-chair'], qty: 2 }],
  });

  /** Creates a pending order through the real S1 checkout seam. */
  async function createPendingOrder(): Promise<string> {
    const res = await request(createApp()).post('/orders').send(checkoutPayload());
    expect(res.status).toBe(201);
    return res.body.id as string;
  }

  async function adminLogin(): Promise<string> {
    const res = await request(createApp())
      .post('/admin/login')
      .send({ username: 'admin', password: 'admin-demo' });
    expect(res.status).toBe(200);
    return res.body.token as string;
  }

  async function paymentIdOf(orderId: string): Promise<string> {
    const pool = getPool();
    const res = await pool.query<{ id: string }>(
      "SELECT id FROM payments WHERE order_id = $1 AND status IN ('paid', 'refunded')",
      [orderId],
    );
    return res.rows[0]!.id;
  }

  beforeAll(async () => {
    process.env.PG_SEARCH_PATH = schema;
    // The admin pool pins the schema per connection (not via ALTER
    // DATABASE) so parallel jest workers running other spec files never
    // interfere with this suite's schema.
    const adminPool = new Pool({
      connectionString: process.env.DATABASE_URL,
      options: `-c search_path=${schema}`,
    });
    await adminPool.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
    await runMigrationsInSchema(adminPool, schema);
    refs = await seed(adminPool);
    adminPool.end();
  });

  afterAll(async () => {
    const adminPool = new Pool({ connectionString: process.env.DATABASE_URL });
    await adminPool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    adminPool.end();
    delete process.env.PG_SEARCH_PATH;
    await closePool();
  });

  it('expires an unpaid order past its deadline and releases stock exactly once (REQ-25/26/27/39)', async () => {
    const orderId = await createPendingOrder();
    const admin = getPool();

    const before = await admin.query<{ stock: number }>(
      'SELECT stock FROM products WHERE id = $1',
      [refs['product:oak-chair']],
    );
    const stockBefore = before.rows[0]!.stock;

    // The deadline is data (INV-2): pull expires_at behind the injected
    // clock's now instead of waiting ten real minutes (AD-2).
    const clock = new ManualClock('2026-12-06T12:00:00.000Z');
    await admin.query(
      `UPDATE orders
       SET expires_at = $1, created_at = $2
       WHERE id = $3 AND status = 'pending'`,
      [clock.now(), new Date(clock.now().getTime() - 10 * 60_000), orderId],
    );

    const expiry = expiryService(getPool(), clock);
    const firstTick = await expiry.tick();
    expect(firstTick).toBe(1);

    const afterFirst = await admin.query<{ status: string }>(
      'SELECT status FROM orders WHERE id = $1',
      [orderId],
    );
    expect(afterFirst.rows[0]!.status).toBe('expired');

    // Stock restored by exactly the reserved quantity (2 chairs).
    const afterRelease = await admin.query<{ stock: number }>(
      'SELECT stock FROM products WHERE id = $1',
      [refs['product:oak-chair']],
    );
    expect(afterRelease.rows[0]!.stock).toBe(stockBefore + 2);

    const reservations = await admin.query<{ released_at: Date | null }>(
      'SELECT released_at FROM stock_reservations WHERE order_id = $1',
      [orderId],
    );
    expect(reservations.rows[0]!.released_at).not.toBeNull();

    // REQ-27: a repeat tick is a no-op — released_at is set, the guarded
    // UPDATE matches nothing, and stock is not restored a second time.
    const secondTick = await expiry.tick();
    expect(secondTick).toBe(0);
    const afterRepeat = await admin.query<{ stock: number }>(
      'SELECT stock FROM products WHERE id = $1',
      [refs['product:oak-chair']],
    );
    expect(afterRepeat.rows[0]!.stock).toBe(stockBefore + 2);

    const history = await admin.query<{
      from_status: string;
      to_status: string;
      actor: string;
    }>(
      'SELECT from_status, to_status, actor FROM order_status_history WHERE order_id = $1',
      [orderId],
    );
    expect(history.rows[0]).toMatchObject({
      from_status: 'pending',
      to_status: 'expired',
      actor: 'system',
    });
  });

  it('does not expire an order whose deadline is still ahead of the injected clock', async () => {
    const orderId = await createPendingOrder();

    // Park the injected clock before this order's deadline — and before
    // every other order's deadline — so no tick has anything to expire.
    const expiresAt = await getPool().query<{ expires_at: Date }>(
      'SELECT expires_at FROM orders WHERE id = $1',
      [orderId],
    );
    const clock = new ManualClock(
      new Date(expiresAt.rows[0]!.expires_at.getTime() - 60_000),
    );
    const expiry = expiryService(getPool(), clock);

    const ticks = await expiry.tick();
    expect(ticks).toBe(0);

    const row = await getPool().query<{ status: string }>(
      'SELECT status FROM orders WHERE id = $1',
      [orderId],
    );
    expect(row.rows[0]!.status).toBe('pending');
  });

  it('retries a flaky transport on the next tick and delivers exactly one message (REQ-35/36/37)', async () => {
    const orderId = await createPendingOrder();
    const admin = getPool();

    // Pay the order so a queued notification intent exists (REQ-38).
    const pay = await request(createApp())
      .post(`/orders/${orderId}/payments`)
      .send({ outcome: 'success' });
    expect(pay.status).toBe(200);

    // Flaky transport: throws exactly once, then succeeds — a temporary
    // delivery failure (REQ-36).
    let calls = 0;
    const flaky: MailboxTransport = {
      async deliver() {
        calls += 1;
        if (calls === 1) {
          throw new Error('temporary SMTP outage');
        }
      },
    };
    const notifications = notificationService(getPool(), flaky);

    // B.10: the delivery failure is now logged with the intent id; silence
    // the expected log line for this deliberate-failure test (finally: a
    // throwing tick must not leak the spy into the rest of the suite).
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    let firstTick: number;
    try {
      firstTick = await notifications.tick();
    } finally {
      errorSpy.mockRestore();
    }
    expect(firstTick).toBe(0); // failure swallowed; intent stays queued

    const intentsAfterFailure = await admin.query<{ status: string }>(
      'SELECT status FROM notification_intents',
      [],
    );
    expect(intentsAfterFailure.rows[0]!.status).toBe('queued');

    // REQ-37 / INV-6: the failure never touched payment or order state.
    const orderAfterFailure = await admin.query<{ status: string }>(
      'SELECT status FROM orders WHERE id = $1',
      [orderId],
    );
    expect(orderAfterFailure.rows[0]!.status).toBe('paid');

    const secondTick = await notifications.tick();
    expect(secondTick).toBe(1); // retry delivers

    const messages = await admin.query<{ to_email: string; body: string }>(
      'SELECT to_email, body FROM mailbox_messages',
      [],
    );
    expect(messages.rows).toHaveLength(1);
    expect(messages.rows[0]!.to_email).toBe(buyer);
    expect(messages.rows[0]!.body).toContain(orderId.slice(0, 8));

    // Another tick delivers nothing further — the intent is now delivered.
    const thirdTick = await notifications.tick();
    expect(thirdTick).toBe(0);
    const messagesAfter = await admin.query('SELECT * FROM mailbox_messages');
    expect(messagesAfter.rows).toHaveLength(1);
  });

  it('never expires an already-paid order even when its deadline has passed (retro gap C, INV-2)', async () => {
    const orderId = await createPendingOrder();
    const admin = getPool();

    // Pay the order through the real seam, then backdate the deadline as
    // data behind the manual clock — the exact state a regression that
    // broadened the expiry guard would corrupt.
    const pay = await request(createApp())
      .post(`/orders/${orderId}/payments`)
      .send({ outcome: 'success' });
    expect(pay.status).toBe(200);

    // Park the clock at this order's own deadline: no hardcoded date (the
    // suite shares a schema with other tests whose deadlines are real-clock
    // data, and a global tick would otherwise expire them and break the
    // count assertion below).
    const expiresAt = await admin.query<{ expires_at: Date }>(
      'SELECT expires_at FROM orders WHERE id = $1',
      [orderId],
    );
    const clock = new ManualClock(expiresAt.rows[0]!.expires_at);
    await admin.query('UPDATE orders SET expires_at = $1 WHERE id = $2', [
      clock.now(),
      orderId,
    ]);

    const expiry = expiryService(getPool(), clock);
    // The tick is global to the suite's shared schema: a leftover
    // earlier-created pending order (real-clock deadline behind this clock)
    // may legitimately expire here, so neither the count nor the product
    // stock is asserted. The regression under test is pinned by this
    // order's own state.
    await expiry.tick();

    const after = await admin.query<{ status: string }>(
      'SELECT status FROM orders WHERE id = $1',
      [orderId],
    );
    expect(after.rows[0]!.status).toBe('paid');

    // No expired history row was written for this order.
    const history = await admin.query<{ to_status: string }>(
      'SELECT to_status FROM order_status_history WHERE order_id = $1',
      [orderId],
    );
    expect(history.rows).toHaveLength(1);
    expect(history.rows[0]!.to_status).toBe('paid');
  });

  it('still delivers the confirmation email for an order refunded after payment (retro gap E, INV-6)', async () => {
    const orderId = await createPendingOrder();
    const admin = getPool();

    const pay = await request(createApp())
      .post(`/orders/${orderId}/payments`)
      .send({ outcome: 'success' });
    expect(pay.status).toBe(200);

    // Refund through the S3 seam: buyer request + admin confirm. The queued
    // intent predates the refund and the claim has no payment-status filter,
    // so the buyer still receives the confirmation email — exactly once.
    await request(createApp()).post(`/orders/${orderId}/refund-request`);
    const token = await adminLogin();
    const paymentId = await paymentIdOf(orderId);
    const confirm = await request(createApp())
      .post(`/admin/refunds/${paymentId}/confirm`)
      .set('Authorization', `Bearer ${token}`);
    expect(confirm.status).toBe(200);

    // Drain every queued intent (the claim is oldest-first and shared-schema
    // tests may have left their own queued intents behind): a green run must
    // not depend on intra-file execution order.
    const notifications = notificationService(getPool(), { async deliver() {} });
    for (let delivered = await notifications.tick(); delivered > 0; ) {
      delivered = await notifications.tick();
    }

    // Scope to this order's payment: other tests in the shared schema may
    // leave their own (delivered) intents behind.
    const messages = await admin.query<{ to_email: string; body: string }>(
      'SELECT m.to_email, m.body FROM mailbox_messages m JOIN notification_intents ni ON ni.id = m.intent_id WHERE ni.payment_id = $1',
      [paymentId],
    );
    expect(messages.rows).toHaveLength(1);
    expect(messages.rows[0]!.to_email).toBe(buyer);
    expect(messages.rows[0]!.body).toContain(orderId.slice(0, 8));

    const intents = await admin.query<{ status: string; payment_id: string }>(
      'SELECT status, payment_id FROM notification_intents WHERE payment_id = $1',
      [paymentId],
    );
    expect(intents.rows).toHaveLength(1);
    expect(intents.rows[0]!.payment_id).toBe(paymentId);
    expect(intents.rows[0]!.status).toBe('delivered');
  });
});
