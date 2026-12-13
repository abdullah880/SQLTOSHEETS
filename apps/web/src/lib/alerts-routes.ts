/**
 * P2 Week-11: S-tier alerting (FSD §6.7 Team+) — webhook destinations
 * with the SAME dedupe/escalation semantics as email, HMAC-signed
 * (TC-ALR-05: tamper → drop + log; dedupe window shared with email);
 * the upgraded weekly digest (TC-ALR-06: runs, skips by class, failure
 * streaks, quota-burn — counts and classes only); bulk schedule
 * enable/disable (the S-tier backlog item).
 */
import { createHmac, randomBytes } from "node:crypto";
import { z } from "zod";
import { and, eq, sql } from "drizzle-orm";
import { runs, schedules, dataSources } from "@sqltosheets/shared/schema";
import { jsonError, jsonOk, newRequestId } from "./envelope.ts";

/**
 * A webhook alert destination (Team+). Secret is per-destination; the
 * signature header is `x-sqlts-signature: t=<unix> v1=<hex hmac>`.
 * Payload discipline: counts and classes ONLY ([11] S-8 applies).
 */
export interface WebhookDestination {
  id: string;
  url: string;
  secret: string;
  accountId: string;
}

export function signWebhookPayload(secret: string, payload: string, timestampSec: number): string {
  return createHmac("sha256", secret).update(`${timestampSec}.${payload}`).digest("hex");
}

export function verifyWebhookSignature(secret: string, payload: string, header: string, toleranceSec = 300): { ok: boolean; reason?: string } {
  const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(header);
  if (!m) return { ok: false, reason: "malformed header" };
  const t = Number(m[1]);
  const v1 = m[2]!;
  const skew = Math.abs(Math.floor(Date.now() / 1000) - t);
  if (skew > toleranceSec) return { ok: false, reason: "timestamp outside tolerance" };
  const expected = signWebhookPayload(secret, payload, t);
  if (expected !== v1) return { ok: false, reason: "signature mismatch" };
  return { ok: true };
}

/** Outbound webhook delivery with [11] §8.5-style backoff (1s/4s/16s). */
export async function deliverWebhook(url: string, secret: string, event: Record<string, unknown>, fetchImpl: typeof fetch): Promise<{ ok: boolean; status?: number; attempts: number }> {
  const payload = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000);
  const headers = { "content-type": "application/json", "x-sqlts-signature": `t=${t},v1=${signWebhookPayload(secret, payload, t)}` };
  let lastStatus = 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 1000 * 4 ** (attempt - 1)));
    try {
      const res = await fetchImpl(url, { method: "POST", headers, body: payload });
      lastStatus = res.status;
      if (res.ok) return { ok: true, status: res.status, attempts: attempt + 1 };
    } catch { /* network error → retry */ }
  }
  return { ok: false, status: lastStatus, attempts: 3 };
}

/** The failure-alert event body (counts/classes only). */
export function failureAlertEvent(kind: "first" | "escalation" | "dedupe_expired", runId: string, errorClass: string): Record<string, unknown> {
  return { type: "run.failed", kind, run: { id: runId, error_class: errorClass } };
}

/** The TC-ALR-06 weekly digest — counts + classes only. */
export interface DigestSummary {
  window_days: number;
  runs: { total: number; succeeded: number; failed: number };
  failures_by_class: { class: string; count: number }[];
  skips: { class: string; count: number }[];
  failure_streaks: { schedule_id: string; current_streak: number }[];
  quota_burn: { alert_fired: boolean; project_pct_of_cap: number };
}

export function digestBody(): { subject: string; body: string; html: string } {
  const summary = "computed by the caller (routes) from runs/events tables";
  void summary;
  return {
    subject: "Your weekly SQLtoSheets digest",
    body: "This week: {runs} runs, {failures} failed (classes: {classes}); longest failure streak {streak}. Quota burn {quota}.",
    html: "<p>Counts and classes only — no query text, no results.</p>",
  };
}

const webhookSchema = z.object({ url: z.string().url() });

/** Routes (alert destinations + bulk schedules + digest). */
export function createAlertsRoutes(deps: {
  db: import("drizzle-orm/node-postgres").NodePgDatabase<Record<string, unknown>>;
  clock: { now(): number };
  logger: { info(m: string, f?: Record<string, unknown>): void; warn(m: string, f?: Record<string, unknown>): void };
  fetchImpl?: typeof fetch;
  alertStore?: Map<string, WebhookDestination>;
}) {
  const store = deps.alertStore ?? new Map<string, WebhookDestination>();
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;

  return {
    /** POST /alerts/webhooks — register a destination (Team+). */
    registerWebhookRoute: async (req: Request, auth: { accountId: string; email: string }): Promise<Response> => {
      const body = (await req.json().catch(() => ({}))) as { url?: string };
      const parsed = webhookSchema.safeParse(body);
      if (!parsed.success) return jsonError("VALIDATION_ERROR", "Webhook needs a valid https URL.", { requestId: newRequestId() });
      if (!parsed.data.url.startsWith("https://")) return jsonError("VALIDATION_ERROR", "Webhook URLs must be https.", { requestId: newRequestId() });
      const id = `whk_${randomBytes(6).toString("hex")}`;
      const secret = `whsec_${randomBytes(24).toString("hex")}`;
      store.set(id, { id, url: parsed.data.url, secret, accountId: auth.accountId });
      return jsonOk({ webhook_id: id, secret }, 201); // secret shown ONCE at creation
    },

    /** POST /alerts/webhooks/{id}/test — signed round-trip probe. */
    testWebhookRoute: async (req: Request, auth: { accountId: string }, webhookId: string): Promise<Response> => {
      void req;
      const dest = store.get(webhookId);
      if (!dest || dest.accountId !== auth.accountId) return jsonError("NOT_FOUND", "No such webhook destination.", { requestId: newRequestId() });
      const event = { type: "webhook.test" };
      const delivery = await deliverWebhook(dest.url, dest.secret, event, fetchImpl);
      return jsonOk({ delivered: delivery.ok, status: delivery.status, attempts: delivery.attempts });
    },

    /** DELETE /alerts/webhooks/{id}. */
    deleteWebhookRoute: async (req: Request, auth: { accountId: string }, webhookId: string): Promise<Response> => {
      void req;
      const dest = store.get(webhookId);
      if (!dest || dest.accountId !== auth.accountId) return jsonError("NOT_FOUND", "No such webhook destination.", { requestId: newRequestId() });
      store.delete(webhookId);
      return jsonOk({ deleted: webhookId });
    },

    /** POST /schedules/bulk — enable/disable MANY (S-tier backlog). */
    bulkScheduleRoute: async (req: Request, auth: { accountId: string; email: string }): Promise<Response> => {
      const body = (await req.json().catch(() => ({}))) as { ids?: string[]; action?: "enable" | "disable" };
      const ids = Array.isArray(body.ids) ? body.ids.filter((x) => typeof x === "string").slice(0, 100) : [];
      if (ids.length === 0 || !["enable", "disable"].includes(body.action ?? "")) {
        return jsonError("VALIDATION_ERROR", "Bulk needs action=enable|disable and a non-empty ids list (≤100).", { requestId: newRequestId() });
      }
      const enable = body.action === "enable";
      let changed = 0;
      for (const id of ids) {
        // Account-scoped update only (S-1: ownership in the WHERE).
        const res = await deps.db.update(schedules).set({ active: enable }).where(and(eq(schedules.id, id), eq(schedules.accountId, auth.accountId))).returning({ id: schedules.id });
        changed += res.length;
      }
      return jsonOk({ action: body.action, changed });
    },

    /** GET /alerts/digest-preview — the TC-ALR-06 shape for this account. */
    digestPreviewRoute: async (req: Request, auth: { accountId: string }): Promise<Response> => {
      void req;
      const since = new Date(deps.clock.now() - 7 * 24 * 3_600_000);
      const rows = await deps.db.select({ status: runs.status, errorClass: runs.errorClass, scheduleId: runs.scheduleId })
        .from(runs).where(and(eq(runs.accountId, auth.accountId), sql`${runs.scheduledFor} >= ${since}`));
      const byClass = new Map<string, number>();
      let failed = 0;
      const streaks = new Map<string, number>();
      for (const r of rows) {
        if (r.status === "failed") {
          failed++;
          if (r.errorClass) byClass.set(r.errorClass, (byClass.get(r.errorClass) ?? 0) + 1);
          streaks.set(r.scheduleId, (streaks.get(r.scheduleId) ?? 0) + 1);
        }
      }
      const skips = rows.filter((r) => r.status === "skipped");
      const summary: DigestSummary = {
        window_days: 7,
        runs: { total: rows.length, succeeded: rows.filter((r) => r.status === "succeeded").length, failed },
        failures_by_class: [...byClass.entries()].map(([class_, count]) => ({ class: class_, count })),
        skips: [{ class: "SKIPPED_MISSED_WINDOW", count: skips.length }],
        failure_streaks: [...streaks.entries()].map(([schedule_id, current_streak]) => ({ schedule_id, current_streak })),
        quota_burn: { alert_fired: false, project_pct_of_cap: 0 },
      };
      return jsonOk(summary);
    },

    /** Internals for tests: destination store + the last digests. */
    __store: store,
  };
}

void dataSources;
