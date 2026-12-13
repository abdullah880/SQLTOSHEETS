# Phase 1 Week 2 Report — Sources & Queries

**Date:** 2026-12-09 · **Repo:** `/home/z/my-project/sqltosheets`
**Phase prompt:** P1_WEEK2_SOURCES_QUERIES (§1 mission: create a PG/MySQL
source, credentials vaulted, read-only verified; browse schema; write a
query; preview — with the guarantee that non-SELECT statements never
execute, even with superuser credentials).

## 1. What's done (task order preserved — the order was the point)

| Wk2 §2 task | Status | Evidence |
| --- | --- | --- |
| 1. SQL guard, both dialects | ✅ | `packages/shared/src/sql-guard.ts`; 75 tests (property corpus + fast-check seed logged); size cap; multi-statement; homoglyph; FOR UPDATE recursive |
| 2. Read-only session layer | ✅ | Both adapters set the session flag BEFORE any user SQL; live tests prove UPDATE fails (PG 25006 / MySQL 1290 → NOT_READONLY) |
| 3. PG + MySQL adapters | ✅ | `src/adapters/{pg,mysql}-adapter.ts` + error mapper (FSD §3.4 messages verbatim); 16 live-server integration tests |
| 4. Source CRUD + vault | ✅ | Envelope encryption (ADR-005) with AAD-bound record ids; `"***"` keep-secret PATCH rule; delete CONFLICT with query list; 9 route integration tests |
| 5. Query CRUD + versioning | ✅ | Append-only versions: PATCH → v(n+1); restore → new version with old SQL; v1 immutable & fetchable; 5 tests |
| 6. Preview | ✅ | 10s timeout, 200-row cap + flag, guard re-check at execution, 6/min rate limit (429 + Retry-After), mapped error classes; 3 tests |
| 7. UI | ◐ | `docs/ui-week2-reference.md` — spec-faithful design reference ([06] §3.6 interaction states, FSD §3.4 test-result states). Monaco/React/Playwright mount is the app-shell session (see §5) |

**Test totals:** 248 green (shared 214 — guard 75, vault 20, egress 27,
mapper 25, schemas 46, adapters-live 16, parity 5; web 33 — auth 9,
sources/queries/preview 17, health 2, envelope 5; workers 1).
Typecheck: 0 errors across all workspaces. `pnpm audit --prod`: clean.

## 2. Definition of Done vs the prompt

- [x] TC-SQL-01..03: property suite green, fast-check seed logged (CI
      prints it on every run)
- [x] TC-SQL-05: superuser UPDATE blocked by guard AND session read-only
      (adapter tests assert flag set before execute; route-level UPDATE
      smuggle test blocked at PATCH)
- [x] TC-SQL-09: PATCH → v2 (v1 intact), restore v1 → v3 with v1's SQL
- [x] TC-SQL-10: 100 KB boundary (unit + zod)
- [x] TC-SRC-01/02/03/05/06 + TC-SEC-03 (IDOR 404) + TC-SEC-07 (SSRF
      fixtures) green
- [x] Preview against real PG **and** real MySQL in CI (sandbox:
      PG 19 + MySQL 9.7 processes; GitHub ci.yml: spec-exact postgres:15 +
      mysql:8 service containers, health-checked)
- [ ] UI Playwright a11y (TC-UX-01) — **not done**, needs the Next.js
      app shell; design reference shipped instead; carried to the
      app-shell session (P0 leftover #7)
- [x] Security gate re-check — §4 below
- [x] CHANGELOG entry; this report
- [x] FSD §3–4 conformance re-read; deviations are listed in §5 (none
      behavioral; two additions documented)

## 3. Guard bypasses found while breaking our own work (the prompt's named deliverable)

1. **`SELECT 1 UNION SELECT 2 FOR UPDATE` (PG)** — the pgsql-ast-parser
   puts the locking clause on the *union operand*, not the top node;
   the original guard checked only `top.for` → the whole statement was
   accepted. Fixed with a recursive locking-clause scan over union
   operands and CTE bodies. Found because I fixed a `test.for(DIALECTS)`
   case-shape bug — the suite had silently been exercising only the
   postgres dialect, and the newly-correct per-dialect runs exposed both
   the UNION-acceptance and the WITH-smuggling as real failures.
2. **`WITH x AS (SELECT …) SELECT … FOR UPDATE` (PG)** — same root cause,
   clause nested inside the WITH body chain; covered by the same scan.
3. **`node-sql-parser` ESM interop** — `import { Parser }` resolves
   under vitest's CJS interop but is **undefined** under raw Node ESM
   (module exports only surface `default`/`module.exports`), which made
   the whole shared module throw and routes degrade silently. Fixed by
   default-import + destructure; this class of failure is exactly why
   the week-2 prompt demands route-level integration tests against real
   servers rather than trusting unit-green.
4. **MySQL SLEEP under MAX_EXECUTION_TIME returns a sentinel row instead
   of throwing** (observed on MySQL 9.7.4 — documented in
   mysql-adapter.ts): CPU-bound queries throw ER_QUERY_TIMEOUT (3024)
   which we map to QUERY_TIMEOUT; a killed SLEEP just returns early.
   Documented honestly rather than papered over; statement_timeout stays
   the backstop.

## 4. Security gate (00 §9.9) — re-checked with evidence

- [x] No hardcoded secrets: vault master key + session secret are
      generated per boot in tests; production reads ENV (`VAULT_KEY_MAIN`
      wiring is in the deploy session, as for session keys in P0)
- [x] All inputs zod-validated: create/update source, create/update
      query, preview body — [10] §6 rules, 46 schema tests
- [x] All queries parameterized / guard in front of user SQL: Drizzle
      query builder only (app DB); user SQL passes the AST guard before
      persistence AND before every execution; never interpolated
- [x] AuthZ on every mutation: all repositories account-scoped; IDOR test
      proves 404 with zero body leakage
- [x] Rate limits on new endpoints: preview 6/min/account (429 +
      retry-after test); sources create/test have the account session gate
- [x] Headers/CSP: unchanged (no HTTP server layer yet — N/A until the
      app shell)
- [x] Errors generic to clients: mapped classes + messages; driver text
      only in collapsed `detail`; UNKNOWN fallback carries only the code
- [x] Logs redacted: log lines carry class/engine/query-hash only — no
      SQL text, credentials, hosts, or Sheet names (checked the new
      route files line by line)
- [x] `pnpm audit --prod`: clean
- [x] New dependencies each justified in the PR sense: pgsql-ast-parser +
      node-sql-parser (the [00] §3 stack table's named SQL-guard
      libraries), fast-check (property testing named by the prompt),
      mysql2 + pg (the stack's drivers), tsx dev-dep for workers
      smoke test. Nothing beyond the stack table.

## 5. Deviations & sandbox substitutions (honesty ledger)

1. **Server versions**: sandbox adapters test against **PostgreSQL 19.0
   and MySQL 9.7.4** (real server binaries as user processes — no
   Docker daemon, no root, and no PG15/MySQL8 packages installable
   here). The GitHub CI path (`.github/workflows/ci.yml`) wires
   **spec-exact postgres:15 + mysql:8 service containers**, so the
   merged-branch pipeline runs the same suites against spec versions.
   Local parity is why `scripts/ci.sh` boots the servers itself.
2. **MySQL libaio**: the sandbox's MySQL binaries need libaio; extracted
   the distro's libaio1t64 deb to `/tmp/libaio` with `LD_LIBRARY_PATH` in
   the server-boot scripts (documented in scripts/dev-mysql.mjs).
3. **TC-UX-01 (keyboard-only + axe)**: requires the mounted UI; shipped
   the design contract instead (docs/ui-week2-reference.md). Carried.
4. **Params bar + TC-SQL-06..08** ({{yesterday}} etc.): schemas accept
   `params_spec` and the preview body carries `params`; the *resolution
   engine* is run-engine work (week 3's FSD §4.3 run-time path), so the
   binding tests land there. Deliberately not half-built this week
   (YAGNI; the prompt puts params at run time).
5. **`SSRF_BLOCKED` class added to the taxonomy** — [10] §3 has no row
   for it because source classes cover driver errors; the egress guard
   fires pre-dial so no driver error exists to map. Added at HTTP 400
   with a comment in constants.ts.
6. **Test-only loopback allowlist** (`SQLTS_EGRESS_ALLOW_LOOPBACK=1`):
   integration tests dial 127.0.0.1 for the local real servers. Production
   never sets it; the egress unit suite runs without the flag so the S-10
   deny posture stays fully covered.
7. **Version cap trim** runs after the version-append transaction
   (separate statement): cap-20 behavior is tested at repo level; strict
   atomicity of trim is acceptable (the append itself is transactional).

## 6. What needs the operator (unchanged from P0, plus)

1. Google OAuth client + brand verification (longest lead time).
2. Stripe products/prices + webhook secret.
3. GitHub repo + GHCR/staging secrets so `ci.yml` runs the real pipeline
   (the service-container CI path is fully written and env-wired).
4. Supabase DATABASE_URL for staging (PGlite parity stands in locally).

## 7. Next: week 3 (Google & run engine)

Envelope module is already live-tested this week (vault); week 3 adds the
Google OAuth flow + token vault + Sheets adapter + run state machine on
top of the read-only adapter sessions built here.
