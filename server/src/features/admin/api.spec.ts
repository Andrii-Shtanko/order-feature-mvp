import request from 'supertest';
import { createApp } from '../../index';
import { getPool } from '../../db/pool';
import { resetAdminSessions } from './auth';
import { AdminOrderListItemDto } from '@order-mvp/shared';
import { createIntegrationHarness, IntegrationHarness } from '../../testing/harness';

/**
 * S3 admin API integration tests against a real Postgres (docker compose),
 * isolated per-run via a throwaway schema pinned with PG_SEARCH_PATH.
 *
 * Covers the plan's I/O matrix: demo login success/failure (REQ-42),
 * unauthenticated admin access (INV-5), orders list (REQ-40), detail with
 * history (REQ-41), valid/unpaid/invalid transitions (REQ-43/44/45),
 * refund confirm (REQ-49–52) and unchanged counters (REQ-53).
 */

describe('S3 admin API (integration)', () => {
  let harness: IntegrationHarness;
  const aliceEmail = 'alice@example.com';

  /** Creates a pending order through the real checkout seam. */
  const createPendingOrder = async (): Promise<{ id: string; expiresAt: string }> =>
    harness.createPendingOrder();

  const expireOrder = async (orderId: string): Promise<void> => {
    await getPool().query("UPDATE orders SET status = 'expired' WHERE id = $1", [orderId]);
  };

  /** Creates a pending order, then pays it (simulated success). */
  const createPaidOrder = async (): Promise<ReturnType<typeof harness.createPaidOrder>> =>
    harness.createPaidOrder();

  const login = async (): Promise<string> => harness.adminLogin();

  beforeAll(async () => {
    harness = await createIntegrationHarness();
  });

  beforeEach(() => {
    resetAdminSessions();
  });

  afterAll(async () => {
    await harness.teardown();
  });

  describe('POST /admin/login (REQ-42)', () => {
    it('returns a token for valid demo credentials', async () => {
      const res = await request(createApp())
        .post('/admin/login')
        .send({ username: 'admin', password: 'admin-demo' });
      expect(res.status).toBe(200);
      expect(typeof res.body.token).toBe('string');
      expect(res.body.token.length).toBeGreaterThan(0);
    });

    it('rejects invalid credentials with a generic 401', async () => {
      const res = await request(createApp())
        .post('/admin/login')
        .send({ username: 'admin', password: 'wrong' });
      expect(res.status).toBe(401);
      expect(res.body.error).toBe('Invalid admin credentials.');
      // Generic message: no hint about which credential failed.
      expect(JSON.stringify(res.body)).not.toContain('password');
    });

    it('rejects missing credentials with the same generic 401', async () => {
      const res = await request(createApp()).post('/admin/login').send({});
      expect(res.status).toBe(401);
      // Same generic error shape, no detail about what was missing.
      expect(res.body).toEqual({ error: 'Invalid admin credentials.' });
    });

    it('rejects a made-up token on any admin seam (INV-5)', async () => {
      const res = await request(createApp())
        .get('/admin/orders')
        .set('Authorization', 'Bearer not-a-real-token');
      expect(res.status).toBe(401);
    });

    it('rejects admin seams without any bearer (INV-5)', async () => {
      const list = await request(createApp()).get('/admin/orders');
      expect(list.status).toBe(401);
      const detail = await request(createApp()).get(
        '/admin/orders/99999999-9999-9999-9999-999999999999',
      );
      expect(detail.status).toBe(401);
      const transition = await request(createApp())
        .post('/admin/orders/99999999-9999-9999-9999-999999999999/transitions')
        .send({ to: 'processing' });
      expect(transition.status).toBe(401);
      const confirm = await request(createApp())
        .post('/admin/refunds/99999999-9999-9999-9999-999999999999/confirm');
      expect(confirm.status).toBe(401);
    });
  });

  describe('GET /admin/orders (REQ-40)', () => {
    it('lists orders with order and payment statuses', async () => {
      const paid = await createPaidOrder();
      const token = await login();
      const res = await request(createApp())
        .get('/admin/orders')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      const row = (res.body.orders as AdminOrderListItemDto[]).find((o) => o.id === paid.id);
      expect(row).toBeDefined();
      expect(row).toMatchObject({
        status: 'paid',
        paymentStatus: 'paid',
        refundRequested: false,
        email: aliceEmail,
        country: 'GB',
        currency: 'GBP',
        // 2 × £45.50 + 20% GB VAT, summed from line_total (INV-4 derived).
        total: 109.2,
      });
    });

    it('shows the pending payment status for unpaid orders', async () => {
      const order = await createPendingOrder();
      const token = await login();
      const res = await request(createApp())
        .get('/admin/orders')
        .set('Authorization', `Bearer ${token}`);
      const row = (res.body.orders as AdminOrderListItemDto[]).find((o) => o.id === order.id);
      expect(row).toMatchObject({ status: 'pending', paymentStatus: 'pending' });
    });

    it('shows expired payment status for an expired unpaid order without a payment row', async () => {
      const order = await createPendingOrder();
      await expireOrder(order.id);
      const token = await login();

      const list = await request(createApp())
        .get('/admin/orders')
        .set('Authorization', `Bearer ${token}`);
      expect(list.status).toBe(200);
      const row = (list.body.orders as AdminOrderListItemDto[]).find((item) => item.id === order.id);
      expect(row).toMatchObject({ status: 'expired', paymentStatus: 'expired' });

      const detail = await request(createApp())
        .get(`/admin/orders/${order.id}`)
        .set('Authorization', `Bearer ${token}`);
      expect(detail.status).toBe(200);
      expect(detail.body).toMatchObject({ status: 'expired', paymentStatus: 'expired' });

      const payments = await getPool().query('SELECT id FROM payments WHERE order_id = $1', [order.id]);
      expect(payments.rows).toHaveLength(0);
    });
  });

  describe('GET /admin/orders/:id (REQ-41)', () => {
    it('returns snapshot fields plus status history and refund flag', async () => {
      const paid = await createPaidOrder();
      const token = await login();
      const res = await request(createApp())
        .get(`/admin/orders/${paid.id}`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        id: paid.id,
        email: aliceEmail,
        country: 'GB',
        currency: 'GBP',
        status: 'paid',
        paymentStatus: 'paid',
        couponId: null,
        couponCode: null,
        refundRequested: false,
        total: paid.total,
      });
      expect(res.body.lines).toHaveLength(1);
      // History includes the buyer payment transition.
      expect(res.body.history).toEqual([
        expect.objectContaining({ fromStatus: 'pending', toStatus: 'paid', actor: 'buyer' }),
      ]);
      expect(typeof res.body.paymentId).toBe('string');
    });

    it('404s for an unknown order', async () => {
      const token = await login();
      const res = await request(createApp())
        .get('/admin/orders/99999999-9999-9999-9999-999999999999')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(404);
    });
  });

  describe('POST /admin/orders/:id/transitions (REQ-43/44/45)', () => {
    it('allows paid -> processing -> completed and records history actor admin (REQ-43)', async () => {
      const paid = await createPaidOrder();
      const token = await login();

      const first = await request(createApp())
        .post(`/admin/orders/${paid.id}/transitions`)
        .set('Authorization', `Bearer ${token}`)
        .send({ to: 'processing' });
      expect(first.status).toBe(200);
      expect(first.body.status).toBe('processing');

      const second = await request(createApp())
        .post(`/admin/orders/${paid.id}/transitions`)
        .set('Authorization', `Bearer ${token}`)
        .send({ to: 'completed' });
      expect(second.status).toBe(200);
      expect(second.body.status).toBe('completed');

      // History actor is 'admin' for both admin transitions.
      expect(second.body.history).toEqual([
        expect.objectContaining({ fromStatus: 'pending', toStatus: 'paid', actor: 'buyer' }),
        expect.objectContaining({ fromStatus: 'paid', toStatus: 'processing', actor: 'admin' }),
        expect.objectContaining({ fromStatus: 'processing', toStatus: 'completed', actor: 'admin' }),
      ]);

      // Payment status untouched by order transitions.
      expect(second.body.paymentStatus).toBe('paid');
    });

    it('queues a status-change notification intent per admin transition (deliverable by the worker)', async () => {
      const paid = await createPaidOrder();
      const token = await login();

      const res = await request(createApp())
        .post(`/admin/orders/${paid.id}/transitions`)
        .set('Authorization', `Bearer ${token}`)
        .send({ to: 'processing' });
      expect(res.status).toBe(200);

      // One order_status_changed intent per admin transition, written in the
      // same transaction as the status change itself.
      const intents = await getPool().query<{ kind: string; order_id: string; payment_id: null }>(
        `SELECT kind, order_id, payment_id FROM notification_intents
         WHERE order_id = $1 AND kind = 'order_status_changed'`,
        [paid.id],
      );
      expect(intents.rows).toHaveLength(1);
      expect(intents.rows[0]!.order_id).toBe(paid.id);
      expect(intents.rows[0]!.payment_id).toBeNull();
    });

    it('delivers the status-change letter to the buyer mailbox on the next worker tick', async () => {
      const { notificationService, PostgresMailboxTransport } = await import(
        '../notifications/service'
      );
      const paid = await createPaidOrder();
      const token = await login();

      await request(createApp())
        .post(`/admin/orders/${paid.id}/transitions`)
        .set('Authorization', `Bearer ${token}`)
        .send({ to: 'processing' });
      await request(createApp())
        .post(`/admin/orders/${paid.id}/transitions`)
        .set('Authorization', `Bearer ${token}`)
        .send({ to: 'completed' });

      const notifications = notificationService(getPool(), new PostgresMailboxTransport(getPool()));
      expect(await notifications.tick()).toBeGreaterThanOrEqual(2);

      const letters = await getPool().query<{ to_email: string; body: string }>(
        `SELECT m.to_email, m.body FROM mailbox_messages m
         JOIN notification_intents ni ON ni.id = m.intent_id
         WHERE ni.order_id = $1 AND ni.kind = 'order_status_changed'
         ORDER BY m.delivered_at`,
        [paid.id],
      );
      expect(letters.rows).toHaveLength(2);
      expect(letters.rows[0]!.to_email).toBe(aliceEmail);
      expect(letters.rows[0]!.body).toContain('being prepared');
      expect(letters.rows[1]!.body).toContain('completed');
      // The buyer-facing letter identifies the order.
      expect(letters.rows[0]!.body).toContain(paid.id.slice(0, 8));
    });

    it('rejects a processing transition on an unpaid pending order (REQ-44)', async () => {
      const order = await createPendingOrder();
      const token = await login();
      const res = await request(createApp())
        .post(`/admin/orders/${order.id}/transitions`)
        .set('Authorization', `Bearer ${token}`)
        .send({ to: 'processing' });
      expect(res.status).toBe(409);

      // Nothing written: order still pending, no new history row.
      const after = await request(createApp()).get(`/orders/${order.id}`);
      expect(after.body.status).toBe('pending');
      const detail = await request(createApp())
        .get(`/admin/orders/${order.id}`)
        .set('Authorization', `Bearer ${token}`);
      expect(detail.body.history).toHaveLength(0);
    });

    it('rejects invalid and repeated transitions (REQ-45)', async () => {
      const paid = await createPaidOrder();
      const token = await login();

      // paid -> completed is not a valid transition (only paid -> processing
      // and processing -> completed are), so this first attempt is a 409.
      const firstInvalid = await request(createApp())
        .post(`/admin/orders/${paid.id}/transitions`)
        .set('Authorization', `Bearer ${token}`)
        .send({ to: 'completed' });
      expect(firstInvalid.status).toBe(409);

      // A repeat of the same invalid target stays a 409.
      const invalid = await request(createApp())
        .post(`/admin/orders/${paid.id}/transitions`)
        .set('Authorization', `Bearer ${token}`)
        .send({ to: 'completed' });
      expect(invalid.status).toBe(409);

      // paid -> processing is valid once; the repeat is rejected.
      const first = await request(createApp())
        .post(`/admin/orders/${paid.id}/transitions`)
        .set('Authorization', `Bearer ${token}`)
        .send({ to: 'processing' });
      expect(first.status).toBe(200);
      const repeat = await request(createApp())
        .post(`/admin/orders/${paid.id}/transitions`)
        .set('Authorization', `Bearer ${token}`)
        .send({ to: 'processing' });
      expect(repeat.status).toBe(409);

      // completed -> pending is never valid.
      const back = await request(createApp())
        .post(`/admin/orders/${paid.id}/transitions`)
        .set('Authorization', `Bearer ${token}`)
        .send({ to: 'pending' });
      expect(back.status).toBe(409);
    });

    it('rejects a malformed transition body with 400', async () => {
      const paid = await createPaidOrder();
      const token = await login();
      const res = await request(createApp())
        .post(`/admin/orders/${paid.id}/transitions`)
        .set('Authorization', `Bearer ${token}`)
        .send({ to: 'destroyed' });
      expect(res.status).toBe(400);
    });

    it('repeat payment success on a transitioned order returns the existing success with the current status (REQ-32 seam)', async () => {
      const paid = await createPaidOrder();
      const token = await login();

      // Advance the order through the admin transitions (S3 seam).
      await request(createApp())
        .post(`/admin/orders/${paid.id}/transitions`)
        .set('Authorization', `Bearer ${token}`)
        .send({ to: 'processing' });
      await request(createApp())
        .post(`/admin/orders/${paid.id}/transitions`)
        .set('Authorization', `Bearer ${token}`)
        .send({ to: 'completed' });

      // The idempotent repeat is the existing success — not a misleading
      // "expired" 409 — reporting the order's actual (completed) status and
      // still exactly one payment row.
      const repeat = await request(createApp())
        .post(`/orders/${paid.id}/payments`)
        .send({ outcome: 'success' });
      expect(repeat.status).toBe(200);
      expect(repeat.body.status).toBe('completed');
      expect(repeat.body.paymentStatus).toBe('paid');

      const pool = getPool();
      const payments = await pool.query<{ status: string }>(
        'SELECT status FROM payments WHERE order_id = $1',
        [paid.id],
      );
      expect(payments.rows).toHaveLength(1);
      expect(payments.rows[0]!.status).toBe('paid');
    });
  });

  describe('POST /admin/refunds/:paymentId/confirm (REQ-49–52)', () => {
    it('confirms a requested refund: payment refunded, order status preserved (INV-11)', async () => {
      const paid = await createPaidOrder();
      // Buyer requests from the confirmation session.
      const requested = await request(createApp()).post(`/orders/${paid.id}/refund-request`);
      expect(requested.status).toBe(200);

      const token = await login();
      const res = await request(createApp())
        .post(`/admin/refunds/${await paymentIdOf(paid.id)}/confirm`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        paymentStatus: 'refunded',
        orderStatus: 'paid',
      });

      // Buyer view: order status preserved, payment refunded (INV-11).
      const buyerView = await request(createApp()).get(`/orders/${paid.id}`);
      expect(buyerView.body.status).toBe('paid');
      expect(buyerView.body.paymentStatus).toBe('refunded');
    });

    it('rejects confirm without a buyer refund request (INV-9)', async () => {
      const paid = await createPaidOrder();
      const token = await login();
      const res = await request(createApp())
        .post(`/admin/refunds/${await paymentIdOf(paid.id)}/confirm`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(409);
      // Payment stays paid.
      const buyerView = await request(createApp()).get(`/orders/${paid.id}`);
      expect(buyerView.body.paymentStatus).toBe('paid');
    });

    it('rejects a repeat confirm after refunded (REQ-52)', async () => {
      const paid = await createPaidOrder();
      await request(createApp()).post(`/orders/${paid.id}/refund-request`);
      const token = await login();
      const confirmPath = `/admin/refunds/${await paymentIdOf(paid.id)}/confirm`;
      const first = await request(createApp())
        .post(confirmPath)
        .set('Authorization', `Bearer ${token}`);
      expect(first.status).toBe(200);

      const repeat = await request(createApp())
        .post(confirmPath)
        .set('Authorization', `Bearer ${token}`);
      expect(repeat.status).toBe(409);
    });

    it('404s for an unknown payment id', async () => {
      const token = await login();
      const res = await request(createApp())
        .post('/admin/refunds/99999999-9999-9999-9999-999999999999/confirm')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(404);
    });
  });

  describe('admin list/detail after a confirmed refund (retro gaps A/B, REQ-40/41, INV-11)', () => {
    it('lists the refunded order with paymentStatus refunded and refundRequested true (gap A)', async () => {
      const paid = await createPaidOrder();
      await request(createApp()).post(`/orders/${paid.id}/refund-request`);
      const token = await login();
      const confirm = await request(createApp())
        .post(`/admin/refunds/${await paymentIdOf(paid.id)}/confirm`)
        .set('Authorization', `Bearer ${token}`);
      expect(confirm.status).toBe(200);

      const list = await request(createApp())
        .get('/admin/orders')
        .set('Authorization', `Bearer ${token}`);
      expect(list.status).toBe(200);
      const row = (list.body.orders as AdminOrderListItemDto[]).find((o) => o.id === paid.id);
      expect(row).toMatchObject({
        status: 'paid',
        paymentStatus: 'refunded',
        refundRequested: true,
      });
    });

    it('details the refunded order with refundRequested, paymentId and untouched history (gap B)', async () => {
      const paid = await createPaidOrder();
      await request(createApp()).post(`/orders/${paid.id}/refund-request`);
      const token = await login();
      const confirm = await request(createApp())
        .post(`/admin/refunds/${await paymentIdOf(paid.id)}/confirm`)
        .set('Authorization', `Bearer ${token}`);
      expect(confirm.status).toBe(200);

      const detail = await request(createApp())
        .get(`/admin/orders/${paid.id}`)
        .set('Authorization', `Bearer ${token}`);
      expect(detail.status).toBe(200);
      expect(detail.body).toMatchObject({
        status: 'paid',
        paymentStatus: 'refunded',
        refundRequested: true,
      });
      expect(detail.body.paymentId).toBe(await paymentIdOf(paid.id));
      // INV-11: no admin history row exists for a refund — the only entry
      // is the buyer's pending -> paid.
      expect(detail.body.history).toHaveLength(1);
      expect(detail.body.history[0]).toMatchObject({
        fromStatus: 'pending',
        toStatus: 'paid',
        actor: 'buyer',
      });
    });
  });

  describe('REQ-53: customer counters unchanged after refund', () => {
    it('leaves completed and abandoned counters untouched', async () => {
      const paid = await createPaidOrder();
      await request(createApp()).post(`/orders/${paid.id}/refund-request`);
      const token = await login();
      const confirm = await request(createApp())
        .post(`/admin/refunds/${await paymentIdOf(paid.id)}/confirm`)
        .set('Authorization', `Bearer ${token}`);
      expect(confirm.status).toBe(200);

      const counters = await adminCounters();
      expect(counters).toEqual({ completed: 0, abandoned: 0 });
    });

    it('leaves counters untouched across a full admin lifecycle', async () => {
      const paid = await createPaidOrder();
      const token = await login();
      await request(createApp())
        .post(`/admin/orders/${paid.id}/transitions`)
        .set('Authorization', `Bearer ${token}`)
        .send({ to: 'processing' });
      await request(createApp())
        .post(`/admin/orders/${paid.id}/transitions`)
        .set('Authorization', `Bearer ${token}`)
        .send({ to: 'completed' });
      await request(createApp()).post(`/orders/${paid.id}/refund-request`);
      const confirm = await request(createApp())
        .post(`/admin/refunds/${await paymentIdOf(paid.id)}/confirm`)
        .set('Authorization', `Bearer ${token}`);
      expect(confirm.status).toBe(200);

      const counters = await adminCounters();
      expect(counters).toEqual({ completed: 0, abandoned: 0 });
    });
  });

  const adminCounters = async (): Promise<{ completed: number; abandoned: number }> => {
    const pool = getPool();
    const res = await pool.query<{ completed_orders_count: number; abandoned_orders_count: number }>(
      'SELECT completed_orders_count, abandoned_orders_count FROM customers WHERE email = $1',
      [aliceEmail],
    );
    return {
      completed: Number(res.rows[0]!.completed_orders_count),
      abandoned: Number(res.rows[0]!.abandoned_orders_count),
    };
  };

  const paymentIdOf = async (orderId: string): Promise<string> => {
    const pool = getPool();
    const res = await pool.query<{ id: string }>(
      "SELECT id FROM payments WHERE order_id = $1 AND status IN ('paid', 'refunded')",
      [orderId],
    );
    return res.rows[0]!.id;
  };
});
