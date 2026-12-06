import request from 'supertest';
import { Pool } from 'pg';
import { createApp } from '../index';
import { seed, FixtureRef } from '../db/seed';
import { runMigrationsInSchema } from '../db/test-migrate';
import { closePool, getPool } from '../db/pool';
import { OrderSnapshotDto } from '@order-mvp/shared';

/**
 * Shared integration-test harness (C.18): the exact per-connection
 * search_path pattern every spec used to duplicate — a throwaway schema
 * pinned per connection via pool `options` (never ALTER DATABASE) so
 * parallel jest workers never collide, migrations + idempotent seed inside
 * it, and a CASCADE drop plus app-pool close on teardown.
 *
 * createIntegrationHarness({ schemaPrefix }) returns everything a spec
 * needs: the schema name, fixture refs, the app-pool getter, a checkout
 * payload builder, order/payment/admin helpers and teardown. Fixtures stay
 * per-spec (product refs and payload overrides are the caller's choice).
 */

export interface IntegrationHarness {
  /** Throwaway schema name, unique per jest run. */
  schema: string;
  /** Seeded fixture refs (`product:oak-chair`, `coupon:alice-furniture`, ...). */
  refs: FixtureRef;
  /** The app-side pool (PG_SEARCH_PATH-pinned); use for DB assertions. */
  pool: typeof getPool;
  /** alice@example.com — the walkthrough fixture customer. */
  buyerEmail: string;
  /** Checkout body for the harness customer; callers override lines/country. */
  checkoutPayload: (overrides?: Record<string, unknown>) => Record<string, unknown>;
  /** POST /orders through the real seam; asserts 201. An optional email override for multi-buyer cases. */
  createPendingOrder: (overrides?: Record<string, unknown>) => Promise<{
    id: string;
    expiresAt: string;
  }>;
  /** createPendingOrder + simulated success payment; asserts 200. */
  createPaidOrder: () => Promise<OrderSnapshotDto>;
  /** POST /admin/login with the demo credentials; asserts 200, returns token. */
  adminLogin: () => Promise<string>;
  /** The successful (paid/refunded) payment id for an order. */
  paymentIdOf: (orderId: string) => Promise<string>;
  /** Drops the schema CASCADE, closes the app pool, clears PG_SEARCH_PATH. */
  teardown: () => Promise<void>;
}

export async function createIntegrationHarness(options?: {
  schemaPrefix?: string;
  /** Overrides the harness default (bt-speaker ×2) for all order helpers. */
  defaultLines?: Array<{ productId: string; qty: number }>;
}): Promise<IntegrationHarness> {
  process.env.DATABASE_URL =
    process.env.DATABASE_URL ?? 'postgres://order_mvp:order_mvp@localhost:5432/order_mvp';
  jest.setTimeout(30000);

  const schema = `${options?.schemaPrefix ?? 'test'}_${Date.now()}_${Math.floor(
    Math.random() * 1e6,
  )}`;
  let refs: FixtureRef = {};

  const setup = async (): Promise<void> => {
    process.env.PG_SEARCH_PATH = schema;
    // Pin the schema per connection (not via ALTER DATABASE) so parallel
    // jest workers running other spec files never interfere with this
    // suite's schema.
    const adminPool = new Pool({
      connectionString: process.env.DATABASE_URL,
      options: `-c search_path=${schema}`,
    });
    await adminPool.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
    await runMigrationsInSchema(adminPool, schema);
    refs = await seed(adminPool);
    adminPool.end();
  };

  const teardown = async (): Promise<void> => {
    const adminPool = new Pool({ connectionString: process.env.DATABASE_URL });
    await adminPool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    adminPool.end();
    delete process.env.PG_SEARCH_PATH;
    await closePool();
  };

  const buyerEmail = 'alice@example.com';

  const defaultLines = () =>
    options?.defaultLines ?? [{ productId: refs['product:bt-speaker'], qty: 2 }];

  const checkoutPayload = (overrides: Record<string, unknown> = {}) => ({
    email: buyerEmail,
    country: 'GB',
    currency: 'GBP',
    lines: defaultLines(),
    ...overrides,
  });

  const createPendingOrder = async (
    overrides: Record<string, unknown> = {},
  ): Promise<{ id: string; expiresAt: string }> => {
    const res = await request(createApp()).post('/orders').send(checkoutPayload(overrides));
    if (res.status !== 201) {
      throw new Error(`createPendingOrder expected 201, got ${res.status}: ${res.text}`);
    }
    return { id: res.body.id as string, expiresAt: res.body.expiresAt as string };
  };

  const createPaidOrder = async (): Promise<OrderSnapshotDto> => {
    const order = await createPendingOrder();
    const res = await request(createApp())
      .post(`/orders/${order.id}/payments`)
      .send({ outcome: 'success' });
    if (res.status !== 200) {
      throw new Error(`createPaidOrder expected 200, got ${res.status}: ${res.text}`);
    }
    return res.body as OrderSnapshotDto;
  };

  const adminLogin = async (): Promise<string> => {
    const res = await request(createApp())
      .post('/admin/login')
      .send({ username: 'admin', password: 'admin-demo' });
    if (res.status !== 200) {
      throw new Error(`adminLogin expected 200, got ${res.status}: ${res.text}`);
    }
    return res.body.token as string;
  };

  const paymentIdOf = async (orderId: string): Promise<string> => {
    const res = await getPool().query<{ id: string }>(
      "SELECT id FROM payments WHERE order_id = $1 AND status IN ('paid', 'refunded')",
      [orderId],
    );
    return res.rows[0]!.id;
  };

  await setup();

  return {
    schema,
    get refs() {
      return refs;
    },
    pool: getPool,
    buyerEmail,
    checkoutPayload,
    createPendingOrder,
    createPaidOrder,
    adminLogin,
    paymentIdOf,
    teardown,
  };
}
