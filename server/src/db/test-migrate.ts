import { Pool, PoolClient } from 'pg';
import { migration as initMigration } from './migrations/0001_init';

/**
 * Test-only migration helper: applies the 0001 migration to a throwaway
 * schema so integration tests are isolated and repeatable. The migration
 * only uses `pgm.sql`, so a minimal builder shim suffices.
 */

interface SqlBuilder {
  sql: (statement: string) => Promise<void>;
}

export async function runMigrationsInSchema(
  adminPool: Pool,
  schema: string,
): Promise<void> {
  const client: PoolClient = await adminPool.connect();
  const pgm: SqlBuilder = {
    sql: (statement) => client.query(statement).then(() => undefined),
  };
  try {
    await client.query(`SET search_path TO ${schema}`);
    await initMigration.up(pgm as never);
  } finally {
    client.release();
  }
}
