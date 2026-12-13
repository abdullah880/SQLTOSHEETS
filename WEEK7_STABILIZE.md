# P2 Week 7 — Stabilize Log

**Date:** 2026-12-11 · **Scope:** PT-7 chaos rehearsal, launch-feedback
triage (honest sandbox form), first weekly release (v1.0.1).

## 1. PT-7 chaos drills — 4/4 ended in alert + working runbook step

Evidence: `apps/web/test-results/pt7-drills.json` (written by the suite).

| Drill | What was done | Alert that fired | Runbook action verified |
| --- | --- | --- | --- |
| D1 kill Postgres mid-write | real local PG server stopped before the query stage; restarted | run lands terminal with class + failure-alert email captured by the sink | restart PG → healthz 200 → re-run green |
| D2 kill Redis mid-dispatch | `simulateRedisDown(true)` around a run-now | run-now 429 `RATE_LIMITED` + retry-after:60 (named, loud) | recovery: redis back → run-now 202 again (fresh account, quota clean) |
| D3 Google token expiry mid-run | `getAccessToken → null` | `GOOGLE_AUTH_EXPIRED` + reconnect email (FSD §6.6 one-email rule) | RB-3 re-auth path; next run succeeded |
| D4 disk-fill / log burst | write-phase throwing errors carrying fake secrets | scrubbed logs only (canary strings absent) | RB-10 retention script present; check-for-scrub-bug-first rule documented |

### Real defect found and fixed by the drill (the point of chaos days)

`POST /schedules/{id}/run-now` **silently allowed runs while Redis
(the token-bucket store) was unreachable** — exactly the silent
degradation [18] §6 RB-6 says must not happen ("run-now disabled
error"). Fixed fail-closed: quota service down → 429 `RATE_LIMITED`
with `retry-after: 60` and a message naming the quota service;
scheduled runs continue (they are DB-truth driven, bucket-gated at the
worker). Test asserts both the down and the recovery behavior.

## 2. Launch-feedback triage (this week's form)

No real users exist in this sandbox (W-3 standing waiver from the GA
report) — the honest "launch feedback" surface is the GA report's own
known-issues list + the PT-7 findings. Triage:

| Issue | Triage | Action |
| --- | --- | --- |
| KI-1 coverage gap (billing 66% branch) | this-week | +13 billing branch tests (week-6) already; the deeper OAuth/create paths scheduled for the week-10 role matrix work (tests come with it) |
| MySQL live tests need libaio1 (KI-2) | dev-env fix | documented in ci.sh header; GitHub CI containers run them spec-exact |
| Webhook tamper 403 vs 400 (KI-3) | intentional | kept: FORBIDDEN is the stricter correct status; doc note stands |
| **run-now silent allow on Redis down (PT-7 D2)** | **this-week FIXED** | fail-closed 429 + retry-after; D2 drill is the regression test |
| log-burst scrub | verified | canary strings never surface (D4) |

## 3. Weekly release v1.0.1 (first cadence release)

- CI gates: typecheck 0 errors; full suite green (shared 295+MySQL-waived, web 100+, workers 37+); `pnpm audit --prod` clean.
- CHANGELOG 1.0.1 entry below.
- Migration: this release adds no schema change (the redis gate is route-level); `generate-migration.sh` diff empty — recorded.
- Prod smoke: `apps/web/test/week6.server.smoke.test.ts` green (headers + plans + 404 + health cap).
