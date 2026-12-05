import { MigrationBuilder } from 'node-pg-migrate';

/**
 * 0001_init — S1 schema.
 *
 * Creates customers, products (JSONB GBP/EUR prices), coupons,
 * customer_coupons, orders, order_lines, and stock_reservations.
 *
 * Deliberately NOT created here (S2/S3 own them): payments,
 * notification_intents, mailbox_messages, order status history.
 */

export const migration = {
  up: (pgm: MigrationBuilder): void => {
    pgm.sql(`
    CREATE TABLE customers (
      id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      email         TEXT NOT NULL UNIQUE,
      country       TEXT NOT NULL,
      currency      TEXT NOT NULL,
      completed_orders_count INTEGER NOT NULL DEFAULT 0,
      abandoned_orders_count INTEGER NOT NULL DEFAULT 0,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE TABLE products (
      id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name          TEXT NOT NULL UNIQUE,
      description   TEXT NOT NULL,
      category      TEXT,
      stock         INTEGER NOT NULL CHECK (stock >= 0),
      allow_selling_when_out_of_stock BOOLEAN NOT NULL DEFAULT false,
      /* Explicit per-currency unit prices, e.g. {"GBP": 49.99, "EUR": 57.99}. */
      prices        JSONB NOT NULL DEFAULT '{}'::jsonb,
      active        BOOLEAN NOT NULL DEFAULT true,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE TABLE coupons (
      id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      code              TEXT NOT NULL UNIQUE,
      discount_percent  INTEGER NOT NULL CHECK (discount_percent > 0 AND discount_percent <= 100),
      category          TEXT,
      expires_at        TIMESTAMPTZ NOT NULL,
      created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE TABLE customer_coupons (
      customer_id  UUID NOT NULL REFERENCES customers(id),
      coupon_id    UUID NOT NULL REFERENCES coupons(id),
      PRIMARY KEY (customer_id, coupon_id)
    );

    CREATE TABLE orders (
      id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      customer_id   UUID NOT NULL REFERENCES customers(id),
      country       TEXT NOT NULL,
      currency      TEXT NOT NULL,
      status        TEXT NOT NULL DEFAULT 'pending',
      coupon_id     UUID REFERENCES coupons(id),
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
      expires_at    TIMESTAMPTZ NOT NULL
    );

    CREATE TABLE order_lines (
      id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      order_id      UUID NOT NULL REFERENCES orders(id),
      product_id    UUID NOT NULL REFERENCES products(id),
      qty           INTEGER NOT NULL CHECK (qty > 0),
      qty_in_stock  INTEGER NOT NULL CHECK (qty_in_stock >= 0),
      backordered_qty INTEGER NOT NULL CHECK (backordered_qty >= 0),
      /* Server-calculated snapshot amounts (INV-4), 2 dp major units. */
      unit_price    NUMERIC(12,2) NOT NULL,
      discount      NUMERIC(12,2) NOT NULL DEFAULT 0,
      vat           NUMERIC(12,2) NOT NULL DEFAULT 0,
      line_total    NUMERIC(12,2) NOT NULL
    );

    CREATE TABLE stock_reservations (
      id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      order_id      UUID NOT NULL REFERENCES orders(id),
      product_id    UUID NOT NULL REFERENCES products(id),
      qty           INTEGER NOT NULL CHECK (qty > 0),
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    `);
  },
  down: (pgm: MigrationBuilder): void => {
    pgm.sql(`
      DROP TABLE IF EXISTS stock_reservations;
      DROP TABLE IF EXISTS order_lines;
      DROP TABLE IF EXISTS orders;
      DROP TABLE IF EXISTS customer_coupons;
      DROP TABLE IF EXISTS coupons;
      DROP TABLE IF EXISTS products;
      DROP TABLE IF EXISTS customers;
    `);
  },
};
