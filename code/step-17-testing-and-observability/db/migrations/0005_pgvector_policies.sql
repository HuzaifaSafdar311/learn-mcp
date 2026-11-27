-- 0005: pgvector extension, policy_documents, policy_passages, and product description embeddings

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS policy_documents (
  org_id TEXT NOT NULL,
  document_id TEXT NOT NULL,
  title TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, document_id)
);

CREATE TABLE IF NOT EXISTS policy_passages (
  org_id TEXT NOT NULL,
  document_id TEXT NOT NULL,
  line INTEGER NOT NULL CHECK (line > 0),
  content TEXT NOT NULL,
  embedding vector(1024) NOT NULL,
  PRIMARY KEY (org_id, document_id, line),
  FOREIGN KEY (org_id, document_id) REFERENCES policy_documents (org_id, document_id) ON DELETE CASCADE
);

ALTER TABLE products ADD COLUMN IF NOT EXISTS description_embedding vector(1024);

CREATE INDEX IF NOT EXISTS idx_policy_passages_embedding
  ON policy_passages USING hnsw (embedding vector_cosine_ops);

GRANT SELECT, INSERT, UPDATE, DELETE ON policy_documents, policy_passages TO app_connector;
REVOKE TRUNCATE ON policy_documents, policy_passages FROM PUBLIC, app_connector;

ALTER TABLE policy_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE policy_documents FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_policy_documents ON policy_documents
  FOR ALL TO app_connector
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

ALTER TABLE policy_passages ENABLE ROW LEVEL SECURITY;
ALTER TABLE policy_passages FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_policy_passages ON policy_passages
  FOR ALL TO app_connector
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
