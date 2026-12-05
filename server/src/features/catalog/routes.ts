import { Express } from 'express';
import { CatalogService } from './service';
import { GENERIC_SERVER_ERROR } from '../../http/errors';

export function registerCatalogRoutes(app: Express, catalogService: CatalogService): void {
  // REQ-01: catalog of active products with GBP/EUR prices.
  app.get('/products', async (_req, res, next) => {
    try {
      const catalog = await catalogService.getCatalog();
      res.status(200).json(catalog);
    } catch (err) {
      // REQ-01 error handling: 500 with a generic error, no internals leaked.
      console.error('[catalog] failed to load catalog:', err);
      next(new Error(GENERIC_SERVER_ERROR));
    }
  });
}
