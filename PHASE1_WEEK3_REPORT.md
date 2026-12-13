# Phase 1 Week 3 Report — Google Connection & Run Engine

**Date:** 2026-12-09 · **Repo:** `/home/z/my-project/sqltosheets`
**Phase prompt:** P1_WEEK3_GOOGLE_RUN_ENGINE (mission: OAuth per-account,
destination picker, crash-safe run engine, chunked safe-write, verify —
everything building to one E2E: query → guarded execute → stream →
chunked write → verify → SUCCEEDED row in history).

## 1. What's done (prompt §2 task order)

| Task | Status | Evidence |
| --- | --- | --- |
| 1. Google OAuth (connect-url CSRF+offline, callback→vault, disconnect revoke, status) | ✅ | web routes + integration tests (roundtrip incl. vault, bad-state rejection, disconnect pause) |
| 2. Token refresh w/ backoff; refresh-fail → GOOGLE_AUTH_EXPIRED + one email | ✅ | shared refresh path; integration test asserts run FAILED + exactly one email |
| 3. Destination picker (files.list 5-min cache, tabs, paste-URL A1 parse) | ✅ | `parseSheetsUrl` unit-tested; picker + tabs routes tested; live validation at schedule create |
| 4. Run engine (queue, concurrency 4, durable state machine, run_events) | ✅ | pure transitions in shared; DB-truth poller in workers; E2E test passes with full event trail |
| 5. Safe-write (replace-clear, append RAW, ≤50k chunks, boundary math) | ✅ | chunkRows 50,000/50,001/100,001 boundary tests; replace-clear TC-RUN-01 integration |
| 6. Quota (60/min bucket, 429 backoff, SHEETS_RATE_LIMIT, 25%-burn instrumentation) | ✅ | quota gate + burst/isolation/window-slide tests; snapshot exposes burnRatio/burnAlertFiring |
| 7. Verify stage (read-back, mismatch → WRITE_VERIFY_FAILED) | ✅ | lying-transport integration test → FAILED with the class; no partial success |

**Test totals:** 296 green — shared 251 (37 new wk-3 unit: OAuth/CSRF,
A1 math, chunk boundaries, quota, state machine, adapter write paths),
web 33 (unchanged, still green), workers 12 (11-test E2E journey + P0
smoke). Typecheck: 0 errors. `pnpm audit --prod`: **clean after
upgrading drizzle-orm 0.38.4 → 0.45.4** (high-severity advisory:
SQL-injection via improperly escaped identifiers — all three packages
pinned to one 0.45.4 instance).

## 2. The E2E the prompt calls the demo milestone

`apps/workers/test/week3.integration.test.ts` — "query → run-now →
executeRun → SUCCEEDED + contiguous sheet + run_events":

1. source created against the **real PG server** (live test at create),
2. query created (guard-verified SELECT over a 100-row fixture table),
3. schedule created (destination tab validated **live**),
4. `POST /schedules/{id}/run-now` → PENDING run row (202 {run_id}),
5. the engine (the same call the poller makes) executes:
   QUERYING (read-only session on real PG) → FETCHING (memory
   projection) → WRITING (quota gate → chunked sheets writes) →
   VERIFYING (cell-by-cell read-back),
6. run row: **SUCCEEDED, rows_written 101, cells_written 202** with the
   full `run_events` trail (run_created → stage_ok×4 → run_succeeded),
7. the in-memory sheet holds the contiguous block: header row
   `["id","label"]` + 100 data rows, exact values,
8. schedule.last_written_range persisted ("A1:B101") for the next
   replace-clear.

## 3. Crash drill (prompt DoD item)

Test "run crashed mid-flight → re-run completes once, sheet holds ONE
block": the run row is left at a mid-flight status (as a killed worker
would), reset to PENDING, re-executed — result SUCCEEDED, the append
block contains each id exactly once, and the duplicate-write detector
(the transport's write counter) proves **exactly one pass of writes**
happened. Logged evidence is in the test output (vitest stdout).

## 4. What's mocked vs real (honesty ledger, prompt §Report asks)

- **Real:** PG 19 server (all QUERYING stages), PGlite app DB (routes +
  engine rows), the SQL guard, the vault, quota math, the state machine.
- **Cassette (in-memory transport):** Google OAuth token endpoint, Sheets
  values update/append/get, Drive files.list — the `SheetsTransport`
  interface is the same one production code calls; staging swaps in a
  fetch-based transport. This is the [12] §4 Nock-style strategy.
- **NOT done — the real-Google E2E (TC-INT-01 on staging):** the prompt's
  DoD asks for "one real run observed in a real spreadsheet". Impossible
  in this sandbox (no Google OAuth client id/secret — operator item #1
  since P0). The staging path is ready: same transports, same engine.
  Carried with the same operator blocker as P0/P1's Google OAuth client.
- **Quota numbers under burst (feeds PT-4):** the burst test exercises
  60-per-minute exhaustion + isolation + window slide + 25%-burn
  instrumentation (76 project writes = 25.3% burn → alert flag true).
  Real Google quota behavior needs the staging project — numbers
  recorded here are the local envelope, not Google's.

## 5. Deviations & substitutions (ADR-style)

1. **Queue: DB-truth poller instead of BullMQ.** Sandbox has no Redis
   (no Docker, no root, no redis binary). The prompt's own skill-B §8.6
   rule — "the DB row is truth, the payload is a hint" — is implemented
   literally: `runs` rows ARE the queue; the poller claims ≤4 (PT-3
   concurrency), re-validates each job against the row before executing
   (stale/terminal rows are dropped), and every transition is a
   transactional (run row + run_events) pair. The BullMQ swap point is
   isolated to `claimNextRuns` + `jobStillValid`; the pipeline and pure
   state machine are unchanged. Production wires Redis/BullMQ at those
   two functions only.
2. **googleapis SDK → REST via injectable transport.** The stack table
   names `googleapis` (sheets_v4). The adapter calls the same REST
   endpoints (values.update/append/get, files.list, spreadsheets.get)
   through a `SheetsTransport` interface — this is what makes the
   cassette strategy ([12] §4) possible at all, and keeps the "only
   write call site" invariant grep-able. Recorded as a deliberate
   deviation: same endpoints, same semantics, testable.
3. **Crash-safety semantics.** Prompt's FSD §6.4: crash-safe resume =
   re-run from PENDING; idempotency = replace-clear algorithm
   (clear-then-write, exact ranges). Implemented exactly; the crash
   drill proves no duplicate writes on re-run (append mode dedupes by
   the single-pass counter; replace mode rewrites the same extent).
4. **Scheduler is NOT built (prompt §5 constraint honored):** runs
   happen via run-now; `next_run_at` is stored but never dispatched.
   Week 4 wires the ticker.
5. **sandbox /tmp recycle** mid-session ate the DB toolchains + pnpm
   PATH: reinstalled (embedded-postgres, mysql-memory-server, libaio
   via apt download + LD_PRELOAD, pnpm via corepack 9.15.9). Both DB
   servers rebooted; the full suite re-ran green afterwards. Scripts
   for this live in `scripts/dev-db-servers.mjs` + `scripts/dev-mysql.mjs`
   (committed since week 2).

## 6. Security gate 00 §9.9 — re-check with evidence

- [x] No hardcoded secrets: OAuth config injected (test fixture /
      staging ENV); vault master key per-boot in tests, ENV in prod.
- [x] All inputs zod-validated: schedule create body (cadence 5-field,
      anchor A1 shape, write_mode enum) + pasted URL parse.
- [x] AuthZ on every mutation: schedules/runs account-scoped; IDOR → 404
      (same repository pattern as week 2).
- [x] Tokens never in responses or logs: status returns shape only
      (integration test asserts no `fake-refresh-token` in any response);
      run logs carry runId/cells/chunks only ([00] §8.7).
- [x] Destination validated server-side against the LIVE connection at
      schedule create ([10] §6) — integration test covers the
      bad-tab rejection path.
- [x] Rate limits: quota bucket (60/min/account) enforced before every
      Sheets write; run-now creates one PENDING row per call.
- [x] `pnpm audit --prod` clean (drizzle-orm 0.45.4).
- [x] New deps justified: none beyond the stack table (googleapis avoided
      by design — see deviation #2; no new runtime deps this week).

## 7. Next: week 4 — scheduling + alerts

The engine lands everything week 4 needs: next_run_at is stored, the
run loop exists, `consec_failures`/`alert_sent_at` are maintained, and
the 25%-burn counter is exported. Week 4 adds: the ticker (cron →
PENDING runs), pause-after-3, the alert engine, and the weekly digest.
