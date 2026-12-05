import { Express, NextFunction, Request, Response } from 'express';
import { CheckoutService } from './service';
import { validateCheckout } from './validate';

const COUPON_CODE_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export function registerCheckoutRoutes(app: Express, checkout: CheckoutService): void {
  // GET /checkout/context?email= — REQ-04 prefill: customer delivery
  // country/currency defaults. Always 200; unknown emails get neutral
  // system defaults so the response never reveals existence (REQ-03).
  app.get('/checkout/context', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const raw = req.query.email;
      const email = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
      if (email === '') {
        res.status(200).json({ country: 'GB', currency: 'GBP' });
        return;
      }
      const context = await checkout.checkoutContext(email);
      res.status(200).json(context);
    } catch (err) {
      next(err);
    }
  });

  // GET /coupons/:code — resolve a coupon CODE to its UUID (finding #1):
  // the client collects human-readable codes, POST /orders takes couponId.
  app.get('/coupons/:code', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const code = req.params.code ?? '';
      if (!COUPON_CODE_PATTERN.test(code)) {
        res.status(404).json({ error: "This coupon can't be applied to your order." });
        return;
      }
      const coupon = await checkout.resolveCouponCode(code);
      res.status(200).json(coupon);
    } catch (err) {
      next(err);
    }
  });

  // POST /orders — checkout (REQ-02..15, REQ-24/25; INV-4, INV-8).
  app.post('/orders', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const payload = validateCheckout(req.body);
      const snapshot = await checkout.checkout(payload);
      res.status(201).json(snapshot);
    } catch (err) {
      next(err);
    }
  });
}
