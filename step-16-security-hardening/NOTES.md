# Step 16 — Security Hardening Notes

## Summary
- Added `SECURITY.md` threat model covering client-to-Worker auth, Worker-to-Neon RLS, confirmation integrity, untrusted DB/CSV data framing, rate limiting, and audit logging.
- Added `src/security.ts` with:
  - `verifyBearerClaims()` for strict `iss`, `aud`, `exp`, and `sub` validation.
  - `requireScopes()` for per-tool scope checks.
  - `sealRequestState()` & `verifyRequestState()` using HMAC-SHA256 bound to `orgId`, `userId`, `action`, and expiry.
  - `wrapUntrustedData()` for stripping control characters and framing DB/CSV text in `<untrusted_data>` delimiters.
  - `buildAuditEntry()` for structured audit events.
- Added `test/security.test.ts` verifying token claim rejection, scope enforcement, tampered/expired/cross-tenant `requestState` rejection, prompt-injection framing, and audit entries.

## Verification
- `npm.cmd run build:widgets`, `npm.cmd run typecheck`, `npm.cmd test` in `code/step-16-security-hardening`.
