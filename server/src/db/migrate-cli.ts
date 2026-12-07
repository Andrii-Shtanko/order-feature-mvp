import { PoolClient } from 'pg';
import { migration as migration0001 } from './migrations/0001_init';
import { migration as migration0002 } from './migrations/0002_payments_notifications';
import { migration as migration0003 } from './migrations/0003_refunds';
import { migration as migration0004 } from './migrations/0004_order_status_notifications';
import { migration as migration0005 } from './migrations/0005_product_prices_minor_units';
import { closePool, getPool } from './pool';

/**
 * Migration entrypoint for local development:
 *   DATABASE_URL=... npm run migrate -w server
 *
 * Applies each registered migration idempotently (CREATE TABLE without
 * IF NOT EXISTS would fail on re-run, so an applied marker row per
 * migration name is used).
 */

interface RegisteredMigration {
  name: string;
  up: (pgm: never) => Promise<void> | void;
}

/** All migrations in order; add new ones to the end of this list. */
const MIGRATIONS: RegisteredMigration[] = [
  { name: '0001_init', up: migration0001.up as RegisteredMigration['up'] },
  {
    name: '0002_payments_notifications',
    up: migration0002.up as RegisteredMigration['up'],
  },
  { name: '0003_refunds', up: migration0003.up as RegisteredMigration['up'] },
  {
    name: '0004_order_status_notifications',
    up: migration0004.up as RegisteredMigration['up'],
  },
  {
    name: '0005_product_prices_minor_units',
    up: migration0005.up as RegisteredMigration['up'],
  },
];

const ensureMarkerTable = async (client: PoolClient): Promise<void> => {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
};

const isApplied = async (client: PoolClient, name: string): Promise<boolean> => {
  const result = await client.query<{ name: string }>(
    'SELECT name FROM schema_migrations WHERE name = $1',
    [name],
  );
  return result.rows.length > 0;
};

export async function migrate(): Promise<void> {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await ensureMarkerTable(client);
    for (const migration of MIGRATIONS) {
      if (await isApplied(client, migration.name)) {
        console.log(`Migration ${migration.name} already applied.`);
        continue;
      }
      await client.query('BEGIN');
      try {
        await migration.up({
          sql: (statement: string) => client.query(statement).then(() => undefined),
        } as never);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [
          migration.name,
        ]);
        await client.query('COMMIT');
        console.log(`Applied migration ${migration.name}.`);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    }
  } finally {
    client.release();
    await closePool();
  }
}

if (require.main === module && process.env.JEST_WORKER_ID === undefined) {
  migrate().catch((err: unknown) => {
    console.error('Migration failed:', err);
    process.exitCode = 1;
  });
}
