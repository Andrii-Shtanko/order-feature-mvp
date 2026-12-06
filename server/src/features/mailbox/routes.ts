import { Express, NextFunction, Request, Response } from 'express';
import { Pool } from 'pg';
import { toMailboxMessage } from '../notifications/service';

/**
 * GET /mailbox — local mailbox read seam (REQ-35). Lists delivered
 * confirmation messages, newest last; an empty mailbox is an empty list
 * (the UI renders "No messages yet.").
 */
export function registerMailboxRoutes(app: Express, pool: Pool): void {
  app.get('/mailbox', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await pool.query<{
        id: string;
        to_email: string;
        body: string;
        delivered_at: Date;
      }>(
        `SELECT id, to_email, body, delivered_at
         FROM mailbox_messages
         ORDER BY delivered_at, id`,
      );
      res.status(200).json({ messages: result.rows.map(toMailboxMessage) });
    } catch (err) {
      next(err);
    }
  });
}
