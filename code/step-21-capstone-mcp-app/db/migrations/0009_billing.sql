CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  monthly_limit INTEGER NOT NULL,
  price_cents INTEGER NOT NULL
);

INSERT INTO plans (id, name, monthly_limit, price_cents) VALUES
  ('free', 'Free', 100, 0),
  ('pro', 'Pro', 5000, 4900),
  ('enterprise', 'Enterprise', 100000, 29900)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS company_subscriptions (
  org_id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES plans(id),
  status TEXT NOT NULL DEFAULT 'active',
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  last_event_created INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE company_subscriptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY company_subscriptions_tenant_isolation ON company_subscriptions
  USING (org_id = current_setting('app.current_org_id', true));

CREATE TABLE IF NOT EXISTS stripe_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  created_ts INTEGER NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
