-- 0008: Sales reports table for Cloudflare Workflows with forced RLS

CREATE TABLE IF NOT EXISTS reports (
  org_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  starter_user_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'waiting_approval', 'published', 'refused')),
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ,
  PRIMARY KEY (org_id, run_id)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON reports TO app_connector;
REVOKE TRUNCATE ON reports FROM PUBLIC, app_connector;

ALTER TABLE reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE reports FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_reports ON reports
  FOR ALL TO app_connector
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
