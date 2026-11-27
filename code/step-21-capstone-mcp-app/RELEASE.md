# Release & Cross-Client Test Plan

## 1. Pre-Release Checklist
- [ ] `npm run build:widgets && npm run typecheck && npm test && npm run evals` passes.
- [ ] D1 & Neon migrations applied to staging before deploying Worker.
- [ ] `BETTER_AUTH_SECRET` and Hyperdrive/Neon secrets verified in Cloudflare dashboard.

## 2. Manual Cross-Client Smoke Matrix (Staging)
| Client | OAuth PKCE Connect | Tool Call (`create_note`, `list_members`) | Widget / Resource Render | Elicitation / Fallback |
| --- | --- | --- | --- | --- |
| ChatGPT Apps | [ ] | [ ] | [ ] | [ ] |
| Claude Desktop / Web | [ ] | [ ] | [ ] | [ ] |
| VS Code MCP | [ ] | [ ] | [ ] | [ ] |
| MCP Inspector | [ ] | [ ] | [ ] | [ ] |

## 3. Production Promotion & Rollback
1. Approve `production` GitHub environment after staging smoke checks pass.
2. Verify `/health` or `/.well-known/oauth-protected-resource` returns `200` on production URL.
3. **Rollback**: run `npx wrangler rollback --env production` to immediately revert to the previous Worker version, and inspect `wrangler tail --env production` for structured error logs.
