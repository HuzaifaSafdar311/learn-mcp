-- 0001: Unnormalized flat sales staging table (demonstrates 1NF/2NF/3NF anomalies)
CREATE SCHEMA IF NOT EXISTS staging;

CREATE TABLE IF NOT EXISTS staging.flat_sales (
  row_id SERIAL PRIMARY KEY,
  org_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  order_date DATE NOT NULL,
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_city TEXT NOT NULL,
  products_summary TEXT NOT NULL,
  line_total_cents INTEGER NOT NULL
);

INSERT INTO staging.flat_sales (org_id, order_id, order_date, customer_name, customer_email, customer_city, products_summary, line_total_cents)
VALUES
  ('org_demo', 'ord_1001', '2026-01-15', 'Karachi Foods', 'orders@karachifoods.pk', 'Karachi', 'Cold Box 20L x2, Ice Pack x4', 18000),
  ('org_demo', 'ord_1002', '2026-02-10', 'Karachi Foods', 'orders@karachifoods.pk', 'KHI', 'Cold Box 20L x1', 7000),
  ('org_demo', 'ord_1003', '2026-03-05', 'Lahore Traders', 'buy@lahoretraders.pk', 'Lahore', 'Thermal Liner x5', 12500);
