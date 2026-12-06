import { adminLogin, isAdminTokenValid, resetAdminSessions } from './auth';

/**
 * Unit tests for the admin session TTL (B.9): a bearer token issued by
 * adminLogin stops validating 24h after issue and is evicted on sight —
 * `createdAt` is now actually read. Time is driven through
 * jest.spyOn(Date, 'now') so no test waits.
 */

describe('admin session TTL (B.9)', () => {
  beforeEach(() => {
    resetAdminSessions();
    jest.spyOn(Date, 'now');
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const bearer = (token: string) => `Bearer ${token}`;

  it('accepts a freshly issued token', () => {
    const { token } = adminLogin('admin', 'admin-demo');
    expect(isAdminTokenValid(bearer(token))).toBe(true);
  });

  it('rejects a token older than the 24h TTL and evicts it', () => {
    const { token } = adminLogin('admin', 'admin-demo');
    const issuedAt = Date.now();

    // Just inside the TTL: still valid.
    jest.spyOn(Date, 'now').mockReturnValue(issuedAt + 24 * 60 * 60 * 1000 - 1);
    expect(isAdminTokenValid(bearer(token))).toBe(true);

    // One tick past the TTL: rejected...
    jest.spyOn(Date, 'now').mockReturnValue(issuedAt + 24 * 60 * 60 * 1000);
    expect(isAdminTokenValid(bearer(token))).toBe(false);
    // ...and evicted — a faked rollback of the clock does not resurrect it.
    jest.spyOn(Date, 'now').mockReturnValue(issuedAt);
    expect(isAdminTokenValid(bearer(token))).toBe(false);
  });

  it('rejects unknown and malformed Authorization headers as before', () => {
    adminLogin('admin', 'admin-demo');
    expect(isAdminTokenValid(undefined)).toBe(false);
    expect(isAdminTokenValid('')).toBe(false);
    expect(isAdminTokenValid('not-a-bearer')).toBe(false);
    expect(isAdminTokenValid(bearer('made-up-token'))).toBe(false);
  });
});
