# Changelog

All notable changes to SQLtoSheets is documented here ([19] format).

## 1.2.0 — 2026-12-11 (P3 cycle 1: dedupe-key append)

P3 has no fixed list — items are chosen by the [15] §P3 decision
procedure. This cycle: `scripts/p3-decision.ts` ranked the backlog
(substituted inputs logged in test-results/p3-decision.json — no live
ticket data exists; the FSD §6.3 "(P2)" promise was the dominant
signal). Winner: dedupe-key append, the standing FSD promise.

### Added
- **Dedupe-key append (FSD §6.3)**: schedules gain
  `dedupe_key_column` (append mode only); the run engine reads the
  target sheet before writing, skips rows whose key+date-hash is
  already present, and appends only genuinely-new rows (a CHANGED row
  under the same key is new — the full row participates in the hash).
  Pure functions `dedupeHash`/`filterNewRows` with property tests
  (10/10) + run-engine e2e (4/4): skip-existing, within-batch
  collapse, empty-key rows never silently dropped, legacy append
  untouched when no key column is set.
- Migration 0002 (schedules.dedupe_key_column); harness helper for
  future run-engine e2e suites.

### Fixed
- Memory sheet fixture: open-ended ranges (`A1:ZZ`) and column-only
  end anchors now read the sheet's real extent and full width (the
  old parse silently returned one column); append `updatedRange`
  reflects the written width so multi-column verifies pass.

## 1.1.0 — 2026-12-11 (P2: weeks 7–12)

Post-GA widening — see P2_EXIT_REPORT.md for the honest four-number exit.

### Added
- **Redshift connector (w8):** pg-wire adapter (prefer-SSL fallback),
  port 5439, PG-family guard rules, error-mapping matrix; /compare page.
- **BigQuery connector (w9):** SA-JSON service-account auth (validated
  pre-store, vaulted, never echoed), transport-injected adapter, BQ
  guard dialect (EXCEPT/REPLACE/UNNEST/arrays/structs allowances with a
  DML keyword floor — fail-closed on unknown syntax).
- **Team features (w10, FSD §10.5):** memberships invite→accept→remove
  lifecycle, seat caps incl. owner (5/15), admin/editor/viewer roles
  enforced server-side on every mutation, shared library tags,
  audit_log trail + filterable UI route.
- **S-tier alerts (w11, TC-ALR-05/06):** HMAC-signed webhook
  destinations with backoff delivery; weekly digest (runs/skips/
  streaks/quota — counts+classes only); bulk schedule enable/disable.
- **Public API v1 (w12, [10] §8):** scoped Bearer tokens (runs:read,
  schedules:trigger), sha256-hashed at rest, 60/min/token rate limit,
  cursor pagination, idempotent trigger, /api-docs with examples.
- **PT-7 chaos rehearsal (w7):** 4/4 drills — kill PG mid-write, kill
  Redis, token expiry, log-burst; each ends in alert + runbook action.

### Fixed
- **run-now silent allow while Redis down** (found by PT-7 D2): now
  fails closed — 429 RATE_LIMITED + retry-after:60; scheduled runs
  continue (DB-truth).
- Redshift prefer-SSL fallback mapped auth errors as UNKNOWN (re-wrap
  lost the driver code) — raw plain retry keeps code 28P01 mapping.
- BigQuery connect-probe mislabeled every failure AUTH_FAILED —
  mapped errors now re-throw with their own class.
- Team seat cap now counts the owner (5 seats = owner + 4 invites).
- Malformed webhook bodies (billing) answered unhandled throws —
  INTERNAL envelope.
- `failureOf(undefined)` crash guard + `SELECT ... EXCEPT` BQ
  allowances in the guard dialect.

## 1.0.0 — 2026-12-11 (GA)

The GA gate ([12] §7) walked end-to-end; see GA_REPORT.md for the gate
table, waivers W-1..W-4 and known issues KI-1..3.

### Added
- **S-6 security headers everywhere** (router wrapper): HSTS, CSP with
  no unsafe-inline/wildcards, XCTO, Referrer-Policy, Permissions-Policy,
  X-Frame-Options — on every response incl. 404s and health probes;
  TC-SEC-10 tests + prod-server smoke assert them.
- **Prod API entry** (`apps/web/src/server.ts`): the deployable
  composition (health, billing, import, trust pages) behind the header
  wrapper; health probes carry a 2s answer cap (hung probes are worse
  than red probes).
- **Trust pages**: /security (store/never-store, egress IPs, retention
  table, contact), /wind-down (O5: 90-day export, prorated refunds,
  escrow), /status (components + incident SLA), /pricing — pricing
  renders from tiers.ts so the [03] §2.1 table cannot drift (tested).
- **Security sweep gate**: S-1..S-10 ledger test + live S-10 SSRF
  fixtures (all denylist classes, incl. the loopback-flag posture).
- **Coverage instrumentation** (v8) in all three packages + 21 targeted
  tests: run-engine failure-class matrix, guard/vault edge branches,
  billing side-branches (portal, sub.updated, invoice.paid recovery,
  unknown events, malformed bodies).
- **PT campaigns harness** (PT-1..6, [14]): response budgets steady+
  spike, scheduler throughput w/ duplicate check, adversarial quota
  burst, chunk-boundary verify, compressed soak with steady-state RSS
  drift measurement. ALL CAMPAIGNS PASS (test-results/pt-campaigns.json).
- **E2E journeys** (TC-INT-01/02/03 sandbox equivalents): money path,
  importer→activation→sheet write, failure-recovery.
- **Funnel reader** (FSD §12.3): event-order + north-star aggregation,
  counts/classes only; wizard progress view.
- **Runbook dry-run**: all 10 [18] §6 incident scenarios executed with
  timings (test-results/dryrun.json).
- **Launch kit** (LAUNCH_KIT.md): Show HN / r/SQL / r/googlesheets /
  PH drafts, waitlist + partner-status honesty notes.

### Fixed
- **S-level guard bypass**: `WITH t AS (INSERT …) SELECT …` slipped
  past the read-only guard — the CTE-body check referenced a field that
  never exists on the parsed node (dead code). Rewritten against the
  real AST shape; corpus + property suites green (87 tests).
- `failureOf(undefined)` crash path guarded.
- Health probe hang: 2s race cap, 503-degraded envelope.
- Workers vitest env: loopback flag for the real PG/MySQL fixtures
  (matches web's config; production posture unaffected — S-10 tests
  assert the default deny).

## Unreleased — P1 Week 5: Billing, Limits & Importers

### Added
- **Tiers single source of truth** (`packages/shared/tiers.ts` — the
  [03] §2.1 launch table as a typed record): schedules/sources/dest/
  min-interval/row-cap/retention per tier; `limitState` (ok / warning
  at 80% / blocked), `usageBar`, `cadenceAllowedForTier`. The legacy
  constants.ts TIERS was removed (one source, no drift). 7 unit tests
  incl. monotonicity + boundary matrix.
- **Tier enforcement at all four FSD §10.4 counter points**:
  schedule create (count + min-interval gate from the cron), source
  connect, run dispatch (scheduler pauses over-quota schedules with
  class TIER_LIMIT + paused_reason='tier_limit' — runs never
  surprise-execute; TC-BIL-06/downgrade semantics tested), importer
  activation. 402 TIER_LIMIT with which-limit detail + upgrade target.
- **Stripe billing** (`billing-routes.ts`): checkout (Idempotency-Key
  honored — same key → same session URL, TC-BIL-05), portal, webhooks
  with REAL signature verification (HMAC-SHA256 constant-time; tamper →
  rejected, no state change) and event_id dedupe via the
  webhook_events unique index (Stripe retries are no-ops — TC-BIL-02);
  handlers for checkout.session.completed (upgrade + funnel event),
  customer.subscription.updated/deleted (tier moves), invoice.
  payment_failed (past_due + email) / invoice.paid (recovery).
  Stripe REST behind an injected transport (production fetch / test
  fixture — no network in tests, no keys in code).
- **Usage surface** (`GET /account/usage`): used/limit/state bars per
  [06] §3.9 (ok/warning≥80%/blocked + upgrade CTA data) + public
  `GET /billing/plans` mirroring [03] §2.1 from tiers.ts.
- **Importers** (PopSQL JSON/CSV + SeekWell CSV): upload (≤5MB,
  type+size+extension whitelist — skill C §9.3) → parse → preview
  (batch_id + found[] with has_schedule_info/suggested_cadence) →
  bind (source ownership validated per binding; row-level errors —
  200-with-detail, never a 500; TC-IMP-03/04) → activate (separate
  module `import-activate.ts`: the ONLY import step that can lead to
  sheet writes — the architectural no-writes-before-activate rule is
  enforced by module separation; activation goes through the same tier
  gates). TC-IMP-01/02: 20-query export → 20 drafts (12 flagged),
  zero Sheets write calls until activate (instrumented counter).
- **Account lifecycle**: `POST /account/export` → 202 + email with
  HMAC-signed URL; bundle = queries+versions, schedules,
  sources-without-secrets (TC-ACC-03 verified by opening it), run
  history. `DELETE /account` {confirm:"DELETE"} → soft delete +
  30-day grace + hard cascade wiping all account rows (TC-SEC-14)
  with Google revocation best-effort.
- **Trial flow** (FSD §10.3): 14-day trial on signup (trial→solo
  mapping), nightly expiry sweep — expired trials drop to Free,
  schedules PAUSE (kept, resumable; paused_reason='trial_expired'),
  one notice email; idempotent. 3 tests incl. the exact 14d boundary.
- **Funnel events** (FSD §12.3): upgraded/downgraded/cancelled/
  exported_data/import_*_started/completed recorded on the real
  transitions; payload privacy asserted (counts/classes only).
- Schema: `webhook_events` (dedupe unique index); `queries.source_id`
  and `schedules.destination_google_connection_id` nullable (importer
  drafts); runs.origin from week 4.
- Sandbox recovery this session: /tmp corepack + embedded-postgres
  were wiped by a sandbox recycle — re-provisioned (pnpm 9.15.9,
  PG 17 embedded on :5432 with the original postgres/password creds).

### Fixed
- Tier gates run BEFORE the live destination validation (cheap checks
  first — skill B) and before the Google-connection check.
- Importer drafts carry null source/connection (was: fake UUIDs that
  violated FKs); activation links the real ones.

## Unreleased — P1 Week 4: Scheduling & Alerting

### Added
- **Scheduling time logic** (FSD §5.2, pure functions — skill A): own
  5-field cron evaluator (`parseCron` — ranges/steps/lists, Vixie
  dom/dow semantics), `nextRunAt(cron, tz, after)` with IANA-tz
  evaluation via `Intl` (UTC-only storage; tz exists only at the
  cron-evaluation boundary), `shouldDispatch` (dispatch vs
  SKIPPED_MISSED_WINDOW vs SKIPPED_PREVIOUS_RUNNING) and uniform
  0–4-min jitter (`JITTER_MAX_MIN=4`, `MISS_WINDOW_MIN=10`,
  `DEDUPE_WINDOW_MIN=15`, `AUTH_PAUSE_THRESHOLD=3` as named
  constants). DST is a first-class test set: spring-forward +
  fall-back in Europe/Berlin AND America/New_York, 14-day daily walk
  across the DST boundary, nonexistent-wall-time case.
- **Scheduler ticker** (`apps/workers/scheduler.ts`): every-minute tick,
  one query for due schedules (no per-schedule N+1), per-schedule claim
  transaction (re-reads the row, checks the one-active-run invariant,
  advances next_run_at atomically — `FOR UPDATE SKIP LOCKED` semantics
  via the claim transaction, portable across node-postgres/PGlite),
  double-dispatch rejected by the `(schedule_id, scheduled_for)`
  unique index (TC-SCH-04). Deliberate no-catch-up: misses > 10 min →
  `runs` row of status `skipped` with class SKIPPED_MISSED_WINDOW;
  previous-active → SKIPPED_PREVIOUS_RUNNING. The ticker never writes
  to Sheets — it only enqueues PENDING run rows (prompt §5 constraint).
- **Alert engine** (FSD §8): `decideAlert` pure decision (failure email
  deduped ≤ 1 per 15 min/schedule; escalation copy on 2nd consecutive;
  pause notice on 3rd consecutive GOOGLE_AUTH_EXPIRED; maintenance
  window suppresses non-auth alerts) wired into the run engine's
  unified `failRun` exit: every failure lands class + stage event +
  alert (or dedupe marker) — the O2 sweep proves zero silent failures.
  3 consecutive auth failures auto-pause the schedule
  (`paused_reason='google_auth'`); PATCH resume (reconnect) clears
  streaks and recomputes next_run_at (auto-resume contract).
- **Run-now hardening** (FSD §5.4 / TC-SCH-08): `Idempotency-Key`
  header → repeated call returns the SAME run_id without a second run;
  manual-run rate limit max(1, tier active schedules/day ÷ 4) → 429
  RATE_LIMITED with `retry-after`; manual runs carry `origin='manual'`
  and never count against the scheduled ledger.
- **Weekly digest** (FSD §7.3): `renderDigest` — runs, success rate,
  rows synced, skips by reason (SKIPPED_MISSED_WINDOW counts kept per
  the §5.2 promise), top error classes. Counts + classes only: no SQL
  text, Sheet names, or credentials (tested).
- **History + retention**: `GET /runs` account-wide cursor pagination
  on `scheduled_for DESC` (1k+ rows test: 6+ pages, zero duplicates);
  nightly retention sweep per tier (free 7d / solo 90d / team 1y /
  business 2y, [03]) via time-bounded deletes on `started_at`,
  pure `retentionCutoff` + wired into the worker with a 24h interval.
- **Worker entrypoint** (`main.ts`): real boot — DB pool, scheduler
  loop + run-engine poller + nightly retention, crash-recovery
  re-queue of runs stuck mid-flight at boot (FSD §6.4), `--smoke`
  mode preserving the P0 boot contract.
- Schema: `runs.origin`, `schedules.consec_auth_failures`,
  `schedules.last_failure_email_at` (migration SQL regenerated).
- Schedules UI reference page (static, self-contained HTML in
  `download/`): list with next-run/last-run/active toggle + run-now,
  5-step schedule editor with live-validation checklist, history with
  status chips + filters, run detail with the stage timeline per
  [06] §3.5/§3.7.
- Tests: 340 total — shared 283 (+23 schedule-time incl. DST both
  directions + 10k-jitter property; +9 alert logic incl. dedupe/
  escalation/pause/maintenance/digest), web 33, workers 24 (+10
  week-4 integration: ticker dispatch/jitter bounds, missed-window,
  previous-running, unique double-dispatch, idempotency + 429,
  alert dedupe + escalation + streaks, auth auto-pause + resume,
  O2 sweep, digest assembly, 1k-run pagination; +2 retention;
  smoke). `pnpm audit --prod` clean.

### Fixed
- Workers test fixture transport: column-index math for
  valuesUpdate/valuesGet ranges (bug surfaced by the week-4 dispatch
  E2E as WRITE_VERIFY_FAILED).
- `week3` integration suite advances the fake clock past the §5.4
  daily window between manual runs (the new rate limit would
  otherwise trip the shared-account tests).
- Alert emails for GOOGLE_AUTH_EXPIRED no longer double-send (the
  re-connect deep-link email IS the failure email for that class —
  FSD §6.6 + §8 unified).

## Unreleased — P1 Week 3: Google Connection & Run Engine

### Added
- **Google OAuth** ([10] §4.4 / FSD §6.2): connect-url with CSRF `state`
  (HMAC-bound to the account, 10-min TTL) + `offline` access + consent;
  callback exchange → tokens into the vault (AAD = connection row id,
  same envelope as source credentials); `google_connections` row;
  status endpoint (`connected`, `google_user_email`, `scopes`,
  `expires_hint`); disconnect revokes at Google then deletes tokens and
  pauses schedules (`paused_reason='google_auth'`).
- **Token refresh with backoff**: one shared refresh path (web picker +
  run engine), 55-min access-token cache horizon, retry via
  `fetchWithRetry` (skill B §8.5; 1s/2s/4s/8s, max 4). Refresh failure →
  run FAILED `GOOGLE_AUTH_EXPIRED` + exactly ONE re-connect email with a
  deep link (FSD §6.6; `alert_sent_at` prevents repeats).
- **Destination picker**: `GET /google/spreadsheets` (Drive
  `files.list`, mimeType spreadsheet, 5-min per-account cache), sheet-tab
  list per spreadsheet, paste-URL fallback (`parseSheetsUrl` extracts
  spreadsheet id + gid; A1 anchor + title re-validated server-side
  against the LIVE connection at schedule create — never trusted from
  the client, [10] §6).
- **Run engine** (FSD §6.1, the heart): durable state machine
  `PENDING → QUERYING → FETCHING → WRITING → VERIFYING → SUCCEEDED|FAILED`
  as PURE transition functions in `packages/shared` (input row+result →
  next status + events; TC-RUN-05 unit-cheap); every transition lands in
  `run_events` + the `runs` row in ONE transaction. Queue = DB-truth
  poller (`runs` rows ARE the queue, claimed ≤4 concurrent, [14] PT-3),
  jobs re-validated against the row before execution ([00] §8.6) —
  BullMQ swap point is isolated in claimNextRuns/jobStillValid (sandbox
  has no Redis/Docker; production wiring documented in the report).
- **Safe-write algorithm** (FSD §6.4 verbatim): replace mode clears the
  previous `last_written_range` extent ONLY (never the whole sheet) then
  chunked `values.update` at exact A1 ranges (never shifts rows); append
  mode `values.append` + `INSERT_ROWS` with RAW input; chunks ≤50k cells
  with exact boundary math (50,000/50,001/100,001-cell cases tested);
  sheets-adapter is the ONLY Google-write call site (grep-able
  invariant). VERIFY stage reads back the written extent cell-by-cell;
  mismatch → `WRITE_VERIFY_FAILED`, run FAILED, no partial success.
- **Quota engineering** ([14] PT-4): per-account 60 write-req/min token
  bucket (storage-injectable; Redis in production, in-process for
  sandbox/CI) — exhausted → `SHEETS_RATE_LIMIT`; project-wide
  write-budget counter with the 25%-burn snapshot instrumentation
  (`burnRatio`, `burnAlertFiring`) exported for the week-4 alert.
- **Row/cell caps** (FSD §6.1/6.5): projected cells vs the 10M-cell
  Sheets cap → `ROW_LIMIT` BEFORE any write; 512-MB/run memory
  projection → `ROW_LIMIT`.
- **Schedules + run-now** ([10] §4.5 slice): create (destination
  validated live), list (with `last_written_range`), run-now → PENDING
  run row (202 `{run_id}`), `GET /runs/{id}` with the full event trail.
- `GOOGLE_AUTH_EXPIRED`, `WRITE_VERIFY_FAILED` already in taxonomy;
  `SHEETS_RATE_LIMIT` paths exercised end-to-end.
- Tests: 296 total (shared 251 — incl. 37 new week-3 unit; web 33;
  workers 12 — incl. the 11-test E2E journey: OAuth roundtrip, picker,
  real-PG query → chunked write → verify → SUCCEEDED, replace-clear
  TC-RUN-01, verify-fail TC-RUN-05/07, auth-fail email, crash drill
  resume, disconnect pause). `pnpm audit --prod` clean.

### Fixed
- **Append-mode range double-prefix bug (found by the crash drill)**:
  Google's `values.append` returns `updatedRange` already
  sheet-qualified (`Archive!A1:C10`), so verify/clear calls that
  blindly re-qualified produced `'Archive'!Archive!A1` — read-back saw
  0 rows → spurious WRITE_VERIFY_FAILED. Qualification now applied
  only when the range is bare A1 notation.
- pnpm lost from PATH mid-session (sandbox shell reset) — restored via
  corepack (`packageManager: pnpm@9.15.9`); /tmp toolchains (embedded
  postgres + mysql-memory-server + libaio) reinstalled after a recycle.
- drizzle-orm 0.38.4 → 0.45.4 across ALL packages (high-severity audit
  finding: SQL injection via improperly escaped identifiers; single
  instance pinned so web/shared/workers share one drizzle).

## Unreleased — P1 Week 2: Sources & Queries

### Added
- **SQL guard** (FSD §4.4 / ADR-007): `guardSql()` in `packages/shared` —
  dialect AST parse via `pgsql-ast-parser` (PG) / `node-sql-parser`
  (MySQL); accepts only single SELECT / WITH…SELECT; rejects all write/DDL
  statements with class `SQL_GUARD` naming the statement type; rejects
  multi-statements, homoglyph semicolons (TC-SQL-03), `FOR UPDATE`/`FOR
  SHARE` locking reads (recursively through UNION operands and CTE bodies);
  enforces `MAX_SQL_BYTES` = 100 KB (TC-SQL-10: 100,000 passes, 100,001
  rejected as VALIDATION_ERROR); `hashQueryText()` for abuse monitoring
  without persisting SQL. Property suite with fast-check (seed logged) +
  corpus tests, both dialects (75 tests).
- **Read-only session layer** (FSD §3.5 / TC-SQL-05): both adapters set
  `SET default_transaction_read_only = on` (PG) / `SET SESSION
  TRANSACTION READ ONLY` (MySQL) BEFORE any user SQL; adapters reject
  UPDATE even with superuser credentials (proved live in 25006/1290
  mapping tests).
- **PG + MySQL adapters** (FSD §3.1–3.4): connect with SSL
  prefer/require/verify-full ('prefer' emulated as try-SSL-then-plain),
  statement timeout by caller, connect timeout 10s, readonly probe
  (temp-table attempt + session-flag verification), schema bootstrap (top
  200 tables + columns), row cap fetch (maxRows+1 sentinel), driver error
  mapping to SOURCE_UNREACHABLE | AUTH_FAILED | CONFIG_ERROR | NOT_READONLY
  (+ QUERY_TIMEOUT) with the exact FSD §3.4 user messages.
  Integration-tested against REAL servers: PG 19 + MySQL 9.7 as local
  processes (sandbox has no Docker/PG15/MySQL8 packages — version
  substitution documented in the week-2 report); GitHub CI uses spec-exact
  postgres:15 + mysql:8 service containers.
- **Envelope encryption vault** ([11] §4.1 / ADR-005): AES-256-GCM with
  per-record random 32B DEK, DEK wrapped by the master key, AAD bound to
  the record id (ciphertext swap between rows fails closed); binary
  envelope (magic + version + nonces + wrapped DEK + ciphertext+tag);
  `rotateMasterKey()` rewrap for the rotation runbook. 20 tests incl.
  wrong-key / tamper-any-byte / AAD-swap / record-swap (TC-SEC-08).
- **SSRF egress denylist** (S-10 / TC-SEC-07): `assertEgressAllowed()` —
  RFC1918, 169.254/16 (metadata), 127/8, 0.0.0.0, ::1, fc00::/7, fe80::/10,
  IPv4-mapped IPv6, bracketed literals, localhost/*.localhost/
  metadata.google.internal — applied pre-dial on every connection (create,
  test, preview). 27 tests. TEST-ONLY env `SQLTS_EGRESS_ALLOW_LOOPBACK`
  for local dev/CI servers (production never sets it).
- **Source CRUD routes** ([10] §4.2): list (secrets redacted —
  `has_password: true` max), create (live test before persist; password
  vaulted with AAD = row id), test (readonly probe + schema bootstrap),
  PATCH (`"***"` literal keeps existing password — verified end-to-end),
  DELETE (CONFLICT + referencing-query list, transaction-safe), audit_log
  entries, account-scoped everywhere (IDOR → 404, TC-SEC-03).
- **Query CRUD + immutable versioning** ([10] §4.3 / FSD §4.5): create
  (guard before persistence — query_versions only ever hold verified
  SELECT/WITH), list with joined source summary (single query + Map — no
  N+1), PATCH appends v(n+1) in one transaction (v1 intact and
  fetchable), restore creates a NEW version carrying the old SQL
  (history append-only), versions list + exact-version GET, rolling
  cap 20/query.
- **Preview endpoint** ([10] §4.3 / FSD §4.6): 10s timeout (server-side
  statement caps), ≤200 rows + `row_count_is_at_least` flag, guard
  re-check at the execution boundary, 6/min/account rate limit (429 +
  Retry-After), error classes surfaced with mapped messages. Runs the
  exact current version's immutable SQL on a read-only session.
- zod boundary schemas for all of the above ([10] §6 verbatim rules:
  name 1–120 trimmed, engine-aware default port, UUIDv4 pinned, sql_text
  ≤100 KB by bytes, params_spec types date/text/number with type-matched
  defaults, preview params record) — 46 tests.
- CI: `ci.yml` now runs the adapter/route suites against postgres:15 +
  mysql:8 GitHub service containers (health-checked, env-wired);
  `scripts/ci.sh` boots the same servers as local user processes so the
  sandbox path and the GitHub path run the identical suites.
- `SSRF_BLOCKED` added to the canonical error classes (HTTP 400).
- `docs/ui-week2-reference.md`: spec-faithful design reference for the
  sources screen + query editor (interaction states per [06] §3.6, test
  result states per FSD §3.4) — the contract for the Monaco/app-shell UI
  session.

### Fixed
- Guard bypasses found while breaking our own work (the deliverable the
  week-2 prompt asks for): (1) `SELECT … UNION SELECT … FOR UPDATE` — the
  locking clause lived on the union operand, not the top node; (2)
  `WITH … SELECT … FOR UPDATE` — same, inside the CTE body; both now
  rejected via a recursive locking-clause scan. Both were exposed by
  fixing a `test.for` case-shape bug that had silently been testing only
  the postgres dialect.
- `node-sql-parser` ESM interop: named `Parser` import is not surfaced
  through Node's ESM wrapper (module keys are only
  `default`,`module.exports`) — import the default and destructure; also
  the dialect option is `database: "mysql"`, not `databaseVersion`.
- pnpm peer-combination split had mounted two separate drizzle-orm
  instances (web vs shared) making table types incompatible — pinned
  mysql2 to the same version so both resolve to one instance.
- Two pglite-database typing regressions in P0 files surfaced once the
  `pg` package actually installed: `NodePgDatabase<Record<string, never>>`
  widened to `<Record<string, unknown>>`; web's `pg` + `@types/pg` added.

## Unreleased — P0 (Week 1: Skeleton & Rails)

### Added
- Monorepo scaffold: pnpm workspaces — `apps/web` (route handlers), `apps/workers`
  (bootable entrypoint), `packages/shared` (zod schemas, constants, Drizzle
  schema v1, migration SQL). One `pnpm-lock.yaml`.
- Drizzle schema v1: all 13 tables from [09] §3 verbatim (accounts,
  memberships, data_sources, google_connections, queries, query_versions,
  schedules, runs, run_events, import_batches, subscriptions, audit_log,
  events) + generated migration `0000_schema-v1.sql` with unique constraints
  (runs idempotency backstop — ADR-008) and check constraints.
- Auth per [10] §4.1: signup / login / logout / reset-request /
  reset-confirm. Argon2id (m=64MB, t=3, p=1 — [11] §3.1), `__Host-sqlts`
  sealed-cookie session (HttpOnly, Secure, SameSite=Lax, 30d sliding / 90d
  absolute), server-side session registry (logout & reset kill sessions),
  HIBP k-anonymity check at signup, login rate limit 5/min/IP (429 +
  retry-after), reset-request always 202 (no enumeration), reset tokens
  single-use / 60-min expiry.
- Error envelope + class taxonomy from [10] §2–3 (`{class, message, detail,
  request_id}`); tier limits from [03] §2.1 in `packages/shared`.
- `/healthz` deploy gate: 200 ok / 503 unavailable with DB + Redis checks.
- Structured JSON-lines logging with scrub middleware ([11] §6.2): password/
  token/secret/authorization/refresh/credential keys redacted before emit.
- CI: `scripts/ci.sh` (typecheck → vitest → pnpm audit) mirroring
  `.github/workflows/ci.yml` ([18] §3) incl. main-merge deploy job shape.
- Seed script `pnpm seed:local` — fixture account + audit row.
- Test suite (test-first): 22 tests — auth journey incl. TC-SEC-01/02/05,
  TC-ACC-04, no-enumeration, health gate, envelope contract, schema parity,
  worker smoke. All green in CI.

### Notes
- Sandbox mapping: PostgreSQL runs as PGlite (embedded WASM Postgres — same
  dialect, same SQL migration file); rate limiter in-memory (Redis token
  bucket lands with BullMQ in P1 wk3); GHCR/SSH deploy documented in
  ci.yml but not runnable in-sandbox (no Docker/GHCR here). Stripe/Google
  groundwork items from P0 §2.6 are external-account tasks — flagged for
  the operator, not yet applied.
- Deviation from P0 §2 "iron-session": sealed-cookie session implements
  the same cookie contract (name, flags, sliding/absolute expiry, rotation
  on login) via HMAC-SHA256; swapping in the iron-session dep is a P1
  decision if seal encryption-at-rest is required.
