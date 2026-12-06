import { randomBytes } from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { loadConfig } from '../../config';
import { unauthorized } from '../../http/errors';

/**
 * Demo admin auth (S3, REQ-42, INV-5).
 *
 * `POST /admin/login` exchanges the demo credentials from server config for
 * an opaque, cryptographically random bearer token held in an in-memory Map.
 * `requireAdmin` rejects any `/admin/*` call without a valid bearer token
 * with a generic 401 (no detail about which part failed). Sessions carry a
 * 24h TTL (B.9) — long enough for any demo session, but finite.
 *
 * MVP scope (plan Design Notes): tokens live in this process only — the
 * docker-compose deployment runs a single API instance, so restarts log
 * admins out and multi-instance deployments would need a shared store.
 */

interface AdminSession {
  username: string;
  createdAt: Date;
}

const sessions = new Map<string, AdminSession>();

/** Sessions older than this are rejected and evicted (B.9). */
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

/** TTL check, factored out so tests can drive expiry without waiting. */
function isExpired(session: AdminSession, now: number): boolean {
  return now - session.createdAt.getTime() >= SESSION_TTL_MS;
}

/** 401 helper: generic message, never leaks whether the username existed. */
function loginFailed(): never {
  throw unauthorized('Invalid admin credentials.');
}

export function adminLogin(username: unknown, password: unknown): { token: string } {
  if (typeof username !== 'string' || typeof password !== 'string') {
    loginFailed();
  }
  const config = loadConfig();
  if (username !== config.adminUsername || password !== config.adminPassword) {
    loginFailed();
  }
  const token = randomBytes(32).toString('hex');
  sessions.set(token, { username, createdAt: new Date() });
  return { token };
}

/**
 * True when the request carries a bearer token issued by adminLogin that is
 * still within the 24h TTL (B.9); expired sessions are evicted on sight.
 */
export function isAdminTokenValid(header: string | undefined): boolean {
  if (!header) return false;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) return false;
  const session = sessions.get(match[1]!);
  if (!session) return false;
  if (isExpired(session, Date.now())) {
    sessions.delete(match[1]!);
    return false;
  }
  return true;
}

/**
 * Express middleware for every admin seam (INV-5): a missing or unknown
 * bearer token is a generic 401 in the shared `{ error }` shape.
 */
export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!isAdminTokenValid(req.headers.authorization)) {
    res.status(401).json({ error: 'Unauthorized.' });
    return;
  }
  next();
}

/** Test seam: clears all issued tokens between suites. */
export function resetAdminSessions(): void {
  sessions.clear();
}
