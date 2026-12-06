import { Express, NextFunction, Request, Response } from 'express';
import { Pool } from 'pg';
import { toMailboxMessage } from '../notifications/service';

/**
 * GET /mailbox — local mailbox read seam (REQ-35). Lists delivered
 * confirmation messages, newest last; an empty mailbox is an empty list
 * (the UI renders "No messages yet."). An optional `?email=` scopes the
 * list to one recipient — the demo inbox serves several buyers behind one
 * UI, and a viewer with a session email sees only their own mail. Without
 * the parameter the full mailbox is returned (unauthenticated demo seam,
 * README "Known simplifications").
 */
export function registerMailboxRoutes(app: Express, pool: Pool): void {
  app.get('/mailbox', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const email = typeof req.query.email === 'string' ? req.query.email.trim() : '';
      const scoped = email !== '';
      const result = await pool.query<{
        id: string;
        to_email: string;
        body: string;
        delivered_at: Date;
      }>(
        scoped
          ? `SELECT id, to_email, body, delivered_at
             FROM mailbox_messages
             WHERE to_email = $1
             ORDER BY delivered_at, id`
          : `SELECT id, to_email, body, delivered_at
             FROM mailbox_messages
             ORDER BY delivered_at, id`,
        scoped ? [email] : [],
      );
      res.status(200).json({ messages: result.rows.map(toMailboxMessage) });
    } catch (err) {
      next(err);
    }
  });
}
