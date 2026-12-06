import { Express, Request, Response, NextFunction } from 'express';
import { adminLogin, requireAdmin } from './auth';

/**
 * Admin route registration (S3): `POST /admin/login` (REQ-42). All other
 * admin seams (orders list/detail/transitions, refund confirm) live with
 * their feature services and are also wrapped in `requireAdmin` (INV-5);
 * they are registered in createApp() with this module's middleware.
 */
export function registerAdminAuthRoutes(app: Express): void {
  app.post('/admin/login', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body ?? {}) as { username?: unknown; password?: unknown };
      const result = adminLogin(body.username, body.password);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });
}

export { requireAdmin };
