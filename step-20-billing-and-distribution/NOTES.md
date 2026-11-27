# Step 20 — Billing & Distribution Notes

## Summary
- Added Neon migration `db/migrations/0009_billing.sql` (`plans`, `company_subscriptions` with RLS, `stripe_events`).
- Added `CompanyBilling` Durable Object (`org:<orgId>`) in `src/billing.ts` for atomic monthly usage metering, idempotent webhook deduplication, and out-of-order timestamp protection.
- Added `verifyStripeSignature()` (HMAC-SHA256 `t=...,v1=...` with 5-minute replay window) and `/webhooks/stripe` handler.
- Added `get_my_plan` tool, `PlanUsage.tsx` widget, and `DISTRIBUTION.md`.
- Added `test/billing.test.ts` covering quota limits, valid/tampered Stripe signatures, duplicate replay rejection, out-of-order rejection, and cross-tenant isolation.

## Verification
- `npm.cmd run build:widgets`, `npm.cmd run typecheck`, `npm.cmd test` in `code/step-20-billing-and-distribution`.
