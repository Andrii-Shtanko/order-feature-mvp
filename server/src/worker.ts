import { loadConfig } from './config';
import { getPool, closePool } from './db/pool';
import { seed } from './db/seed';
import { ExpiryService, expiryService } from './features/notifications/expiry';
import {
  notificationService,
  PostgresMailboxTransport,
} from './features/notifications/service';
import { systemClock } from './time/clock';

/**
 * Worker entrypoint (S2, AD-1): a separate process polling Postgres for
 * (a) unpaid orders past their expiry deadline and (b) queued notification
 * intents. All deadline decisions read the injected clock (AD-2); nothing
 * here is browser-dependent (REQ-26/39).
 */

export interface WorkerHandle {
  stop(): Promise<void>;
}

/** Runs one expiry tick and one notification tick; exported for tests. */
export async function runTicks(
  expiry: ExpiryService,
  notifications: ReturnType<typeof notificationService>,
): Promise<{ expired: number; delivered: number }> {
  const expired = await expiry.tick();
  const delivered = await notifications.tick();
  return { expired, delivered };
}

/** Starts the polling loop. Returns a handle used to stop it cleanly. */
export function startWorker(pollIntervalMs?: number): WorkerHandle {
  const config = loadConfig();
  const interval = pollIntervalMs ?? config.workerPollIntervalMs;
  const pool = getPool(config.databaseUrl);
  const clock = systemClock;

  const expiry = expiryService(pool, clock);
  const notifications = notificationService(pool, new PostgresMailboxTransport(pool));

  let stopped = false;
  const timer: NodeJS.Timeout = setInterval(() => {
    if (stopped) return;
    runTicks(expiry, notifications)
      .then(({ expired, delivered }) => {
        if (expired > 0 || delivered > 0) {
          console.log(`[worker] expired=${expired} delivered=${delivered}`);
        }
      })
      .catch((err: unknown) => {
        console.error('[worker] tick failed:', err);
      });
  }, interval);

  console.log(`[worker] polling every ${interval}ms`);

  return {
    async stop(): Promise<void> {
      stopped = true;
      clearInterval(timer);
      await closePool();
    },
  };
}

/** Entrypoint: seed fixtures (idempotent) then poll. */
export async function main(): Promise<void> {
  const config = loadConfig();
  const pool = getPool(config.databaseUrl);
  await pool.query('SELECT 1');
  await seed(pool);
  console.log('[worker] fixtures seeded (idempotent)');

  const worker = startWorker(config.workerPollIntervalMs);
  const shutdown = async (): Promise<void> => {
    await worker.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (require.main === module && process.env.JEST_WORKER_ID === undefined) {
  main().catch((err: unknown) => {
    console.error('[worker] failed to start:', err);
    process.exitCode = 1;
  });
}
