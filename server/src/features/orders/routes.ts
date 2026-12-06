import { Express, NextFunction, Request, Response } from 'express';
import { ORDER_STATUSES, OrderStatus } from '@order-mvp/shared';
import { OrdersService } from './service';
import { requireAdmin } from '../admin/auth';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function registerOrderRoutes(app: Express, orders: OrdersService): void {
  // GET /orders/:id — buyer order view seam (consumed by S2/S3).
  app.get('/orders/:id', async (req, res, next) => {
    try {
      const id = req.params.id ?? '';
      // A non-UUID id can never resolve to an order — respond with the same
      // 404 shape as an unknown (id-format-valid) order instead of letting a
      // Postgres cast error surface as a 500 (finding #5).
      if (!UUID_PATTERN.test(id)) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      const order = await orders.getOrder(id);
      res.status(200).json(order);
    } catch (err) {
      next(err);
    }
  });

  // GET /admin/orders — order + payment statuses for every order (REQ-40).
  app.get('/admin/orders', requireAdmin, async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const ordersList = await orders.listForAdmin();
      res.status(200).json({ orders: ordersList });
    } catch (err) {
      next(err);
    }
  });

  // GET /admin/orders/:id — snapshot fields + history + refund flag (REQ-41).
  app.get('/admin/orders/:id', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = req.params.id ?? '';
      if (!UUID_PATTERN.test(id)) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      const order = await orders.getForAdmin(id);
      res.status(200).json(order);
    } catch (err) {
      next(err);
    }
  });

  // POST /admin/orders/:id/transitions — guarded admin transition (REQ-43/44/45).
  app.post('/admin/orders/:id/transitions', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = req.params.id ?? '';
      if (!UUID_PATTERN.test(id)) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      const to = (req.body as { to?: unknown } | null)?.to;
      if (typeof to !== 'string' || !ORDER_STATUSES.includes(to as OrderStatus)) {
        res.status(400).json({ error: 'Malformed request body.' });
        return;
      }
      const order = await orders.transition(id, to as OrderStatus);
      res.status(200).json(order);
    } catch (err) {
      next(err);
    }
  });
}
