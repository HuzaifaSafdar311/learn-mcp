-- 0006: Per-company playbook settings with forced RLS

CREATE TABLE IF NOT EXISTS company_playbooks (
  org_id TEXT PRIMARY KEY,
  version INTEGER NOT NULL DEFAULT 1,
  sales_target TEXT NOT NULL DEFAULT '100000 PKR monthly',
  product_terms TEXT NOT NULL DEFAULT 'Standard 30-day net terms',
  sign_off_steps TEXT NOT NULL DEFAULT 'Manager approval required above 10% discount',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON company_playbooks TO app_connector;
REVOKE TRUNCATE ON company_playbooks FROM PUBLIC, app_connector;

ALTER TABLE company_playbooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_playbooks FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_company_playbooks ON company_playbooks
  FOR ALL TO app_connector
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
