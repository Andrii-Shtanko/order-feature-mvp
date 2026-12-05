/**
 * Integration tests for the S1 HTTP surface, run against a real Postgres
 * (docker compose) with a per-run schema. Covers the plan's I/O matrix
 * end to end: REQ-01..17, REQ-18..25, INV-4, INV-8.
 *
 * Requires a migrated Postgres:
 *   docker compose up -d postgres
 */

process.env.DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgres://order_mvp:order_mvp@localhost:5432/order_mvp';

import request from 'supertest';
import { Pool } from 'pg';
import { createApp } from '../../index';
import { seed, FixtureRef } from '../../db/seed';
import { runMigrationsInSchema } from '../../db/test-migrate';

jest.setTimeout(30000);

describe('S1 API (integration)', () => {
  let adminPool: Pool;
  let refs: FixtureRef;
  const schema = `test_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;

  const aliceEmail = 'alice@example.com';

  const checkoutPayload = (overrides: Record<string, unknown> = {}) => ({
    email: aliceEmail,
    country: 'GB',
    currency: 'GBP',
    lines: [{ productId: refs['product:oak-chair'], qty: 2 }],
    ...overrides,
  });

  beforeAll(async () => {
    process.env.PG_SEARCH_PATH = schema;
    adminPool = new Pool({ connectionString: process.env.DATABASE_URL });
    await adminPool.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
    // Pin all future connections (both the app pool and this pool) to the
    // test schema, then recycle this pool so it picks the setting up.
    const dbName = new URL(process.env.DATABASE_URL!).pathname.replace(/^\//, '');
    await adminPool.query(`ALTER DATABASE ${dbName} SET search_path TO ${schema}`);
    await adminPool.end();
    adminPool = new Pool({ connectionString: process.env.DATABASE_URL });
    await runMigrationsInSchema(adminPool, schema);
    refs = await seed(adminPool);
  });

  afterAll(async () => {
    await adminPool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await adminPool.query(`ALTER DATABASE order_mvp RESET search_path`);
    await adminPool.end();
    delete process.env.PG_SEARCH_PATH;
  });

  // ---------- REQ-01: catalog ----------
  describe('GET /products (REQ-01)', () => {
    it('lists active products with names, categories, stock and GBP+EUR prices', async () => {
      const res = await request(createApp()).get('/products');
      expect(res.status).toBe(200);
      const products = res.body.products as Array<Record<string, unknown>>;
      expect(products.length).toBeGreaterThanOrEqual(5);
      const chair = products.find((p) => p.name === 'Oak Dining Chair');
      expect(chair).toMatchObject({
        category: 'furniture',
        stock: 12,
        allowSellingWhenOutOfStock: false,
      });
      expect(chair?.prices).toMatchObject({ GBP: 79.99, EUR: 92.5 });
    });
  });

  // ---------- Checkout happy path ----------
  describe('POST /orders happy path (REQ-02/04/15/24)', () => {
    it('creates a pending order with a server-calculated snapshot', async () => {
      const res = await request(createApp()).post('/orders').send(checkoutPayload());
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        status: 'pending',
        paymentStatus: 'pending',
        country: 'GB',
        currency: 'GBP',
        delivery: 0,
      });
      // 2 x 79.99 GBP, GB VAT 20%: 159.98 + 32.00 = 191.98
      expect(res.body.total).toBe(191.98);
      expect(res.body.vatTotal).toBe(32);
      // Server-owned subtotal (finding #9): gross before discount/VAT/delivery.
      expect(res.body.subtotal).toBe(159.98);

      const created = new Date(res.body.createdAt).getTime();
      const expires = new Date(res.body.expiresAt).getTime();
      expect(expires - created).toBe(10 * 60 * 1000); // REQ-25, INV-2
    });
  });

  // ---------- Identity (REQ-02/03) ----------
  describe('identity (REQ-02/03)', () => {
    it('rejects an unknown email with a generic 422 and no enumeration', async () => {
      const res = await request(createApp())
        .post('/orders')
        .send(checkoutPayload({ email: 'nobody@example.com' }));
      expect(res.status).toBe(422);
      expect(res.body.error).toBe('No customer record matches that email.');
      expect(JSON.stringify(res.body)).not.toContain('nobody@example.com');
    });
  });

  // ---------- REQ-04 prefill: checkout context ----------
  describe('GET /checkout/context (REQ-04, finding #8)', () => {
    it('returns the known customer delivery defaults', async () => {
      const res = await request(createApp()).get('/checkout/context?email=alice@example.com');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ country: 'GB', currency: 'GBP' });
    });

    it('returns brendan’s IE/EUR defaults', async () => {
      const res = await request(createApp()).get('/checkout/context?email=brendan@example.com');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ country: 'IE', currency: 'EUR' });
    });

    it('returns neutral system defaults for an unknown email without revealing existence', async () => {
      const res = await request(createApp()).get('/checkout/context?email=ghost@example.com');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ country: 'GB', currency: 'GBP' });
      expect(JSON.stringify(res.body)).not.toContain('ghost@example.com');
    });

    it('returns neutral defaults when the email parameter is missing', async () => {
      const res = await request(createApp()).get('/checkout/context');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ country: 'GB', currency: 'GBP' });
    });
  });

  // ---------- Coupon code resolution (finding #1) ----------
  describe('GET /coupons/:code (finding #1)', () => {
    it('resolves an existing coupon code to its UUID', async () => {
      const res = await request(createApp()).get('/coupons/ALICE10');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ id: refs['coupon:alice-furniture'] });
    });

    it('returns a generic 404 for an unknown code without revealing more', async () => {
      const res = await request(createApp()).get('/coupons/NOSUCHCODE');
      expect(res.status).toBe(404);
      expect(res.body.error).toBe("This coupon can't be applied to your order.");
      expect(JSON.stringify(res.body)).not.toContain('NOSUCHCODE');
    });

    it('returns the same generic 404 for a code failing the pattern guard', async () => {
      // Pattern branch: characters outside [A-Za-z0-9_-] never reach the DB.
      for (const bad of ['bad%20code', 'a'.repeat(65)]) {
        const res = await request(createApp()).get(`/coupons/${bad}`);
        expect(res.status).toBe(404);
        expect(res.body.error).toBe("This coupon can't be applied to your order.");
      }
      // A slash never matches the :code param at all — Express's catch-all
      // 404 answers ("Not found."), which is equally generic and correct.
      const slash = await request(createApp()).get('/coupons/bad/code');
      expect(slash.status).toBe(404);
    });
  });

  // ---------- Country / currency (REQ-04/05/06) ----------
  describe('country and currency (REQ-04/05/06)', () => {
    it('accepts IE/EUR (REQ-04)', async () => {
      const res = await request(createApp())
        .post('/orders')
        .send(checkoutPayload({ country: 'IE', currency: 'EUR' }));
      expect(res.status).toBe(201);
      // 2 x 92.50 EUR, IE VAT 23%: 185 + 42.55 = 227.55
      expect(res.body.total).toBe(227.55);
    });

    it('rejects a country outside GB/IE (REQ-05)', async () => {
      const res = await request(createApp())
        .post('/orders')
        .send(checkoutPayload({ country: 'FR' }));
      expect(res.status).toBe(422);
    });

    it('rejects a line whose product lacks a price in the order currency — no conversion (REQ-06)', async () => {
      const res = await request(createApp())
        .post('/orders')
        .send(
          checkoutPayload({
            lines: [{ productId: refs['product:eur-only-lamp'], qty: 1 }],
          }),
        );
      expect(res.status).toBe(422);
      expect(res.body.error).toContain('no price in GBP');
    });
  });

  // ---------- Stock (REQ-07/08/09/10/11) ----------
  describe('stock handling (REQ-07/08/09/10/11)', () => {
    it('rejects the line with a data error when recorded stock is malformed (REQ-07)', async () => {
      // The schema guards stock at the DB level (NOT NULL + CHECK stock >= 0),
      // so drop the check in the test schema to plant malformed data and prove
      // the application-level REQ-07 guard still fires.
      await adminPool.query(
        'ALTER TABLE products DROP CONSTRAINT IF EXISTS products_stock_check',
      );
      await adminPool.query('UPDATE products SET stock = -5 WHERE id = $1', [
        refs['product:oak-chair'],
      ]);
      const res = await request(createApp())
        .post('/orders')
        .send(checkoutPayload({ lines: [{ productId: refs['product:oak-chair'], qty: 1 }] }));
      expect(res.status).toBe(422);
      expect(res.body.error).toContain('invalid stock data');
      // Restore the fixture record and the guard for the remaining cases.
      await adminPool.query('UPDATE products SET stock = 12 WHERE id = $1', [
        refs['product:oak-chair'],
      ]);
      await adminPool.query(
        'ALTER TABLE products ADD CONSTRAINT products_stock_check CHECK (stock >= 0)',
      );
    });

    it('rejects qty above stock when backorder selling is disabled (REQ-08)', async () => {
      const res = await request(createApp())
        .post('/orders')
        .send(checkoutPayload({ lines: [{ productId: refs['product:oak-chair'], qty: 13 }] }));
      expect(res.status).toBe(422);
      expect(res.body.error).toContain('exceeds available stock');
    });

    it('reserves in-stock units atomically and decrements products.stock (REQ-09)', async () => {
      const before = await adminPool.query<{ stock: number }>(
        'SELECT stock FROM products WHERE id = $1',
        [refs['product:walnut-desk']],
      );
      const qty = 2;
      const res = await request(createApp())
        .post('/orders')
        .send(checkoutPayload({ lines: [{ productId: refs['product:walnut-desk'], qty }] }));
      expect(res.status).toBe(201);
      expect(res.body.lines[0]).toMatchObject({ qtyInStock: qty, backorderedQty: 0 });

      const after = await adminPool.query<{ stock: number }>(
        'SELECT stock FROM products WHERE id = $1',
        [refs['product:walnut-desk']],
      );
      expect(after.rows[0]!.stock).toBe(before.rows[0]!.stock - qty);

      const reservations = await adminPool.query(
        'SELECT qty FROM stock_reservations WHERE order_id = $1 AND product_id = $2',
        [res.body.id, refs['product:walnut-desk']],
      );
      expect(reservations.rows[0].qty).toBe(qty);
    });

    it('accepts excess as backorder when out-of-stock selling is enabled (REQ-10)', async () => {
      const res = await request(createApp())
        .post('/orders')
        .send(checkoutPayload({ lines: [{ productId: refs['product:usb-hub'], qty: 5 }] }));
      expect(res.status).toBe(201);
      expect(res.body.lines[0]).toMatchObject({ qtyInStock: 0, backorderedQty: 5 });
    });

    it('keeps recorded stock non-negative on backorder (REQ-11)', async () => {
      const after = await adminPool.query<{ stock: number }>(
        'SELECT stock FROM products WHERE id = $1',
        [refs['product:usb-hub']],
      );
      expect(after.rows[0]!.stock).toBeGreaterThanOrEqual(0);
    });
  });

  // ---------- Coupons (REQ-12/13/14/16/17, INV-8) ----------
  describe('coupons (REQ-12/13/14/16/17, INV-8)', () => {
    it('applies an owned, unexpired category coupon only to matching lines (REQ-16)', async () => {
      const res = await request(createApp())
        .post('/orders')
        .send(
          checkoutPayload({
            couponId: refs['coupon:alice-furniture'],
            lines: [
              { productId: refs['product:oak-chair'], qty: 1 }, // furniture 79.99
              { productId: refs['product:bt-speaker'], qty: 1 }, // electronics 45.50
            ],
          }),
        );
      expect(res.status).toBe(201);
      expect(res.body.couponCode).toBe('ALICE10');
      // 10% off the furniture line only: 79.99 - 8.00 = 71.99; VAT 14.40; 86.39
      expect(res.body.lines[0]).toMatchObject({ discount: 8, lineTotal: 86.39 });
      // electronics line untouched: 45.50 + 9.10 = 54.60
      expect(res.body.lines[1]).toMatchObject({ discount: 0, lineTotal: 54.6 });
      expect(res.body.discountTotal).toBe(8);
      expect(res.body.total).toBe(Number((86.39 + 54.6).toFixed(2)));
    });

    it('applies a category-less coupon to every line (REQ-17)', async () => {
      const res = await request(createApp())
        .post('/orders')
        .send(
          checkoutPayload({
            couponId: refs['coupon:all-items'],
            lines: [
              { productId: refs['product:oak-chair'], qty: 1 },
              { productId: refs['product:bt-speaker'], qty: 1 },
            ],
          }),
        );
      expect(res.status).toBe(201);
      // Per-line half-up rounding (REQ-21): furniture 79.99*5% = 3.9995 -> 4.00;
      // electronics 45.50*5% = 2.275 -> 2.28. Sum = 6.28.
      expect(res.body.discountTotal).toBe(6.28);
    });

    it('rejects a coupon the customer does not own with the generic error (REQ-12)', async () => {
      const res = await request(createApp())
        .post('/orders')
        .send(checkoutPayload({ couponId: refs['coupon:brendan-electronics'] }));
      expect(res.status).toBe(422);
      expect(res.body.error).toBe("This coupon can't be applied to your order.");
    });

    it('rejects an expired owned coupon with the same generic error (REQ-12, INV-8)', async () => {
      const res = await request(createApp())
        .post('/orders')
        .send(checkoutPayload({ couponId: refs['coupon:expired'] }));
      expect(res.status).toBe(422);
      expect(res.body.error).toBe("This coupon can't be applied to your order.");
    });

    it('carries at most one coupon per order — the payload has a single couponId (REQ-13)', async () => {
      // REQ-13 is enforced by surface shape: the checkout contract accepts
      // exactly one optional couponId, so a second coupon on one order is
      // unrepresentable; validate.test.ts pins this. Here we pin that two
      // orders each carrying their own coupon both succeed independently.
      const first = await request(createApp())
        .post('/orders')
        .send(checkoutPayload({ couponId: refs['coupon:alice-furniture'] }));
      const second = await request(createApp())
        .post('/orders')
        .send(checkoutPayload({ couponId: refs['coupon:all-items'] }));
      expect(first.status).toBe(201);
      expect(second.status).toBe(201);
      expect(first.body.couponCode).toBe('ALICE10');
      expect(second.body.couponCode).toBe('WELCOME5');
    });

    it('rejects a coupon matching no order lines with the generic error (REQ-14)', async () => {
      const res = await request(createApp())
        .post('/orders')
        .send(
          checkoutPayload({
            couponId: refs['coupon:alice-furniture'],
            lines: [{ productId: refs['product:bt-speaker'], qty: 1 }], // electronics only
          }),
        );
      expect(res.status).toBe(422);
      expect(res.body.error).toBe("This coupon can't be applied to your order.");
    });

    it('accepts a coupon whose match rounds to a £0.00 discount (REQ-14, finding #6)', async () => {
      // Seed a 1% furniture coupon: on a 0.01 GBP furniture line the discount
      // is 0.0001, which rounds half-up to 0.00 — the coupon matched the line,
      // so the order must be accepted despite the zero-value discount.
      const coupon = await adminPool.query<{ id: string }>(
        `INSERT INTO coupons (code, discount_percent, category, expires_at)
         VALUES ('TINY1', 1, 'furniture', now() + interval '30 days')
         ON CONFLICT (code) DO NOTHING
         RETURNING id`,
      );
      let couponId = coupon.rows[0]?.id;
      if (!couponId) {
        const existing = await adminPool.query<{ id: string }>(
          'SELECT id FROM coupons WHERE code = $1',
          ['TINY1'],
        );
        couponId = existing.rows[0]!.id;
      }
      await adminPool.query(
        `INSERT INTO customer_coupons (customer_id, coupon_id)
         SELECT c.id, $2 FROM customers c WHERE c.email = $1
         ON CONFLICT DO NOTHING`,
        [aliceEmail, couponId],
      );
      // Furniture product with a 0.01 GBP price — discount 1% of 0.01 = 0.0001 -> 0.00.
      const product = await adminPool.query<{ id: string }>(
        `INSERT INTO products (name, description, category, stock, prices)
         VALUES ('Penny Stool', 'Rounds to a zero-value coupon discount.', 'furniture', 5, '{"GBP": 0.01}')
         ON CONFLICT (name) DO NOTHING
         RETURNING id`,
      );
      let productId = product.rows[0]?.id;
      if (!productId) {
        const existing = await adminPool.query<{ id: string }>(
          'SELECT id FROM products WHERE name = $1',
          ['Penny Stool'],
        );
        productId = existing.rows[0]!.id;
      }

      const res = await request(createApp())
        .post('/orders')
        .send(
          checkoutPayload({
            couponId,
            lines: [{ productId, qty: 1 }],
          }),
        );
      expect(res.status).toBe(201);
      expect(res.body.couponCode).toBe('TINY1');
      expect(res.body.lines[0].discount).toBe(0);
      expect(res.body.discountTotal).toBe(0);
    });
  });

  // ---------- Buyer order view ----------
  describe('GET /orders/:id', () => {
    it('returns the stored snapshot reconstructed from DB records', async () => {
      const created = await request(createApp()).post('/orders').send(checkoutPayload());
      expect(created.status).toBe(201);
      const id = created.body.id as string;

      const res = await request(createApp()).get(`/orders/${id}`);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        id,
        status: 'pending',
        total: created.body.total,
        vatTotal: created.body.vatTotal,
      });
      expect(res.body.expiresAt).toBe(created.body.expiresAt);
    });

    it('returns 404 for an unknown but well-formed id', async () => {
      const res = await request(createApp()).get(
        '/orders/99999999-9999-9999-9999-999999999999',
      );
      expect(res.status).toBe(404);
      expect(res.body.error).toBe('Order not found.');
    });

    it('returns the same 404 shape for a non-UUID id (finding #5)', async () => {
      const res = await request(createApp()).get('/orders/not-a-uuid');
      expect(res.status).toBe(404);
      expect(res.body.error).toBe('Order not found.');
    });
  });

  // ---------- INV-4: totals are server-owned ----------
  describe('server-owned totals (INV-4)', () => {
    it('ignores client-supplied amount fields end to end', async () => {
      const res = await request(createApp())
        .post('/orders')
        .send({
          ...checkoutPayload(),
          total: 0.01,
          vatTotal: 0,
          discountTotal: 999,
          // bt-speaker keeps this test independent of the oak-chair stock
          // consumed by earlier cases: 2 x 45.50 GBP, GB VAT 20%.
          lines: [{ productId: refs['product:bt-speaker'], qty: 2, unitPrice: 0, vat: 0 }],
        });
      expect(res.status).toBe(201);
      expect(res.body.total).toBe(109.2); // server-calculated, untouched
      expect(res.body.lines[0].unitPrice).toBe(45.5);
    });
  });

  // ---------- Health ----------
  describe('GET /healthz', () => {
    it('returns 200 when the database is reachable', async () => {
      const res = await request(createApp()).get('/healthz');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ok');
    });
  });

  // ---------- Malformed JSON (finding #4) ----------
  describe('malformed JSON (finding #4)', () => {
    it('returns 400 (not 500) for an unparseable JSON body per contract.yaml', async () => {
      const res = await request(createApp())
        .post('/orders')
        .set('Content-Type', 'application/json')
        .send('{"email": "alice@example.com", ');
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Malformed request body.');
    });
  });

  // ---------- Seed idempotency (finding #3) ----------
  describe('product seed idempotency (finding #3)', () => {
    it('does not duplicate products when the seed runs twice', async () => {
      const before = await adminPool.query<{ count: string }>(
        'SELECT count(*)::text AS count FROM products',
      );
      await seed(adminPool);
      await seed(adminPool);
      const after = await adminPool.query<{ count: string }>(
        'SELECT count(*)::text AS count FROM products',
      );
      expect(Number(after.rows[0]!.count)).toBe(Number(before.rows[0]!.count));
    });
  });
});
