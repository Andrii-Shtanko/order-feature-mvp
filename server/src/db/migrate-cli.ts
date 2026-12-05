import { PoolClient } from 'pg';
import { migration } from './migrations/0001_init';
import { closePool, getPool } from './pool';

/**
 * Migration entrypoint for local development:
 *   DATABASE_URL=... npm run migrate -w server
 *
 * Applies 0001_init idempotently (CREATE TABLE without IF NOT EXISTS would
 * fail on re-run, so an applied marker table is used).
 */

const applied = async (client: PoolClient): Promise<boolean> => {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  const result = await client.query<{ name: string }>(
    'SELECT name FROM schema_migrations WHERE name = $1',
    ['0001_init'],
  );
  return result.rows.length > 0;
};

export async function migrate(): Promise<void> {
  const pool = getPool();
  const client = await pool.connect();
  try {
    if (await applied(client)) {
      console.log('Migration 0001_init already applied.');
      return;
    }
    await client.query('BEGIN');
    await migration.up({
      sql: (statement: string) => client.query(statement).then(() => undefined),
    } as never);
    await client.query(
      'INSERT INTO schema_migrations (name) VALUES ($1)',
      ['0001_init'],
    );
    await client.query('COMMIT');
    console.log('Applied migration 0001_init.');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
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
