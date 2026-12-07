import { Pool, PoolClient } from 'pg';
import { migration as initMigration } from './migrations/0001_init';
import { migration as paymentsMigration } from './migrations/0002_payments_notifications';
import { migration as refundsMigration } from './migrations/0003_refunds';
import { migration as orderStatusNotificationsMigration } from './migrations/0004_order_status_notifications';
import { migration as productPricesMinorUnitsMigration } from './migrations/0005_product_prices_minor_units';

/**
 * Test-only migration helper: applies all registered migrations to a
 * throwaway schema so integration tests are isolated and repeatable. The
 * migrations only use `pgm.sql`, so a minimal builder shim suffices.
 */

interface SqlBuilder {
  sql: (statement: string) => Promise<void>;
}

interface RegisteredMigration {
  name: string;
  up: (pgm: never) => Promise<void> | void;
}

/** Same ordered list as migrate-cli.ts — kept in sync by convention. */
const MIGRATIONS: RegisteredMigration[] = [
  { name: '0001_init', up: initMigration.up as RegisteredMigration['up'] },
  {
    name: '0002_payments_notifications',
    up: paymentsMigration.up as RegisteredMigration['up'],
  },
  { name: '0003_refunds', up: refundsMigration.up as RegisteredMigration['up'] },
  {
    name: '0004_order_status_notifications',
    up: orderStatusNotificationsMigration.up as RegisteredMigration['up'],
  },
  {
    name: '0005_product_prices_minor_units',
    up: productPricesMinorUnitsMigration.up as RegisteredMigration['up'],
  },
];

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
    for (const migration of MIGRATIONS) {
      await migration.up(pgm as never);
    }
  } finally {
    client.release();
  }
}
