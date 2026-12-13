# GA Launch Kit — SQLtoSheets 1.0.0

**Status:** all drafts ready to post; publish order and targets per
[03] §5. Post Show HN first (it drives the burst the PT-1 landing
budget covers), r/SQL + r/googlesheets same hour, PH next morning.

## 1. Show HN

**Title:** Show HN: SQLtoSheets – SQL queries to Google Sheets on a schedule, read-only by design

Hi HN — we're the two people behind [sqltosheets.com](https://sqltosheets.com). PopSQL and SeekWell both had "export a query to a Google Sheet" as a feature; both wound down and took their schedulers with them. We built the thing that only does that, on purpose.

The idea: your SQL stays in your database, your data goes to your Sheet, and our product holds nothing but the schedule. Connect a read-only DB user, paste a SELECT, connect Google, pick a tab and a cadence. The run engine verifies every write (read-back check) so a half-written sheet is a failed run, not a mystery.

What we think matters, technically:

- **Read-only, enforced twice.** The SQL guard rejects anything that isn't a single SELECT (writes, multi-statements, `FOR UPDATE`) at parse time — property-tested against generated queries and an adversarial corpus. We found and fixed a `WITH … (INSERT …) SELECT` bypass in our own hardening pass and the corpus is in the repo.
- **Credentials are envelope-encrypted** (AES-256-GCM, per-record keys) before they touch our DB. Google tokens included.
- **Schedules pause, they don't vanish.** Trial ends or payment fails: schedules pause with a reason, an email tells you, upgrade un-pauses everything. No surprise deletes.
- **A published wind-down policy.** 90-day export window, prorated refunds, code escrow. We watched two tools in this space die without one.

Free tier: 1 schedule, weekly, 10k rows/run. Paid from $19/mo. GA is today; the boring parts (billing, limits, importer from PopSQL/SeekWell exports, failure alerts) are tested end-to-end, and the numbers are in our GA report.

Ask us anything — especially about the guard and the quota math.

## 2. r/SQL

**Title:** SQLtoSheets (GA): scheduled SELECT → Google Sheets, read-only enforced — a migration path if you used PopSQL/SeekWell for this

Body: same as Show HN minus the HN greeting, plus: "the importer takes a PopSQL or SeekWell export and re-binds 20 queries in under 10 minutes — nothing writes to your Sheets until you hit Activate." Link to /wind-down.

## 3. r/googlesheets

**Title:** Scheduled SQL → your Sheet (GA) — read-only DB queries on a cron, with verify-on-write

Body: focus on the write side: replace or append modes, anchor cell, headers optional, every write verified by read-back, 10M-cell limit respected, 15-min minimum interval on Business. The Sheet keeps its formatting — we write values, not styling.

## 4. Product Hunt

**Tagline:** SQL queries → Google Sheets, on a schedule. Read-only by design.

First comment = the Show HN text, plus the pricing table image (from /pricing, rendered from the same tiers.ts the product enforces).

## 5. Waitlist conversion note

Honest status: the waitlist exists as the signup list; conversion numbers get logged post-launch in the GA report follow-up (W-2: no pre-GA audience exists in this sandbox — the numbers section of the GA report says so plainly).

## 6. Design-partner exit interviews (P1 exit evidence)

Honest status: the 5-partner × ≥1 schedule × ≥1 week × zero-silent-failures evidence is an operator-run activity on staging (W-3 in the GA report waivers): the sandbox has no external users. What exists today and is verified in-repo: the O2 invariant machinery — reaper finds zero stuck runs across the soak cycles, every failure classes and emails within the dedupe window — which is what "zero silent failures" measures.
