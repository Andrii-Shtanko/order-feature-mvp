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
  /**
   * Demo admin credentials (REQ-42, INV-5). Local MVP defaults; both are
   * env-overridable so a deployment can change them without a rebuild.
   */
  adminUsername: string;
  adminPassword: string;
}

/**
 * Reads a positive integer from the environment (B.11): a missing value, a
 * non-number, 0 or a negative all fall back to the given default and log a
 * warn — `ORDER_EXPIRY_MINUTES=0` would otherwise make every order born
 * expired, and `WORKER_POLL_INTERVAL_MS=0` would drive a hot loop.
 */
function positiveIntFromEnv(name: string, value: string | undefined, fallback: number): number {
  // A missing variable is the normal case (defaults in effect) — no warn.
  // Warn only for a present-but-invalid value, and only once per variable.
  if (value === undefined || value === '') {
    return fallback;
  }
  const parsed = Number.parseInt(value, 10);
  if (Number.isFinite(parsed) && parsed > 0) {
    return parsed;
  }
  console.warn(
    `[config] ${name}=${value} is not a positive integer — using default ${fallback}.`,
  );
  return fallback;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: positiveIntFromEnv('PORT', env.PORT, 4000),
    databaseUrl:
      env.DATABASE_URL ??
      'postgres://order_mvp:order_mvp@localhost:5432/order_mvp',
    orderExpiryMinutes: positiveIntFromEnv(
      'ORDER_EXPIRY_MINUTES',
      env.ORDER_EXPIRY_MINUTES,
      10,
    ),
    workerPollIntervalMs: positiveIntFromEnv(
      'WORKER_POLL_INTERVAL_MS',
      env.WORKER_POLL_INTERVAL_MS,
      5000,
    ),
    logLevel: env.LOG_LEVEL ?? 'info',
    adminUsername: env.ADMIN_USERNAME ?? 'admin',
    adminPassword: env.ADMIN_PASSWORD ?? 'admin-demo',
  };
}
