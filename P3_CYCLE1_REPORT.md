# P3 Bi-Weekly Report — Cycle 1 (2026-12-11)

**Phase:** P3 · **Procedure:** P3 prompt §1 (decided by data, not
preference) · **Regression:** shared 329 / web 131 / workers 41 = **501
tests green**, typecheck 0, MySQL live suite still KI-2 (libaio1).

## The §1 ranking table (honest inputs)

`scripts/p3-decision.ts` computed it; full log with substitution notes
in `test-results/p3-decision.json`.

| Rank | Item | Score | Dominant signal |
| --- | --- | --- | --- |
| 1 | **Dedupe-key append (FSD §6.3)** | 20 | the ONLY candidate the FSD explicitly promised ("(P2)") and did not get |
| 2 | EXPLAIN cost warnings (FSD §7.4) | 13 | feeds existing ROW_LIMIT machinery |
| 3 | Multi destinations per schedule | 11 | write-stage loop, no new state machine |
| 4 | TOTP 2FA ([11]) | 9 | trust unlock, but auth-module change |
| 5 | 15-min Business schedules | 9 | **already built** (tiers.ts business minIntervalMin=15) — retired from the backlog |
| 6 | CSV/Excel destinations | −2 | needs a new ADR first ([15] §P3 rule) |
| 7 | BYO-credentials (ADR-009) | −3 | trigger NOT fired (0 Business customers) |

Substitutions stated plainly: requests/ticket tallies and usage-blocked
evidence have no live data in this sandbox (P2 exit KI-4); the
substituted columns are marked in the JSON log. 15-min schedules
dropped out as already-shipped — found by reading tiers.ts, which is
what the procedure is for.

## What shipped (weekly cadence: tests-first, red→green)

1. **Tests first** (the item's DoD): `packages/shared/test/p3.dedupe.test.ts`
   — pure-function acceptance + property tests (10 cases, red before
   implementation); `apps/workers/test/p3.dedupe-e2e.test.ts` — the
   run-engine journey (4 cases, red before the engine branch existed).
2. **Implementation**: `dedupe.ts` (dedupeHash: key cell + full row +
   run date, sha256; filterNewRows: skip existing, collapse
   within-batch, never drop empty-key rows) + `schedules.dedupe_key_column`
   (migration 0002, append-mode only) + the run-engine branch: read the
   sheet before writing, trim read-side padding, filter, verify the
   WRITTEN matrix (skipped rows are legitimately absent).
3. **Bugs found by the e2e on the way** (fixed, each with a regression
   case): the memory sheet fixture's range parser mis-read open-ended
   ranges (`A1:ZZ` → one column only) and its append `updatedRange`
   under-reported multi-column writes (verify starvation). Both were
   latent test-infrastructure defects the new journey exposed.
4. **Docs**: CHANGELOG 1.2.0; checklist line 140 ticked with evidence;
   FSD §6.3 already specifies the behavior (no doc change needed).

## The numbers ([04] §6 — honestly no live data)

Funnel, run success rate, alert latency: zero live traffic (zero
customers, standing KI-4). The proxies that exist and were reviewed:
501 tests green across the phase regression (was 487 at P2 exit — +14
this cycle), PT-7 drill suite still green, dedupe semantics
property-tested. The [03] §8.4 pivot-review gate stays live for when
real numbers exist.

## What broke

Nothing in production code paths; two latent fixture defects (above)
surfaced and fixed. `pnpm audit --prod` clean.

## Next cycle (per the same procedure)

EXPLAIN cost warnings (rank 2) unless new data — which is the point of
re-running the procedure rather than committing to a queue.
