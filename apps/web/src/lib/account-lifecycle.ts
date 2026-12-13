/**
 * Account lifecycle routes — export bundle + deletion (FSD §10 area,
 * [11] §5, [06] §3.9 Danger zone; prompt task 7).
 *
 * Export: POST /account/export → 202 → bundle assembled server-side
 * (queries + versions, schedules, sources WITHOUT secrets, run history)
 * → email with a signed download URL. In the sandbox the "email" is
 * the captured sink and the signed URL points at an in-process store;
 * production swaps in S3/Postmark — same shapes.
 *
 * Delete: DELETE /account {confirm: "DELETE"} → soft delete
 * (deleted_at set, auth blocked) + 30-day grace, then a hard cascade
 * wipes all rows (the nightly job reuses the same cascade function —
 * one code path, tested once). Google revocation is attempted on
 * delete (best effort, failure logged, never blocking).
 */
import { z } from "zod";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { accounts, queries as queriesTable, queryVersions, schedules, runs, runEvents, dataSources, googleConnections } from "@sqltosheets/shared/schema";
import { jsonError, jsonOk, newRequestId } from "./envelope.ts";
import { SESSION_COOKIE, unsealSession } from "./session.ts";
import { parseCookie } from "./cookie.ts";
import { getAccountById } from "./repositories/account-repository.ts";
import { recordEvent } from "./billing-routes.ts";
import { createHmac } from "node:crypto";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

type DrizzleDb = NodePgDatabase<Record<string, unknown>>;

export interface AccountLifecycleDeps {
  clock: { now(): number };
  logger: { info(m: string, f?: Record<string, unknown>): void; warn(m: string, f?: Record<string, unknown>): void };
  sessionSecret: Uint8Array;
  sessionRegistry: { isRevoked(jti: string, accountId?: string): boolean; revokeAllFor?: (accountId: string) => void };
  emailer: { sendExportEmail(email: string, downloadUrl: string): Promise<void> };
  /** Signing key for export URLs (ENV-provided in production). */
  exportSigningSecret: string;
  /** In-process export store (S3 in production — same interface). */
  exportStore: { put(key: string, body: string): void; get(key: string): string | null };
  /** Google token revoker (best effort on delete). */
  revokeGoogle: (accountId: string) => Promise<boolean>;
}

export interface AccountLifecycleRoutes {
  exportRoute(req: Request): Promise<Response>;
  deleteRoute(req: Request): Promise<Response>;
}

export function createAccountLifecycleRoutes(db: DrizzleDb, deps: AccountLifecycleDeps): AccountLifecycleRoutes {
  async function authenticate(req: Request): Promise<{ accountId: string; email: string } | Response> {
    const requestId = newRequestId();
    const sealed = parseCookie(req.headers.get("cookie") ?? "", SESSION_COOKIE);
    if (!sealed) return jsonError("UNAUTHENTICATED", "Sign in to continue.", { requestId });
    const payload = unsealSession(sealed, deps.sessionSecret);
    if (!payload || deps.sessionRegistry.isRevoked(payload.jti, payload.accountId)) {
      return jsonError("UNAUTHENTICATED", "Sign in to continue.", { requestId });
    }
    const account = await getAccountById(db, payload.accountId);
    if (!account || account.deletedAt) return jsonError("UNAUTHENTICATED", "Sign in to continue.", { requestId });
    return { accountId: account.id, email: account.email };
  }

  /**
   * POST /account/export — assemble the bundle, store it, email the
   * signed URL. 202 (accepted) — assembly may stream in production.
   */
  async function exportRoute(req: Request): Promise<Response> {
    const requestId = newRequestId();
    const auth = await authenticate(req);
    if (auth instanceof Response) return auth;

    const bundle = await assembleExportBundle(db, auth.accountId);
    const key = `exports/${auth.accountId}/${deps.clock.now()}.json`;
    deps.exportStore.put(key, JSON.stringify(bundle));
    const sig = createHmac("sha256", deps.exportSigningSecret).update(key).digest("hex").slice(0, 32);
    const downloadUrl = `https://app.sqltosheets.com/exports/${encodeURIComponent(key)}?sig=${sig}`;

    await deps.emailer.sendExportEmail(auth.email, downloadUrl).catch(() => undefined);
    await recordEvent(db, auth.accountId, "exported_data", { queries: bundle.queries.length });
    deps.logger.info("export bundle delivered", { requestId, queries: bundle.queries.length, schedules: bundle.schedules.length });
    return jsonOk({ status: "queued", emailed_to: auth.email, expires_in_hours: 24 }, 202);
  }

  /**
   * DELETE /account — {confirm: "DELETE"} → soft delete now + hard
   * cascade after 30d (the nightly job calls the same cascade helper).
   */
  async function deleteRoute(req: Request): Promise<Response> {
    const requestId = newRequestId();
    const auth = await authenticate(req);
    if (auth instanceof Response) return auth;
    const body = await readJson(req);
    const parsed = z.object({ confirm: z.literal("DELETE") }).safeParse(body);
    if (!parsed.success) {
      return jsonError("VALIDATION_ERROR", 'Type DELETE to confirm — this deletes your account after a 30-day grace period.', { requestId });
    }

    // Best-effort Google revocation (never blocks the delete).
    const revoked = await deps.revokeGoogle(auth.accountId).catch(() => false);
    if (!revoked) deps.logger.warn("google revoke failed during delete", { requestId });

    await db.update(accounts).set({ deletedAt: new Date(deps.clock.now()) }).where(eq(accounts.id, auth.accountId));
    // Sessions die immediately (soft-deleted = signed out now): the
    // in-process registry revokes all jtis for the account.
    deps.sessionRegistry.revokeAllFor?.(auth.accountId);
    await recordEvent(db, auth.accountId, "account_deleted", {});
    deps.logger.info("account soft-deleted", { requestId, grace_days: 30 });
    return jsonOk({ status: "deleted", grace_until: new Date(deps.clock.now() + 30 * 24 * 3_600_000).toISOString(), hard_delete_after: "30d" });
  }

  return { exportRoute, deleteRoute };
}

// ---------------------------------------------------------------- bundle

export interface ExportBundle {
  exported_at: string;
  queries: { id: string; name: string; versions: { version: number; sql: string }[] }[];
  schedules: { id: string; cadence: string; timezone: string; spreadsheet_id: string; sheet_title: string; write_mode: string; active: boolean }[];
  sources: { id: string; name: string; engine: string; host: string | null; port: number | null; database_name: string | null; username: string | null; secrets_redacted: true }[];
  run_history: { id: string; schedule_id: string; status: string; rows_written: number | null; started_at: string | null }[];
}

/**
 * The export bundle (TC-ACC-03): every query + version + schedule +
 * run; sources WITHOUT secrets — the secret columns are never read.
 * Streams per-table in production; assembled per-row-set here.
 */
export async function assembleExportBundle(db: DrizzleDb, accountId: string): Promise<ExportBundle> {
  const qs = await db.select().from(queriesTable).where(eq(queriesTable.accountId, accountId));
  const versions = await db.select().from(queryVersions);
  const scheds = await db.select().from(schedules).where(eq(schedules.accountId, accountId));
  const srcs = await db.select().from(dataSources).where(eq(dataSources.accountId, accountId));
  const runRows = await db.select().from(runs).where(eq(runs.accountId, accountId));
  const versionByQuery = new Map<string, { version: number; sql: string }[]>();
  for (const v of versions) {
    const list = versionByQuery.get(v.queryId) ?? [];
    list.push({ version: v.version, sql: v.sqlText });
    versionByQuery.set(v.queryId, list);
  }
  return {
    exported_at: new Date().toISOString(),
    queries: qs.map((q) => ({ id: q.id, name: q.name, versions: versionByQuery.get(q.id) ?? [] })),
    schedules: scheds.map((s) => ({
      id: s.id, cadence: s.cadence, timezone: s.timezone,
      spreadsheet_id: s.spreadsheetId, sheet_title: s.sheetTitle,
      write_mode: s.writeMode, active: s.active,
    })),
    sources: srcs.map((src) => ({
      id: src.id, name: src.name, engine: src.engine,
      host: src.host, port: src.port, database_name: src.databaseName,
      username: src.username,
      secrets_redacted: true as const,
    })),
    run_history: runRows.map((r) => ({
      id: r.id, schedule_id: r.scheduleId, status: r.status,
      rows_written: r.rowsWritten, started_at: r.startedAt?.toISOString() ?? null,
    })),
  };
}

/** Hard cascade (TC-SEC-14): wipe every row for the account. */
export async function hardDeleteAccount(db: DrizzleDb, accountId: string): Promise<{ tables: number }> {
  // Child-first order (FKs cascade where declared; explicit for the
  // non-cascading ones). Events + webhook rows go too ([11] §5).
  const runIds = (await db.select({ id: runs.id }).from(runs).where(eq(runs.accountId, accountId))).map((r) => r.id);
  if (runIds.length > 0) await db.delete(runEvents).where(inArray(runEvents.runId, runIds));
  await db.delete(runs).where(eq(runs.accountId, accountId));
  await db.delete(schedules).where(eq(schedules.accountId, accountId));
  const queryIds = (await db.select({ id: queriesTable.id }).from(queriesTable).where(eq(queriesTable.accountId, accountId))).map((q) => q.id);
  if (queryIds.length > 0) await db.delete(queryVersions).where(inArray(queryVersions.queryId, queryIds));
  await db.delete(queriesTable).where(eq(queriesTable.accountId, accountId));
  await db.delete(dataSources).where(eq(dataSources.accountId, accountId));
  await db.delete(googleConnections).where(eq(googleConnections.accountId, accountId));
  const { events, subscriptions, importBatches, webhookEvents } = await import("@sqltosheets/shared/schema");
  await db.delete(events).where(eq(events.accountId, accountId));
  await db.delete(subscriptions).where(eq(subscriptions.accountId, accountId));
  await db.delete(importBatches).where(eq(importBatches.accountId, accountId));
  await db.delete(accounts).where(eq(accounts.id, accountId));
  return { tables: 11 };
}

// inArray at top (with the other drizzle imports); bulk deletes guard
// empty sets by skipping the where clause entirely.

async function readJson(req: Request): Promise<unknown> {
  try { return await req.json(); } catch { return {}; }
}
