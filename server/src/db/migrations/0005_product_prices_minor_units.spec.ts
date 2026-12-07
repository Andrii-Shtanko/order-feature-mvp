import { Pool, PoolClient } from 'pg';
import { migration as migration0005 } from './0005_product_prices_minor_units';

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ?? 'postgres://order_mvp:order_mvp@localhost:5432/order_mvp',
});

/**
 * Migration 0005 unit tests (real Postgres, isolated schema, same pattern as
 * the api.spec.ts harness): conversion of valid major-unit prices, explicit
 * abort on invalid legacy data, and the down-migration round trip.
 */

let client: PoolClient;
let schema: string;

const insertProduct = async (prices: Record<string, unknown>): Promise<string> => {
  const res = await client.query<{ id: string }>(
    `INSERT INTO products (name, description, category, stock, prices)
     VALUES ($1, 'migration probe', 'furniture', 1, $2::jsonb)
     RETURNING id`,
    [`probe-${Math.random().toString(36).slice(2)}`, JSON.stringify(prices)],
  );
  return res.rows[0]!.id;
};

const readPrices = async (id: string): Promise<Record<string, unknown>> => {
  const res = await client.query<{ prices: Record<string, unknown> }>(
    'SELECT prices FROM products WHERE id = $1',
    [id],
  );
  return res.rows[0]!.prices;
};

beforeAll(async () => {
  schema = `test_0005_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  client = (await pool.connect()) as unknown as PoolClient;
  await client.query(`CREATE SCHEMA ${schema}`);
  await client.query(`SET search_path TO ${schema}`);
  // Minimal schema for the probe table (migration-0001 shape, subset).
  await client.query(`
    CREATE TABLE products (
      id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name          TEXT NOT NULL UNIQUE,
      description   TEXT NOT NULL,
      category      TEXT,
      stock         INTEGER NOT NULL CHECK (stock >= 0),
      allow_selling_when_out_of_stock BOOLEAN NOT NULL DEFAULT false,
      prices        JSONB NOT NULL DEFAULT '{}'::jsonb,
      active        BOOLEAN NOT NULL DEFAULT true,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
});

afterAll(async () => {
  await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  client.release();
  await pool.end();
});

beforeEach(async () => {
  // Probe rows are inserted outside the migration transaction (autocommit),
  // so a rolled-back migration leaves them behind — clear them per test.
  await client.query('DELETE FROM products');
});

/**
 * Runs a migration the way migrate-cli does: every statement the migration
 * hands to pgm.sql executes inside one transaction, committed on success,
 * rolled back when any statement throws. The migration function only
 * *collects* statements (node-pg-migrate executes the collected steps after
 * the function returns), so the shim accumulates the promises and this
 * helper awaits every one of them before COMMIT — the exact semantics the
 * plan's rollback acceptance cases rely on.
 */
const runInTransaction = async (dir: 'up' | 'down'): Promise<void> => {
  const statements: Array<Promise<void>> = [];
  await client.query('BEGIN');
  try {
    await migration0005[dir]({
      sql: (statement: string) => {
        statements.push(
          client.query(statement).then(() => undefined),
        );
      },
    } as never);
    await Promise.all(statements);
    await client.query('COMMIT');
  } catch (err) {
    await Promise.allSettled(statements);
    await client.query('ROLLBACK');
    throw err;
  }
};

describe('migration 0005_product_prices_minor_units', () => {
  it('converts valid major-unit values to integer minor units', async () => {
    const id = await insertProduct({ GBP: 79.99, EUR: 92.5, USD: '12.34' });
    await runInTransaction('up');
    const prices = await readPrices(id);
    // Non-GBP/EUR keys pass through value-unchanged (no conversion).
    expect(prices).toEqual({ GBP: 7999, EUR: 9250, USD: '12.34' });
  });

  it('aborts with an explicit error on a 3-decimal price and rolls back', async () => {
    const id = await insertProduct({ GBP: 79.999 });
    await expect(runInTransaction('up')).rejects.toThrow(/not a valid major-unit amount/);
    // Rolled back: the value is untouched.
    expect(await readPrices(id)).toEqual({ GBP: 79.999 });
  });

  it('aborts on a JSON null price and on a negative price', async () => {
    const nullId = await insertProduct({ GBP: null });
    await expect(runInTransaction('up')).rejects.toThrow(/not a valid major-unit amount/);
    expect(await readPrices(nullId)).toEqual({ GBP: null });

    const negativeId = await insertProduct({ GBP: -5 });
    await expect(runInTransaction('up')).rejects.toThrow(/not a valid major-unit amount/);
    expect(await readPrices(negativeId)).toEqual({ GBP: -5 });
  });

  it('leaves non-GBP/EUR keys value-unchanged through up and down', async () => {
    const id = await insertProduct({ GBP: 12.5, zz: 'note' });
    await runInTransaction('up');
    expect(await readPrices(id)).toEqual({ GBP: 1250, zz: 'note' });
    await runInTransaction('down');
    const afterDown = await readPrices(id);
    expect(afterDown.GBP).toBeCloseTo(12.5, 6);
    expect(afterDown.zz).toBe('note');
  });
});
