/**
 * Runtime configuration, read from environment with local defaults.
 */

export interface Config {
  port: number;
  databaseUrl: string;
  /** Ten-minute unpaid-order deadline (REQ-25, INV-2). */
  orderExpiryMinutes: number;
  /** Worker poll interval for the expiry + notification ticks (AD-1). */
  workerPollIntervalMs: number;
  logLevel: string;
}

function intFromEnv(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: intFromEnv(env.PORT, 4000),
    databaseUrl:
      env.DATABASE_URL ??
      'postgres://order_mvp:order_mvp@localhost:5432/order_mvp',
    orderExpiryMinutes: intFromEnv(env.ORDER_EXPIRY_MINUTES, 10),
    workerPollIntervalMs: intFromEnv(env.WORKER_POLL_INTERVAL_MS, 5000),
    logLevel: env.LOG_LEVEL ?? 'info',
  };
}
