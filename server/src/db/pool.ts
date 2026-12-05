import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';

/**
 * Postgres pool for the API. One pool per process; queries that must be
 * atomic (checkout) use `withTransaction`.
 */

let pool: Pool | null = null;

/**
 * Test seam: when PG_SEARCH_PATH is set, every connection is pinned to that
 * schema so integration tests run against an isolated schema.
 */
function schemaOptions(): string | undefined {
  const schema = process.env.PG_SEARCH_PATH;
  return schema ? `-c search_path=${schema}` : undefined;
}

export function getPool(databaseUrl?: string): Pool {
  if (!pool) {
    pool = new Pool({
      connectionString:
        databaseUrl ??
        process.env.DATABASE_URL ??
        'postgres://order_mvp:order_mvp@localhost:5432/order_mvp',
      max: 10,
      options: schemaOptions(),
    });
  }
  return pool;
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

export async function query<T extends QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<QueryResult<T>> {
  return getPool().query<T>(text, params as unknown[]);
}

/**
 * Runs `fn` inside one transaction. Throws aborts and rolls back; a resolved
 * value is committed. Used by checkout so stock reservation and the snapshot
 * commit or fail together (REQ-09/11).
 */
export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
