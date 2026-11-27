-- 0002: Normalized 3NF sales schema with org_id in every primary and foreign key

CREATE TABLE IF NOT EXISTS customers (
  org_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  city TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, customer_id),
  UNIQUE (org_id, email)
);

CREATE TABLE IF NOT EXISTS categories (
  org_id TEXT NOT NULL,
  category_id TEXT NOT NULL,
  name TEXT NOT NULL,
  PRIMARY KEY (org_id, category_id),
  UNIQUE (org_id, name)
);

CREATE TABLE IF NOT EXISTS products (
  org_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  category_id TEXT NOT NULL,
  sku TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  catalog_price_cents INTEGER NOT NULL CHECK (catalog_price_cents >= 0),
  PRIMARY KEY (org_id, product_id),
  UNIQUE (org_id, sku),
  FOREIGN KEY (org_id, category_id) REFERENCES categories (org_id, category_id)
);

CREATE TABLE IF NOT EXISTS orders (
  org_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  order_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('draft', 'confirmed', 'shipped', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, order_id),
  FOREIGN KEY (org_id, customer_id) REFERENCES customers (org_id, customer_id)
);

-- unit_price_cents is intentionally copied at sale time so catalog price updates never rewrite history.
CREATE TABLE IF NOT EXISTS order_items (
  org_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0),
  PRIMARY KEY (org_id, order_id, product_id),
  FOREIGN KEY (org_id, order_id) REFERENCES orders (org_id, order_id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, product_id) REFERENCES products (org_id, product_id)
);

INSERT INTO customers (org_id, customer_id, name, email, city) VALUES
  ('org_demo', 'cust_1', 'Karachi Foods', 'orders@karachifoods.pk', 'Karachi'),
  ('org_demo', 'cust_2', 'Lahore Traders', 'buy@lahoretraders.pk', 'Lahore')
ON CONFLICT DO NOTHING;

INSERT INTO categories (org_id, category_id, name) VALUES
  ('org_demo', 'cat_cold', 'Cold Chain')
ON CONFLICT DO NOTHING;

INSERT INTO products (org_id, product_id, category_id, sku, name, description, catalog_price_cents) VALUES
  ('org_demo', 'prod_1', 'cat_cold', 'CB-20L', 'Cold Box 20L', 'Insulated 20-liter transport box for cold storage and vaccines.', 7000),
  ('org_demo', 'prod_2', 'cat_cold', 'IP-01', 'Ice Pack', 'Reusable phase-change gel pack for cold-chain shipping.', 1000),
  ('org_demo', 'prod_3', 'cat_cold', 'TL-05', 'Thermal Liner', 'Reflective pallet liner for temperature-sensitive freight.', 2500)
ON CONFLICT DO NOTHING;

INSERT INTO orders (org_id, order_id, customer_id, order_date, status) VALUES
  ('org_demo', 'ord_1001', 'cust_1', '2026-01-15', 'shipped'),
  ('org_demo', 'ord_1002', 'cust_1', '2026-02-10', 'confirmed'),
  ('org_demo', 'ord_1003', 'cust_2', '2026-03-05', 'confirmed')
ON CONFLICT DO NOTHING;

INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price_cents) VALUES
  ('org_demo', 'ord_1001', 'prod_1', 2, 7000),
  ('org_demo', 'ord_1001', 'prod_2', 4, 1000),
  ('org_demo', 'ord_1002', 'prod_1', 1, 7000),
  ('org_demo', 'ord_1003', 'prod_3', 5, 2500)
ON CONFLICT DO NOTHING;
