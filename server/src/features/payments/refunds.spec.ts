import request from 'supertest';
import { Pool } from 'pg';
import { createApp } from '../../index';
import { seed, FixtureRef } from '../../db/seed';
import { runMigrationsInSchema } from '../../db/test-migrate';
import { closePool, getPool } from '../../db/pool';
import { resetAdminSessions } from '../admin/auth';
import { OrderSnapshotDto } from '@order-mvp/shared';

/**
 * S3 refund flow integration tests against a real Postgres (docker
 * compose), isolated per-run via a throwaway schema pinned with
 * PG_SEARCH_PATH (same harness as payments/api.spec.ts).
 *
 * Covers the plan's I/O matrix buyer-side: refund request eligibility
 * (REQ-47/48), one request per order (INV-9), rejection in non-paid order
 * states, and the refunded path end-to-end including unchanged counters
 * (REQ-53) and untouched notification behavior (plan boundary: a refund
 * never creates intents or emails).
 */

process.env.DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgres://order_mvp:order_mvp@localhost:5432/order_mvp';

jest.setTimeout(30000);

describe('S3 refunds (integration)', () => {
  let adminPool: Pool;
  let refs: FixtureRef;
  const schema = `test_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const aliceEmail = 'alice@example.com';

  const checkoutPayload = () => ({
    email: aliceEmail,
    country: 'GB',
    currency: 'GBP',
    lines: [{ productId: refs['product:bt-speaker'], qty: 1 }],
  });

  const createPendingOrder = async (): Promise<{ id: string; expiresAt: string }> => {
    const res = await request(createApp()).post('/orders').send(checkoutPayload());
    expect(res.status).toBe(201);
    return { id: res.body.id, expiresAt: res.body.expiresAt };
  };

  const createPaidOrder = async (): Promise<OrderSnapshotDto> => {
    const order = await createPendingOrder();
    const res = await request(createApp())
      .post(`/orders/${order.id}/payments`)
      .send({ outcome: 'success' });
    expect(res.status).toBe(200);
    return res.body as OrderSnapshotDto;
  };

  const login = async (): Promise<string> => {
    const res = await request(createApp())
      .post('/admin/login')
      .send({ username: 'admin', password: 'admin-demo' });
    expect(res.status).toBe(200);
    return res.body.token as string;
  };

  beforeAll(async () => {
    process.env.PG_SEARCH_PATH = schema;
    adminPool = new Pool({
      connectionString: process.env.DATABASE_URL,
      options: `-c search_path=${schema}`,
    });
    await adminPool.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
    await runMigrationsInSchema(adminPool, schema);
    refs = await seed(adminPool);
    adminPool.end();
    process.env.PG_SEARCH_PATH = schema;
  });

  beforeEach(() => {
    resetAdminSessions();
  });

  afterAll(async () => {
    adminPool = new Pool({ connectionString: process.env.DATABASE_URL });
    await adminPool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    adminPool.end();
    await closePool();
    delete process.env.PG_SEARCH_PATH;
  });

  const paymentIdOf = async (orderId: string): Promise<string> => {
    const pool = getPool();
    const res = await pool.query<{ id: string }>(
      "SELECT id FROM payments WHERE order_id = $1 AND status IN ('paid', 'refunded')",
      [orderId],
    );
    return res.rows[0]!.id;
  };

  describe('POST /orders/:id/refund-request (REQ-47/48, INV-9)', () => {
    it('registers the first request on a paid order (REQ-47)', async () => {
      const paid = await createPaidOrder();
      const res = await request(createApp()).post(`/orders/${paid.id}/refund-request`);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ refundRequested: true });

      // The flag is persisted on the payment row.
      const pool = getPool();
      const rows = await pool.query<{ refund_requested_at: Date | null }>(
        'SELECT refund_requested_at FROM payments WHERE order_id = $1',
        [paid.id],
      );
      expect(rows.rows[0]!.refund_requested_at).not.toBeNull();
    });

    it('rejects a repeat request with 409 (INV-9)', async () => {
      const paid = await createPaidOrder();
      const first = await request(createApp()).post(`/orders/${paid.id}/refund-request`);
      expect(first.status).toBe(200);
      const repeat = await request(createApp()).post(`/orders/${paid.id}/refund-request`);
      expect(repeat.status).toBe(409);
    });

    it('accepts requests for order states paid, processing and completed (REQ-48)', async () => {
      const token = await login();

      // paid
      const paid = await createPaidOrder();
      const paidReq = await request(createApp()).post(`/orders/${paid.id}/refund-request`);
      expect(paidReq.status).toBe(200);

      // processing
      const processing = await createPaidOrder();
      await request(createApp())
        .post(`/admin/orders/${processing.id}/transitions`)
        .set('Authorization', `Bearer ${token}`)
        .send({ to: 'processing' });
      const processingReq = await request(createApp()).post(
        `/orders/${processing.id}/refund-request`,
      );
      expect(processingReq.status).toBe(200);

      // completed
      const completed = await createPaidOrder();
      await request(createApp())
        .post(`/admin/orders/${completed.id}/transitions`)
        .set('Authorization', `Bearer ${token}`)
        .send({ to: 'processing' });
      await request(createApp())
        .post(`/admin/orders/${completed.id}/transitions`)
        .set('Authorization', `Bearer ${token}`)
        .send({ to: 'completed' });
      const completedReq = await request(createApp()).post(
        `/orders/${completed.id}/refund-request`,
      );
      expect(completedReq.status).toBe(200);

      // Order statuses were preserved across the requests (INV-11 boundary).
      const view = await request(createApp()).get(`/orders/${completed.id}`);
      expect(view.body.status).toBe('completed');
      expect(view.body.paymentStatus).toBe('paid');
    });

    it('rejects a request on a pending (unpaid) order with 409 (REQ-48)', async () => {
      const order = await createPendingOrder();
      const res = await request(createApp()).post(`/orders/${order.id}/refund-request`);
      expect(res.status).toBe(409);

      // Nothing written: no payment rows exist for a pending order.
      const pool = getPool();
      const rows = await pool.query('SELECT id FROM payments WHERE order_id = $1', [order.id]);
      expect(rows.rows).toHaveLength(0);
    });

    it('rejects a request on an expired order with 409 (REQ-48)', async () => {
      const order = await createPendingOrder();
      // The worker is not running in this suite, so the expired state is set
      // directly as data (same pattern the expiry worker's tick would write):
      // deadline behind now and status flipped to 'expired'.
      const pool = getPool();
      await pool.query(
        "UPDATE orders SET status = 'expired', expires_at = now() - interval '1 minute' WHERE id = $1",
        [order.id],
      );
      const res = await request(createApp()).post(`/orders/${order.id}/refund-request`);
      expect(res.status).toBe(409);

      // Rejected through the expired-state branch: the order stayed expired
      // and the request wrote nothing (no payment row, no flag).
      const after = await pool.query<{ status: string }>(
        'SELECT status FROM orders WHERE id = $1',
        [order.id],
      );
      expect(after.rows[0]!.status).toBe('expired');
      const payments = await pool.query('SELECT id FROM payments WHERE order_id = $1', [
        order.id,
      ]);
      expect(payments.rows).toHaveLength(0);
    });

    it('404s for an unknown order', async () => {
      const res = await request(createApp()).post(
        '/orders/99999999-9999-9999-9999-999999999999/refund-request',
      );
      expect(res.status).toBe(404);
    });
  });

  describe('refund end-to-end (REQ-49–53, INV-10/11)', () => {
    it('moves payment to refunded without touching order status or notifications', async () => {
      const paid = await createPaidOrder();
      await request(createApp()).post(`/orders/${paid.id}/refund-request`);
      const token = await login();

      const confirm = await request(createApp())
        .post(`/admin/refunds/${await paymentIdOf(paid.id)}/confirm`)
        .set('Authorization', `Bearer ${token}`);
      expect(confirm.status).toBe(200);
      expect(confirm.body).toMatchObject({
        paymentStatus: 'refunded',
        orderStatus: 'paid',
      });

      // INV-11: order status preserved in the DB.
      const pool = getPool();
      const order = await pool.query<{ status: string }>(
        'SELECT status FROM orders WHERE id = $1',
        [paid.id],
      );
      expect(order.rows[0]!.status).toBe('paid');

      // INV-10/plan boundary: the refund path created no new notification
      // intents — the only intent for this payment is the original payment
      // confirmation (exact count; refund adds none).
      const intents = await pool.query<{ payment_id: string }>(
        'SELECT payment_id FROM notification_intents WHERE payment_id = $1',
        [await paymentIdOf(paid.id)],
      );
      expect(intents.rows).toHaveLength(1);
    });

    it('keeps customer completed/abandoned counters unchanged after refund (REQ-53)', async () => {
      const paid = await createPaidOrder();
      await request(createApp()).post(`/orders/${paid.id}/refund-request`);
      const token = await login();
      const confirm = await request(createApp())
        .post(`/admin/refunds/${await paymentIdOf(paid.id)}/confirm`)
        .set('Authorization', `Bearer ${token}`);
      expect(confirm.status).toBe(200);

      const pool = getPool();
      const counters = await pool.query<{
        completed_orders_count: number;
        abandoned_orders_count: number;
      }>('SELECT completed_orders_count, abandoned_orders_count FROM customers WHERE email = $1', [
        aliceEmail,
      ]);
      expect(Number(counters.rows[0]!.completed_orders_count)).toBe(0);
      expect(Number(counters.rows[0]!.abandoned_orders_count)).toBe(0);
    });

    it('rejects a second refund request after the payment is refunded (REQ-52)', async () => {
      const paid = await createPaidOrder();
      await request(createApp()).post(`/orders/${paid.id}/refund-request`);
      const token = await login();
      const confirm = await request(createApp())
        .post(`/admin/refunds/${await paymentIdOf(paid.id)}/confirm`)
        .set('Authorization', `Bearer ${token}`);
      expect(confirm.status).toBe(200);

      // Another full-refund request on a refunded payment is rejected.
      const repeat = await request(createApp()).post(`/orders/${paid.id}/refund-request`);
      expect(repeat.status).toBe(409);
    });

    it('repeat payment success on a refunded order reports refunded, not paid (REQ-32 × INV-11 seam)', async () => {
      const paid = await createPaidOrder();
      await request(createApp()).post(`/orders/${paid.id}/refund-request`);
      const token = await login();
      await request(createApp())
        .post(`/admin/refunds/${await paymentIdOf(paid.id)}/confirm`)
        .set('Authorization', `Bearer ${token}`);

      // The idempotent repeat returns the recorded state from the payments
      // row: paymentStatus 'refunded' (INV-11) and the preserved order
      // status — consistent with GET /orders/:id, still exactly one row.
      const repeat = await request(createApp())
        .post(`/orders/${paid.id}/payments`)
        .send({ outcome: 'success' });
      expect(repeat.status).toBe(200);
      expect(repeat.body.status).toBe('paid');
      expect(repeat.body.paymentStatus).toBe('refunded');

      const pool = getPool();
      const payments = await pool.query('SELECT id, status FROM payments WHERE order_id = $1', [
        paid.id,
      ]);
      expect(payments.rows).toHaveLength(1);
      expect(payments.rows[0]!.status).toBe('refunded');
    });
  });
});
