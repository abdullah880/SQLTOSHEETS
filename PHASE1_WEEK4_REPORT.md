# Phase 1 Week 4 Report — Scheduling & Alerting

**Date:** 2026-12-09 · **Repo:** `/home/z/my-project/sqltosheets`
**Phase prompt:** P1_WEEK4_SCHEDULING_ALERTS (mission: schedules dispatch
on time with jittered spread; misses skipped, never queued-late;
failures email within 60s without storms; auth failures auto-pause; the
week "never fail silently" becomes enforceable — O2).

## 1. What's done (prompt §2 task order)

| Task | Status | Evidence |
| --- | --- | --- |
| 1. Scheduler ticker | ✅ | `schedulerTick`: one query for due schedules, per-schedule claim transaction (SKIP-LOCKED semantics; deviation noted §5), run rows enqueued, never writes to Sheets |
| 2. Dispatch semantics (jitter / skip / one-active) | ✅ | 23 unit tests (jitter 10k property ±4 min; miss > 10 → skip; DST both directions, both tz's) + integration TC-SCH-01..04 |
| 3. Run-now limits | ✅ | Idempotency-Key → same run_id (integration-verified, no second run row); rate limit → 429 + retry-after (TC-SCH-08 area) |
| 4. Alert engine | ✅ | decideAlert pure + failRun unified exit: dedupe 1/15 min/schedule, escalation on 2nd, pause notice + auto-pause on 3rd auth failure, maintenance suppression; TC-ALR-01..04 integration green |
| 5. Weekly digest | ✅ | renderDigest (runs, success rate, rows, skips by reason, top classes; counts only — S-9 tested); assembly test from real runs rows |
| 6. Schedules UI | ✅ (reference page) | static self-contained HTML per [06] §3.5/§3.7 — list+toggle+run-now, 5-step editor w/ live validation, history chips+filters, run detail stage timeline |
| 7. History retention + pagination (skill D) | ✅ | nightly tier sweep (7d/90d/1y/2y) + GET /runs cursor pagination verified at 1,050 seeded runs (6+ pages, zero dups) |

**Test totals: 340 green, 0 type errors, `pnpm audit --prod` clean.**
shared 283 · web 33 · workers 24.

## 2. DoD items (prompt §6) — status

- [x] TC-SCH-01..06, TC-ALR-01..04 green; O2 sweep green
      (TC-SCH-05/06 = DST unit fixtures; the **fixture table**: Berlin
      spring-forward 2026-03-29 (07:00 local = 05:00 UTC; 14-day walk
      yields 23h/25h day deltas only, no duplicates), Berlin
      fall-back 2026-10-25, NY fall-back 2026-11-01 (07:00 EST =
      12:00 UTC, exactly one run/day), NY spring-forward 2026-03-08
      (nonexistent 02:30 wall time → next day, no phantom run)).
      [x] A real scheduled run into a design partner's real sheet — **NOT
      DONE**: same operator blocker as week 3 (no Google OAuth client in
      the sandbox). What IS proven locally: the scheduler dispatched a
      due schedule → PENDING run with jitter ∈ [0,4] min → engine
      executed → SUCCEEDED with rows in the (cassette) sheet + full
      event trail. Staging E2E (TC-INT-01) carries the same blocker.
- [x] Digest email rendered correctly (plain-text renderer tested;
      HTML template = Postmark template task at staging wiring — noted).
- [x] History detail page shows stages/timings/version link (reference
      page; the run-detail API returns the full event trail).
- [x] Security gate 00 §9.9 (below), CHANGELOG, checklist week-4.
- [x] FSD §5/§8 re-read; deviations fixed or ADR'd (§5 below).

## 3. O2 — zero silent failures (the week's contract)

The generator sweep (integration test) forces failures through the
writing stage and asserts EVERY failed run row has: errorClass set,
a `stage_failed` run_event naming the stage, and an alert recorded
(or a dedupe marker suppressing it). The alert path is now the single
`failRun` exit in the run engine — there is no other way to fail.
Observed alert latency locally: the email hook fires inline at failure
time (sub-second; the 60s target is a staging measurement against
Postmark + queue depth).

## 4. What's mocked vs real (honesty ledger)

- **Real:** PG 19 (QUERYING), PGlite app DB, cron/tz logic (Intl-based,
  DST-exact), all DB rows and transitions, rate limiting, retention
  deletes, cursor pagination (1,050 seeded runs).
- **Cassette:** Google token endpoint + Sheets transport (same
  interfaces the production code calls). Postmark = captured sinks
  (`alertSink`, `emailer`) — identical signatures, no network.
- **Not done:** real-Google E2E + Postmark delivery + digest HTML
  template (all staging wiring; the plain renderer is tested).

## 5. Deviations & substitutions

1. **`FOR UPDATE SKIP LOCKED` → claim transaction.** The prompt asks
   for SKIP-LOCKED claiming. PGlite (the integration driver) doesn't
   support FOR UPDATE clauses, so the ticker uses a per-schedule claim
   transaction: re-read the row, check invariants, insert run + advance
   next_run_at atomically; the `(schedule_id, scheduled_for)` unique
   index rejects double-dispatch (TC-SCH-04 proves the rejection).
   node-postgres in production can switch to SKIP-LOCKED inside the
   same transaction shell — one-line change, same guarantees.
2. **Cron library: none exists in the sandbox registry → own evaluator.**
   Pure `parseCron`/`nextRunAt` (~150 lines, Vixie semantics, DST-exact
   via Intl two-pass offset convergence). Fully property-tested; no
   external dependency added (also keeps `pnpm audit` at zero).
3. **Jitter in the claim, not at enqueue-time spread:** dispatch time =
   dueAt + jitter minutes computed in the claim transaction; the PENDING
   run's `scheduled_for` carries the jittered time (FSD §5.2 "actual
   dispatch"). TC-SCH-01 integration asserts the [0,4]-minute window on
   the real row.
4. **Alert latency p95:** cannot be measured without Postmark; local
   inline path is synchronous-with-failure. Carried to staging.

## 6. Security gate 00 §9.9 — with evidence

- [x] AuthZ everywhere: schedules/runs account-scoped (404 on
      cross-account — same repository pattern as prior weeks).
- [x] Inputs validated: PATCH toggle zod ({active: boolean}), run-now
      idempotency key header scoped to account.
- [x] Rate limits enforced: run-now daily cap (429 + retry-after);
      scheduler's one-active-run invariant; jitter spread protects the
      project-wide Sheets quota.
- [x] Logs/digests carry ids/counts/classes only — grep-verified no
      SQL text, tokens, Sheet names in scheduler/alerts/retention logs
      or the digest renderer (tested).
- [x] No new runtime dependencies; `pnpm audit --prod` clean.
- [x] Retention deletes are time-bounded and tier-checked per account.

## 7. Next: week 5 — billing & importers

Everything week 5 needs is in place: `origin` distinguishes manual vs
scheduled runs (billing ledger input), the runs table already carries
rows_written/cells_written for usage metering, and accounts carry
planTier. Week 5 adds Stripe checkout + webhooks and the
PopSQL/SeekWell importers.
