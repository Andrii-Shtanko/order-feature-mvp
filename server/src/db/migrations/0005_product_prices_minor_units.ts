import { MigrationBuilder } from 'node-pg-migrate';

/**
 * 0005_product_prices_minor_units — minor-unit price storage.
 *
 * `products.prices` JSONB values switch from decimal major units
 * (`{"GBP": 79.99}`) to integer minor units (`{"GBP": 7999}`); keys, absent
 * currencies, and the DTO boundary (major units) are unchanged.
 *
 * Validation is strict on purpose: any present `GBP`/`EUR` value that is not a
 * numeric literal, is negative, has more than two fractional digits, or does
 * not scale to an integer aborts the migration transaction with an explicit
 * error — never a silent round, drop, or normalization. `order_lines`
 * historical snapshots stay NUMERIC(12,2) major units and are not touched.
 */
export const migration = {
  up: (pgm: MigrationBuilder): void => {
    pgm.sql(`
      DO $$
      DECLARE
        v record;
      BEGIN
        FOR v IN
          SELECT p.id, kv.key, kv.value
          FROM products p, LATERAL jsonb_each_text(p.prices) AS kv(key, value)
          WHERE kv.key IN ('GBP', 'EUR')
            AND (
              kv.value IS NULL
              OR kv.value = 'null'
              OR kv.value = 'true'
              OR kv.value = 'false'
              OR kv.value !~ '^-?[0-9]+(\\.[0-9]+)?$'
              OR kv.value::numeric < 0
              OR kv.value::numeric > 92233720368547.7
              OR kv.value::numeric <> ROUND(kv.value::numeric, 2)
              OR (kv.value::numeric * 100)::numeric <> ROUND(kv.value::numeric * 100)
            )
        LOOP
          RAISE EXCEPTION 'product %: price %=% is not a valid major-unit amount', v.id, v.key, v.value;
        END LOOP;
      END $$;

      UPDATE products
      SET prices = (
        SELECT COALESCE(
          jsonb_object_agg(
            kv.key,
            CASE
              WHEN kv.key IN ('GBP', 'EUR') THEN to_jsonb((kv.value::numeric * 100)::bigint)
              ELSE to_jsonb(kv.value)
            END
          ),
          '{}'::jsonb
        )
        FROM jsonb_each_text(prices) AS kv(key, value)
      );
    `);
  },
  down: (pgm: MigrationBuilder): void => {
    pgm.sql(`
      UPDATE products
      SET prices = (
        SELECT COALESCE(
          jsonb_object_agg(
            kv.key,
            CASE
              WHEN kv.key IN ('GBP', 'EUR') THEN to_jsonb((kv.value::bigint)::numeric / 100)
              ELSE to_jsonb(kv.value)
            END
          ),
          '{}'::jsonb
        )
        FROM jsonb_each_text(prices) AS kv(key, value)
      );
    `);
  },
};
