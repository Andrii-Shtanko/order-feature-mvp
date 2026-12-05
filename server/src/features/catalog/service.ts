import { Pool } from 'pg';
import { CatalogDto, Currency, ProductDto } from '@order-mvp/shared';

/**
 * Catalog feature (REQ-01): active products with name, description,
 * category, stock, and explicit GBP/EUR prices. Prices are passed through
 * exactly as recorded — never converted or defaulted.
 */

interface ProductDbRow {
  id: string;
  name: string;
  description: string;
  category: string | null;
  stock: number;
  allow_selling_when_out_of_stock: boolean;
  prices: Record<string, number | undefined>;
}

export class CatalogService {
  constructor(private readonly pool: Pool) {}

  async getCatalog(): Promise<CatalogDto> {
    const result = await this.pool.query<ProductDbRow>(
      `SELECT id, name, description, category, stock,
              allow_selling_when_out_of_stock, prices
       FROM products
       WHERE active = true
       ORDER BY name`,
    );

    const products: ProductDto[] = result.rows.map((row) => {
      const prices: Partial<Record<Currency, number>> = {};
      for (const currency of ['GBP', 'EUR'] as const) {
        const value = row.prices[currency];
        if (typeof value === 'number' && Number.isFinite(value)) {
          prices[currency] = value;
        }
      }
      return {
        id: row.id,
        name: row.name,
        description: row.description,
        category: row.category,
        stock: row.stock,
        allowSellingWhenOutOfStock: row.allow_selling_when_out_of_stock,
        prices,
      };
    });

    return { products };
  }
}

export function catalogService(pool: Pool): CatalogService {
  return new CatalogService(pool);
}
