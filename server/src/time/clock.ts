/**
 * Injected clock (AD-2, OQ-1): every deadline and expiry decision reads a
 * `Clock`, never `Date.now()` at the call site, so tests can advance time
 * without waiting ten real minutes and the deadline stays data (INV-2).
 */

export interface Clock {
  now(): Date;
}

/** Production clock used by the API and the worker. */
export const systemClock: Clock = {
  now: () => new Date(),
};

/**
 * Test clock: starts at a fixed instant and only moves when a test calls
 * `advance` (or `setTo`). Used by the payments/worker integration suites
 * to cross the expiry deadline without any real waiting.
 */
export class ManualClock implements Clock {
  private current: Date;

  constructor(iso: string | Date = '2026-12-06T12:00:00.000Z') {
    this.current = new Date(iso);
  }

  now(): Date {
    return new Date(this.current.getTime());
  }

  /** Move the clock forward by the given milliseconds (negative allowed). */
  advance(ms: number): Date {
    this.current = new Date(this.current.getTime() + ms);
    return this.now();
  }

  /** Jump the clock to an absolute instant. */
  setTo(iso: string | Date): Date {
    this.current = new Date(iso);
    return this.now();
  }
}
