import { Express, NextFunction, Request, Response } from 'express';
import { PaymentService } from './service';
import { requireAdmin } from '../admin/auth';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OUTCOMES = ['success', 'failure'] as const;

/**
 * POST /orders/:id/payments — simulated payment seam (S2).
 * Success returns the paid snapshot; simulated failure is a 422 retry
 * prompt; a late attempt is a 409 against the expiry deadline (INV-3).
 *
 * S3 additions: POST /orders/:id/refund-request (buyer, REQ-47/48) and
 * POST /admin/refunds/:paymentId/confirm (admin, REQ-49–52, INV-5 bearer).
 */
export function registerPaymentRoutes(app: Express, payments: PaymentService): void {
  app.post('/orders/:id/payments', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = req.params.id ?? '';
      // A non-UUID id can never resolve to an order — same 404 shape as
      // the buyer order view.
      if (!UUID_PATTERN.test(id)) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      const outcome = (req.body as { outcome?: unknown } | null)?.outcome;
      if (!OUTCOMES.includes(outcome as (typeof OUTCOMES)[number])) {
        res.status(400).json({ error: 'Malformed request body.' });
        return;
      }
      const snapshot = await payments.pay(id, {
        outcome: outcome as 'success' | 'failure',
      });
      res.status(200).json(snapshot);
    } catch (err) {
      next(err);
    }
  });

  // POST /orders/:id/refund-request — buyer full-refund request (REQ-47/48).
  app.post('/orders/:id/refund-request', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = req.params.id ?? '';
      if (!UUID_PATTERN.test(id)) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      const result = await payments.requestRefund(id);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  // POST /admin/refunds/:paymentId/confirm — admin confirm (REQ-49–52).
  app.post('/admin/refunds/:paymentId/confirm', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = req.params.paymentId ?? '';
      if (!UUID_PATTERN.test(id)) {
        res.status(404).json({ error: 'Payment not found.' });
        return;
      }
      const result = await payments.confirmRefund(id);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });
}
