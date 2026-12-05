import { useState } from 'react';
import type { ProductDto } from '@order-mvp/shared';

/**
 * Catalog screen (REQ-01): active products with names, descriptions,
 * categories, stock, and explicit GBP/EUR prices shown together (DESIGN.md
 * "Do: show both currencies in the catalog").
 */

interface Props {
  products: ProductDto[];
  selected: Record<string, number>;
  onSelect: (productId: string, qty: number) => void;
}

function stockLabel(product: ProductDto): string {
  if (product.stock > 0) return `${product.stock} in stock`;
  if (product.allowSellingWhenOutOfStock) return 'Backorder allowed';
  return 'Out of stock';
}

export default function Catalog({ products, selected, onSelect }: Props) {
  const [expanded, setExpanded] = useState<string | null>(null);

  return (
    <section aria-label="Catalog">
      {products.length === 0 ? (
        <p className="text-text-secondary py-8 text-center">No products available.</p>
      ) : (
        <ul className="divide-y divide-border-default">
          {products.map((product) => {
            const qty = selected[product.id] ?? 0;
            const sellable = product.stock > 0 || product.allowSellingWhenOutOfStock;
            return (
              <li
                key={product.id}
                className="bg-surface-base hover:bg-surface-raised border-b border-border-default px-4 py-4 transition-colors"
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h3 className="text-text-primary text-[18px] font-semibold">{product.name}</h3>
                    <p className="text-text-secondary mt-1 text-sm">{product.description}</p>
                    <p className="text-text-secondary mt-1 text-xs">
                      <span className="rounded-sm border border-border-default px-1.5 py-0.5">
                        {product.category ?? 'Uncategorised'}
                      </span>
                      {' · '}
                      <span data-testid={`stock-${product.id}`}>{stockLabel(product)}</span>
                    </p>
                  </div>
                  <div className="text-right">
                    {/* Both currencies explicitly (REQ-01) — mono per DESIGN.md. */}
                    <div className="font-mono text-sm">
                      {product.prices.GBP !== undefined && <div>£{product.prices.GBP.toFixed(2)}</div>}
                      {product.prices.EUR !== undefined && <div>€{product.prices.EUR.toFixed(2)}</div>}
                    </div>
                  </div>
                </div>
                {sellable && (
                  <div className="mt-3 flex items-center gap-3">
                    <button
                      type="button"
                      className="rounded-sm border border-border-default px-2 py-1 text-sm disabled:opacity-50"
                      onClick={() => onSelect(product.id, Math.max(qty - 1, 0))}
                      disabled={qty === 0}
                      aria-label={`Decrease quantity of ${product.name}`}
                    >
                      −
                    </button>
                    <span className="font-mono w-8 text-center text-sm" data-testid={`qty-${product.id}`}>
                      {qty}
                    </span>
                    <button
                      type="button"
                      className="rounded-sm border border-border-default px-2 py-1 text-sm"
                      onClick={() => onSelect(product.id, qty + 1)}
                      aria-label={`Increase quantity of ${product.name}`}
                    >
                      +
                    </button>
                    <button
                      type="button"
                      className="text-text-secondary text-xs underline"
                      onClick={() => setExpanded(expanded === product.id ? null : product.id)}
                    >
                      {expanded === product.id ? 'Hide details' : 'Details'}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
