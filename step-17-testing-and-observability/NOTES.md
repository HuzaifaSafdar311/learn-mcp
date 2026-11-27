# Step 17 — Testing & Observability Notes

## Summary
- Added `src/observability.ts` with `withToolSpan()`, `logStructured()`, `redactSensitive()`, and `sanitizeMeta()`.
- Added `OBSERVABILITY.md` documenting span fields, secret redaction rules, and SLOs.
- Added 30-prompt golden eval suite (`evals/prompts.json`) and runner (`scripts/run-evals.ts`, `npm run evals`).
- Added `.github/workflows/ci.yml` running `build:widgets`, `typecheck`, `test`, and `evals`.
- Added `test/observability.test.ts`.

## Verification
- `npm.cmd run build:widgets`, `npm.cmd run typecheck`, `npm.cmd test`, and `npm.cmd run evals` in `code/step-17-testing-and-observability`.
