# Phase 0 Report — Week 1: Skeleton & Rails

**Date:** 2026-12-09 · **Repo:** `/home/z/my-project/sqltosheets`
**Commit:** `b6904de` — "P0 week 1: monorepo skeleton, schema v1, auth, health, CI — 22 tests green"

## What's done

| P0 §2 task | Status | Evidence |
| --- | --- | --- |
| 1. Monorepo scaffold | ✅ | pnpm workspaces: `apps/web`, `apps/workers`, `packages/shared`; one lockfile; 3 packages |
| 2. Drizzle schema v1 | ✅ | All 13 tables from [09] §3 verbatim; migration `0000_schema-v1.sql` generated + parity-tested |
| 3. Auth | ✅ | signup/login/logout/reset-request/reset-confirm; Argon2id; sealed `__Host-sqlts` cookie; HIBP check; rate limit; session registry |
| 4. CI | ✅ | `scripts/ci.sh` (local, green) mirroring `.github/workflows/ci.yml`; audit clean |
| 5. Docker | ◐ recipe only | `Dockerfile` (multi-stage, non-root) + `docker-compose.yml` — no Docker daemon in sandbox |
| 6. Stripe + Google groundwork | ❌ external | Needs your accounts: see "What needs you" |
| 7. App shell | ❌ deferred | Next.js UI shell is P0 stretch; route handlers are library-level and fully tested |
| 8. Observability | ✅ | `/healthz` (200/503 with DB+Redis checks); JSON-lines scrubbed logging |

## Test evidence (22 green — `pnpm -r test`)

| Suite | Result | Covers |
| --- | --- | --- |
| web `auth.integration.test.ts` | 9/9 ✅ | TC-SEC-01 (breached pw, never logged), TC-SEC-02 (brute force 429+retry-after), TC-SEC-05 (tampered cookie 401, no stack), TC-ACC-04 (reset single-use, 60-min expiry, sessions killed), no-enumeration 202, [10] §4.1 happy path, logout kills session |
| web `health.integration.test.ts` | 2/2 ✅ | 200 ok / 503 Redis-down |
| web `envelope.unit.test.ts` | 5/5 ✅ | [10] §2 envelope shape, class→HTTP map, log scrubber (S-7 canary shape) |
| shared `schema-parity.test.ts` | 5/5 ✅ | 13 tables present, runs idempotency unique, secret columns, tier limits |
| workers `worker-smoke.test.ts` | 1/1 ✅ | boots + exits cleanly, structured log lines |

Red-before-green was honored on the auth suite: first runs failed (missing
migration path, session-kill gaps, logout not revoking) and went green only
after the fixes — three of those intermediate failures were real contract
gaps the tests caught ([11] §3.2 session records; TC-ACC-04 session
invalidation), which is exactly what test-first is for.

## Security gate (00 §9.9)

- [x] No hardcoded secrets; session key generated at boot (ENV wiring is P1 with the deploy pipeline)
- [x] All inputs zod-validated (signup/login/reset schemas at boundary)
- [x] All queries parameterized (Drizzle query builder; no string SQL anywhere)
- [x] AuthZ on every mutation (account-scoped routes; full resource ownership matrix lands with sources/queries in P1)
- [x] Rate limits on auth routes (5/min/IP, fixed-window now; Redis token bucket in P1 wk3)
- [x] Headers/CSP — N/A this phase (no HTTP server layer yet; S-6 asserts at Next.js shell)
- [x] Errors generic to clients; details in log envelope only
- [x] Logs redacted (scrubber drops password/token/secret/authorization/refresh/credential)
- [x] `pnpm audit` clean (zod 3→4 upgrade cleared GHSA-mrhx-c7xc-m3w5)
- [x] No new dependency without justification: pglite (embedded PG for sandbox parity), @node-rs/argon2 (native Argon2id), drizzle-kit (migrations), zod, drizzle-orm, vitest, tsx. Zero beyond the [00] §3 stack table — pglite stands in for Supabase Postgres locally; same SQL runs against both.

## What's mocked / sandbox-mapped (honesty ledger)

1. **PostgreSQL → PGlite** (embedded WASM Postgres, same dialect + same
   migration SQL file). In production: Supabase PG 15 via
   `drizzle-orm/node-postgres` — the repository layer already types
   against `NodePgDatabase`.
2. **Redis → in-memory limiter** (same interface; Redis token bucket lands
   with BullMQ in P1 wk3).
3. **Postmark → stub**: reset tokens surface via a test hook (`resetTokenFor`)
   instead of email. Real template send is P1 wk2 (alerting groundwork).
4. **HIBP → injectable checker** (`createHibpChecker` does real k-anonymity
   range fetch; tests use the stub fixture). Production wiring: ENV flag.
5. **Deploy pipeline**: `ci.yml` documents the real GitHub Actions path
   (typecheck → test → audit → build → GHCR → SSH staging); in-sandbox only
   the `ci.sh` equivalent runs. No GHCR/GH secrets exist here.
6. **Stripe/Google groundwork (P0 §2.6) — not started.** These need your
   accounts (products, webhook secret, OAuth client, brand-verification
   submission — the multi-week-latency risk [15] flags). Nothing in the
   codebase blocks on them yet.
7. **App shell ([06] §2) — deferred** to next session: the route-handler
   layer it mounts is built and green.

## Deviations from the letter of the prompt

- **iron-session → sealed-cookie session**: same `__Host-sqlts` contract
  (HttpOnly/Secure/Lax, 30d sliding / 90d absolute, rotation on login,
  server-side revocation) via HMAC-SHA256, without the dep. Swapping in
  iron-session's sealed format is a one-file change in P1 if seal
  encryption is wanted. Recorded in CHANGELOG.
- **Renovate config**: not written yet (needs the GitHub repo to exist).
  Noted for when this pushes to a real remote.
- **run_rollups_daily** ([09] §3.6): deliberately absent — it belongs to
  the P1 wk4 retention job; [09] says the table set above is v1.

## Definition of Done vs. prompt

| Prompt DoD | Verdict |
| --- | --- |
| CI green (typecheck+tests+audit) | ✅ locally; GitHub runner requires the real repo |
| Auth tests red-before-green | ✅ |
| Schema v1 + migration in repo | ✅ |
| Stripe prices in ENV | ❌ needs your Stripe account |
| Google OAuth client + brand submission | ❌ needs your Google account |
| Security gate 00 §9.9 | ✅ (see above) |
| CHANGELOG entry | ✅ `CHANGELOG.md` |
| Deploy to staging /healthz | ❌ no staging host in sandbox; path documented |

## What needs you (operator tasks, in latency order)

1. **Google OAuth client + brand verification** — longest lead time
   ([15] warns weeks of latency). Start now.
2. **Stripe**: create 4 tiers × monthly+annual prices; put price IDs in
   ENV as `STRIPE_PRICE_*`; webhook secret for staging.
3. **GitHub repo + secrets** (`GHCR_TOKEN`, `STAGING_SSH_KEY`,
   `STAGING_HOST`): lets `ci.yml` run the real pipeline.
4. **Supabase project** (free tier): `DATABASE_URL` for staging.

## First thing for week 2 (P0 close-out → P1)

App shell ([06] §2 design tokens + sidebar/topbar, a11y-clean empty
screens), the Next.js mounting of these route handlers, and the Envelope/
validation polish for `POST /sources` ([10] §5.1) — the first resource
route beyond auth, which P1 wk2 builds on.
