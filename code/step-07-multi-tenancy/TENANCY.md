# Tenancy Decision Record

## Isolation Model Comparison

| Model | Isolation | Cost | Migrations | Noisy Neighbours | Compliance |
| --- | --- | --- | --- | --- | --- |
| **Shared schema + forced RLS (Pool)** | Strong logical isolation enforced by Postgres policies | Lowest (one DB) | Run once | Shared compute/IOPS | Good for SMB |
| **Schema per tenant (Bridge)** | Separate tables per tenant, same DB | Medium | N× schema runs | Shared compute/IOPS | Moderate |
| **Database per tenant (Silo)** | Physical database isolation | Higher | Run across all DBs | Isolated compute/IOPS | Best for enterprise |

## Decision

- **Standard tier (`shared`):** Shared Neon Postgres database with forced row-level security (`app.tenant_id` set per transaction via `forTenant`).
- **Enterprise tier (`dedicated`):** Dedicated Neon Postgres database behind `HYPERDRIVE_ENTERPRISE`, running the exact same schema migrations and RLS policies.
- **Tenant resolution:** `orgId`, `userId`, `role`, and `tier` are resolved once per request from the verified token and D1 `member` table—never from tool arguments.
