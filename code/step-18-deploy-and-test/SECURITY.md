# Threat Model & Security Controls (Stockroom MCP)

## Assets & Trust Boundaries
- **Assets**: Tenant orders, customer emails, sales notes, product catalog, OAuth tokens, HMAC signing secret, Neon/D1 databases.
- **Boundaries**:
  1. **Client -> Worker (`/mcp`)**: Untrusted internet traffic. Authenticated via OAuth 2.1 Bearer JWT (`iss`, `aud`, `exp`, `scope`).
  2. **Worker -> Neon (`TenantDatabase`)**: Tenant-isolated via PostgreSQL RLS (`app.current_org_id`) per transaction.
  3. **Model -> Tool Confirmation**: Untrusted model arguments vs user-confirmed actions. High-risk actions require HMAC-SHA256-sealed `requestState` bound to `(orgId, userId, action, exp)`.
  4. **DB/CSV -> Model Context**: Stored text (notes, customer names, CSV cells) is untrusted data; wrapped in explicit `<untrusted_data>` delimiters and stripped of control characters so instructions inside data are not treated as system prompts.

## Mitigations
| Threat | Mitigation | Implementation |
| --- | --- | --- |
| Token replay / wrong audience | Strict `aud`, `iss`, `exp` validation | `verifyBearerClaims()` in `src/security.ts` |
| Over-privileged client | Per-tool scope enforcement (`orders:write`, `reports:run`) | `requireScopes()` in `src/security.ts` |
| Cross-tenant confirmation / tampering | HMAC-SHA256 sealed `requestState` bound to `orgId`, `userId`, `action`, `exp` | `sealRequestState()` / `verifyRequestState()` |
| Prompt injection via DB/CSV | Strip control chars & frame untrusted text with explicit delimiters | `wrapUntrustedData()` in `src/security.ts` |
| Abuse / DoS | Durable Object sliding-window rate limit (20 writes / 60s) | `UserState.checkRateLimit()` |
| Repudiation | Structured audit log on all state-changing & security events | `recordAuditEvent()` in `src/security.ts` |
