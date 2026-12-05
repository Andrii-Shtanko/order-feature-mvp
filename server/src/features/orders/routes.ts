import { Express } from 'express';
import { OrdersService } from './service';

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
}
