import express, { Express } from 'express';
import { loadConfig } from './config';
import { getPool, closePool } from './db/pool';
import { seed } from './db/seed';
import { errorHandler } from './http/errors';
import { catalogService } from './features/catalog/service';
import { registerCatalogRoutes } from './features/catalog/routes';
import { checkoutService } from './features/checkout/service';
import { registerCheckoutRoutes } from './features/checkout/routes';
import { ordersService } from './features/orders/service';
import { registerOrderRoutes } from './features/orders/routes';
import { paymentService } from './features/payments/service';
import { registerPaymentRoutes } from './features/payments/routes';
import { registerAdminAuthRoutes } from './features/admin/routes';
import { registerMailboxRoutes } from './features/mailbox/routes';
import { systemClock } from './time/clock';

/**
 * API application factory. Separated from the listening entrypoint so tests
 * can drive the full HTTP surface with supertest against a real Postgres.
 */
export function createApp(): Express {
  const app = express();
  app.use(express.json());

  const pool = getPool();

  registerCatalogRoutes(app, catalogService(pool));
  // The clock is threaded through checkout too (AD-2): expires_at comes
  // from the injected clock, never `new Date()` at the call site.
  registerCheckoutRoutes(
    app,
    checkoutService(pool, loadConfig().orderExpiryMinutes, systemClock),
  );
  registerOrderRoutes(app, ordersService(pool));
  registerPaymentRoutes(app, paymentService(pool, systemClock));
  registerAdminAuthRoutes(app);
  registerMailboxRoutes(app, pool);

  app.get('/healthz', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.status(200).json({ status: 'ok' });
    } catch (err) {
      console.error('[healthz] database unreachable:', err);
      res.status(503).json({ status: 'degraded' });
    }
  });

  // 404 for unknown routes — generic, no detail.
  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });

  app.use(errorHandler);
  return app;
}

/** Entrypoint: seed fixtures at start (plan Design Notes), then listen. */
export async function main(): Promise<void> {
  const config = loadConfig();
  const pool = getPool(config.databaseUrl);

  await pool.query('SELECT 1');
  await seed(pool);
  console.log('[api] fixtures seeded (idempotent)');

  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`[api] listening on http://localhost:${config.port}`);
  });

  const shutdown = async (): Promise<void> => {
    server.close();
    await closePool();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (require.main === module && process.env.JEST_WORKER_ID === undefined) {
  main().catch((err) => {
    console.error('[api] failed to start:', err);
    process.exitCode = 1;
  });
}
