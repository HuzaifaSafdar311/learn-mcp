# Step 18 — Deploy & Test Notes

## Summary
- Added `env.staging` and `env.production` environments in `wrangler.jsonc`.
- Added `deploy:staging` and `deploy:production` scripts in `package.json`.
- Updated `.github/workflows/ci.yml` to gate staging deploy on `verify` and production deploy on `deploy_staging` + manual `production` environment approval.
- Added `RELEASE.md` with pre-release checks, cross-client smoke test matrix, and `wrangler rollback` instructions.

## Verification
- `npm.cmd run build:widgets`, `npm.cmd run typecheck`, `npm.cmd test`, `npm.cmd run evals` in `code/step-18-deploy-and-test`.
