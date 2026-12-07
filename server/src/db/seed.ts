import { Pool } from 'pg';
import { closePool, getPool } from './pool';

/**
 * Idempotent fixture seed (ON CONFLICT DO NOTHING), invoked at API start
 * (per plan Design Notes) and via `npm run seed -w server`.
 *
 * Fixtures: three customers (including the README walkthrough buyer with an
 * owned GB/GBP coupon), active products in furniture/electronics categories
 * with explicit GBP and EUR prices, and coupons — including a category-less
 * one and one NOT owned by the walkthrough customer for the generic-coupon
 * rejection paths (REQ-12/13/14).
 *
 * Re-runs never duplicate or overwrite existing rows.
 */

export interface FixtureRef {
  [key: string]: string;
}

export async function seed(client: Pool): Promise<FixtureRef> {
  const refs: FixtureRef = {};

  // --- Customers (REQ-02: checkout email matched to an existing customer) ---
  const customers: Array<[string, string, string]> = [
    ['alice@example.com', 'GB', 'GBP'],
    ['brendan@example.com', 'IE', 'EUR'],
    ['sinead@example.com', 'IE', 'GBP'],
  ];
  for (const [email, country, currency] of customers) {
    const res = await client.query<{ id: string }>(
      `INSERT INTO customers (email, country, currency)
       VALUES ($1, $2, $3)
       ON CONFLICT (email) DO NOTHING
       RETURNING id`,
      [email, country, currency],
    );
    if (res.rows[0]) refs[`customer:${email}`] = res.rows[0].id;
  }
  if (!refs['customer:alice@example.com']) {
    const res = await client.query<{ id: string }>(
      'SELECT id FROM customers WHERE email = $1',
      ['alice@example.com'],
    );
    if (res.rows[0]) refs['customer:alice@example.com'] = res.rows[0].id;
  }

  // --- Products (REQ-01: active, with explicit GBP+EUR prices) ---
  const products: Array<{
    key: string;
    name: string;
    description: string;
    category: string;
    stock: number;
    allow: boolean;
    /** Integer minor units (pence/cents), e.g. 7999 == £79.99. */
    prices: Record<string, number>;
  }> = [
    {
      key: 'oak-chair',
      name: 'Oak Dining Chair',
      description: 'Solid oak dining chair with a woven seat.',
      category: 'furniture',
      stock: 12,
      allow: false,
      prices: { GBP: 7999, EUR: 9250 },
    },
    {
      key: 'walnut-desk',
      name: 'Walnut Desk',
      description: 'Compact walnut writing desk with two drawers.',
      category: 'furniture',
      stock: 3,
      allow: true,
      prices: { GBP: 24900, EUR: 28900 },
    },
    {
      key: 'bt-speaker',
      name: 'Bluetooth Speaker',
      description: 'Portable speaker with 12-hour battery life.',
      category: 'electronics',
      stock: 40,
      allow: false,
      prices: { GBP: 4550, EUR: 5200 },
    },
    {
      key: 'usb-hub',
      name: 'USB-C Hub',
      description: 'Seven-port USB-C hub with passthrough charging.',
      category: 'electronics',
      stock: 0,
      allow: true,
      prices: { GBP: 2999, EUR: 3450 },
    },
    {
      key: 'eur-only-lamp',
      name: 'Studio Lamp (EUR)',
      description: 'Desk lamp priced in EUR only — rejects GBP lines (REQ-06).',
      category: 'electronics',
      stock: 8,
      allow: false,
      prices: { EUR: 6000 },
    },
  ];
  for (const p of products) {
    const res = await client.query<{ id: string }>(
      `INSERT INTO products (name, description, category, stock, allow_selling_when_out_of_stock, prices)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)
       ON CONFLICT (name) DO NOTHING
       RETURNING id`,
      [p.name, p.description, p.category, p.stock, p.allow, JSON.stringify(p.prices)],
    );
    if (res.rows[0]) refs[`product:${p.key}`] = res.rows[0].id;
  }
  for (const p of products) {
    if (!refs[`product:${p.key}`]) {
      const res = await client.query<{ id: string }>(
        'SELECT id FROM products WHERE name = $1',
        [p.name],
      );
      if (res.rows[0]) refs[`product:${p.key}`] = res.rows[0].id;
    }
  }

  // --- Coupons ---
  const coupons: Array<{
    key: string;
    code: string;
    percent: number;
    category: string | null;
    daysValid: number;
  }> = [
    { key: 'alice-furniture', code: 'ALICE10', percent: 10, category: 'furniture', daysValid: 30 },
    { key: 'all-items', code: 'WELCOME5', percent: 5, category: null, daysValid: 30 },
    { key: 'brendan-electronics', code: 'BRENDAN15', percent: 15, category: 'electronics', daysValid: 30 },
    { key: 'expired', code: 'OLDCODE', percent: 20, category: null, daysValid: -1 },
  ];
  for (const c of coupons) {
    const res = await client.query<{ id: string }>(
      `INSERT INTO coupons (code, discount_percent, category, expires_at)
       VALUES ($1, $2, $3, now() + ($4 || ' days')::interval)
       ON CONFLICT (code) DO NOTHING
       RETURNING id`,
      [c.code, c.percent, c.category, String(c.daysValid)],
    );
    if (res.rows[0]) refs[`coupon:${c.key}`] = res.rows[0].id;
  }
  for (const c of coupons) {
    if (!refs[`coupon:${c.key}`]) {
      const res = await client.query<{ id: string }>(
        'SELECT id FROM coupons WHERE code = $1',
        [c.code],
      );
      if (res.rows[0]) refs[`coupon:${c.key}`] = res.rows[0].id;
    }
  }

  // --- Coupon ownership (INV-8: validate via customer_coupons join) ---
  const alice = refs['customer:alice@example.com'];
  if (alice) {
    for (const key of ['alice-furniture', 'all-items', 'expired']) {
      const couponId = refs[`coupon:${key}`];
      if (couponId) {
        await client.query(
          `INSERT INTO customer_coupons (customer_id, coupon_id)
           VALUES ($1, $2)
           ON CONFLICT DO NOTHING`,
          [alice, couponId],
        );
      }
    }
  }
  const brendan = refs['customer:brendan@example.com'];
  if (brendan) {
    const couponId = refs['coupon:brendan-electronics'];
    if (couponId) {
      await client.query(
        `INSERT INTO customer_coupons (customer_id, coupon_id)
         VALUES ($1, $2)
         ON CONFLICT DO NOTHING`,
        [brendan, couponId],
      );
    }
  }

  return refs;
}

// CLI entry: `npm run seed -w server` (uses DATABASE_URL or local default).
if (require.main === module && process.env.JEST_WORKER_ID === undefined) {
  const pool: Pool = getPool();
  seed(pool)
    .then(() => {
      console.log('Seed complete.');
      return closePool();
    })
    .catch((err: unknown) => {
      console.error('Seed failed:', err);
      process.exitCode = 1;
      return closePool();
    });
}
