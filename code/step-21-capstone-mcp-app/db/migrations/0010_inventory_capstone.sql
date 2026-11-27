CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  lead_time_days INTEGER NOT NULL DEFAULT 7,
  email TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS inventory_products (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  sku TEXT NOT NULL,
  name TEXT NOT NULL,
  supplier_id TEXT NOT NULL REFERENCES suppliers(id),
  unit_cost_cents INTEGER NOT NULL CHECK (unit_cost_cents >= 0),
  stock_qty INTEGER NOT NULL DEFAULT 0,
  reorder_point INTEGER NOT NULL DEFAULT 10,
  UNIQUE (org_id, sku)
);

CREATE TABLE IF NOT EXISTS stock_movements (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  product_id TEXT NOT NULL REFERENCES inventory_products(id),
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS purchase_orders (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  supplier_id TEXT NOT NULL REFERENCES suppliers(id),
  status TEXT NOT NULL DEFAULT 'pending',
  total_cents INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS po_items (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  po_id TEXT NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES inventory_products(id),
  qty INTEGER NOT NULL CHECK (qty > 0),
  unit_cost_cents INTEGER NOT NULL CHECK (unit_cost_cents >= 0)
);

ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE po_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY suppliers_rls ON suppliers USING (org_id = current_setting('app.current_org_id', true));
CREATE POLICY inventory_products_rls ON inventory_products USING (org_id = current_setting('app.current_org_id', true));
CREATE POLICY stock_movements_rls ON stock_movements USING (org_id = current_setting('app.current_org_id', true));
CREATE POLICY purchase_orders_rls ON purchase_orders USING (org_id = current_setting('app.current_org_id', true));
CREATE POLICY po_items_rls ON po_items USING (org_id = current_setting('app.current_org_id', true));
