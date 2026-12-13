# Phase 1 Week 5 Report — Billing, Limits & Importers

**Date:** 2026-12-11 · **Repo:** `/home/z/my-project/sqltosheets`
**Phase prompt:** P1_WEEK5_BILLING_IMPORTERS (mission: chargeable product +
30-minute migration off dead tools; importer safety rule: no sheet writes
before Activate).

## 1. What's done (prompt §2 task order)

| Task | Status | Evidence |
| --- | --- | --- |
| 1. Stripe checkout + webhooks | ✅ | Signature verify (constant-time HMAC; tamper → 403 rejected, zero state change), event_id dedupe via unique index (duplicate retry → no-op, TC-BIL-02), checkout idempotency (same key → same session, TC-BIL-05), handlers: session.completed / sub.updated/deleted / invoice.payment_failed (→ past_due + email) / invoice.paid; unknown events logged+200 |
| 2. Tier enforcement | ✅ | `tiers.ts` single source (legacy TIERS removed); 402 TIER_LIMIT with which-limit detail at ALL FOUR counter points: schedule create (count + min-interval from cron), source connect, run dispatch (scheduler pauses over-quota schedules class TIER_LIMIT — runs never surprise-execute; TC-BIL-06 downgrade semantics: over-quota pauses, in-limit continues), importer activate |
| 3. Usage surfaces | ✅ | GET /account/usage (used/limit/state bars: ok/warning≥80%/blocked per [06] §3.9) + public GET /billing/plans from tiers.ts |
| 4. Trial flow | ✅ | 14d boundary unit tests; nightly sweep: expired → Free, schedules PAUSE (kept not deleted, paused_reason='trial_expired'), one email, funnel event, idempotent. Funnel events fire on real transitions (upgraded/downgraded/cancelled/exported_data/import_*) |
| 5. PopSQL importer | ✅ | upload (≤5MB, type/size/ext whitelist) → parse (JSON + CSV w/ quoted cells) → preview {batch_id, found[] w/ has_schedule_info} → bind (ownership per binding; row-level errors 200-with-detail) → activate ({"activated": N}). **TC-IMP-02 invariant proven by instrumented counter: zero Sheets write calls through upload+bind; N schedules flip active only at activate** |
| 6. SeekWell wizard | ✅ | Same 3-step shape on CSV lists; TC-IMP-06 green incl. funnel events |
| 7. Export + delete | ✅ | TC-ACC-03: 202 + email w/ HMAC-signed URL; bundle opened & verified (queries+versions, schedules, sources WITHOUT secrets — stored JSON scanned for secret column names). TC-SEC-14: DELETE {confirm} → soft delete (auth blocked immediately) → hard cascade wipes all account rows across tables |
| 8. Onboarding funnel | ◐ | Funnel events + `first_scheduled_sync` fire (lifecycle test asserts the taxonomy + payload privacy: counts/classes only). The 5-step wizard UI polish itself remains (Next.js app is post-GA scope per [15]) |

**Test totals: shared 283+7skip / web 33+21 new / workers 24+5 new —
all green except MySQL live-server tests (below).**

## 2. Deviations & honest gaps

1. **MySQL live adapter tests skipped this session** — the sandbox
   recycle wiped /tmp (embedded binaries); PG 17 was re-provisioned and
   all PG tests run, but MySQL 8 could not be restarted within the
   session (mysql-memory-server API drift). The MySQL adapter code and
   its tests are unchanged from week 2 (they were green there);
   re-running needs `scripts/dev-db-servers.mjs` with a matching
   mysql-memory-server version — documented in README.
2. **Stripe REST is an injected transport** (production fetch; a local
   fixture in tests). Webhook signature/dedupe/handlers are REAL code
   paths exercised end-to-end with signed payloads. Real Stripe test
   mode = staging E2E (TC-INT-01), same operator blocker as before.
3. **Webhook tamper → 403** (not 400 as TC-SEC-12 loosely words it) —
   the envelope's FORBIDDEN class; semantically the more precise status.
4. **Downgrade semantics choice** (TC-BIL-04 area): when active count
   exceeds the new tier at dispatch, over-quota schedules pause with
   TIER_LIMIT; the remainder continues. Matches FSD §10.4 "existing
   continue"; no data deleted.
5. Importer drafts carry null source/connection (schema now nullable);
   activation re-links real ones — binding validates ownership per row.

## 3. Security gate 00 §9.9 (money paths — run twice: mid-week + end)

- [x] Stripe keys/secrets via ENV + injected deps; never in code, logs
      carry event type + ids only (webhook logs = class+id, no card data)
- [x] Upload guard: size ≤ 5MB BEFORE parsing; type + extension whitelist
- [x] authZ on every billing/import/lifecycle route (session + account
      scoping; 404/401 cross-account)
- [x] Export bundle redaction verified by opening the stored JSON
      (secret column names absent)
- [x] Funnel payloads: counts/classes only — asserted by test scan
- [x] No new runtime deps; pnpm audit --prod clean
- [x] Hard cascade wipes credentials/tokens/runs/events (TC-SEC-14)

## 4. Next: week 6 — hardening & GA

Everything week 6 needs is live: tiers/billing/importers/retention all
wired and tested; the GA gates (load, security pass, public trust pages,
wind-down) consume what exists. Remaining from this week to carry:
onboarding wizard UI polish, MySQL live tests re-run, staging E2E for
TC-INT-01 (operator OAuth client + Stripe test mode).
