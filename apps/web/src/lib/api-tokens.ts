/**
 * P2 Week-12: Public API v1 ([10] §1/§8) — scoped Bearer tokens.
 *
 *   - Token shape: `skt_<28 hex>` (sqltosheets token); sha256-hashed at
 *     rest (S-3 kin: the token exists in cleartext ONLY at issuance).
 *   - Scopes: `runs:read` (GET run history, cursor pagination) and
 *     `schedules:trigger` (POST trigger — same per-account daily cap
 *     as run-now, idempotent via Idempotency-Key).
 *   - Rate limit: 60 req/min/token (token bucket, Redis in prod).
 *   - The endpoints reuse the SAME envelope helpers and ownership
 *     scoping as the UI routes — zero new response formats.
 */
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { and, desc, eq, lt } from "drizzle-orm";
import { apiTokens, runs } from "@sqltosheets/shared/schema";
import { jsonError, jsonOk, newRequestId } from "./envelope.ts";
import { withSecurityHeaders } from "./security-headers.ts";

export type Scope = "runs:read" | "schedules:trigger";
export const SCOPES: Scope[] = ["runs:read", "schedules:trigger"];

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function mintToken(): string {
  return `skt_${randomBytes(14).toString("hex")}`;
}

/** Resolve a Bearer token → {accountId, scopes} or null (revoked/none). */
export async function resolveToken(db: PublicDeps["db"], bearer: string): Promise<{ accountId: string; scopes: Scope[] } | null> {
  const row = (await db.select().from(apiTokens).where(eq(apiTokens.tokenHash, hashToken(bearer))).limit(1))[0];
  if (!row || row.revokedAt) return null;
  return { accountId: row.accountId, scopes: row.scopes.split(",") as Scope[] };
}

import type { NodePgDatabase } from "drizzle-orm/node-postgres";
interface PublicDeps { db: NodePgDatabase<Record<string, unknown>> }

const issueSchema = z.object({ name: z.string().min(1).max(60), scopes: z.array(z.enum(SCOPES)).min(1) });

export function createApiTokenRoutes(db: PublicDeps["db"], deps: {
  clock: { now(): number };
  logger: { info(m: string, f?: Record<string, unknown>): void };
  limiter: { consume(key: string, limit: number, windowMs: number, now: number): Promise<{ ok: boolean; retryAfterSec: number }> };
  triggerRun: (accountId: string, scheduleId: string, idemKey: string | null) => Promise<Response>;
}) {
  /** GET /api/v1/account/api-tokens — Settings list (no secrets). */
  async function listTokensRoute(req: Request, auth: { accountId: string }): Promise<Response> {
    void req;
    const rows = await db.select().from(apiTokens).where(eq(apiTokens.accountId, auth.accountId));
    return jsonOk({ tokens: rows.map((r) => ({ id: r.id, name: r.name, scopes: r.scopes.split(","), created_at: r.createdAt, last_used_at: r.lastUsedAt, revoked: !!r.revokedAt })) });
  }

  /** POST /api/v1/account/api-tokens — issue (secret shown ONCE). */
  async function issueTokenRoute(req: Request, auth: { accountId: string }): Promise<Response> {
    const body = (await req.json().catch(() => ({}))) as unknown;
    const parsed = issueSchema.safeParse(body);
    if (!parsed.success) return jsonError("VALIDATION_ERROR", "Token needs a name and at least one scope (runs:read / schedules:trigger).", { requestId: newRequestId() });
    const token = mintToken();
    const [row] = await db.insert(apiTokens).values({ accountId: auth.accountId, name: parsed.data.name, tokenHash: hashToken(token), scopes: parsed.data.scopes.join(",") }).returning();
    return jsonOk({ token_id: row!.id, token, scopes: parsed.data.scopes, note: "Store this token now — it is hashed at rest and cannot be shown again." }, 201);
  }

  /** DELETE /api/v1/account/api-tokens/{id} — revoke. */
  async function revokeTokenRoute(req: Request, auth: { accountId: string }, tokenId: string): Promise<Response> {
    void req;
    const res = await db.update(apiTokens).set({ revokedAt: new Date(deps.clock.now()) }).where(and(eq(apiTokens.id, tokenId), eq(apiTokens.accountId, auth.accountId))).returning({ id: apiTokens.id });
    if (res.length === 0) return jsonError("NOT_FOUND", "No such token.", { requestId: newRequestId() });
    return jsonOk({ revoked: tokenId });
  }

  /** Bearer gate: token → scopes; rate limit 60/min/token. */
  async function bearerGate(req: Request, need: Scope): Promise<{ accountId: string } | Response> {
    const auth = req.headers.get("authorization") ?? "";
    if (!auth.startsWith("Bearer ")) return jsonError("UNAUTHENTICATED", "Bearer token required.", { requestId: newRequestId() });
    const resolved = await resolveToken(db, auth.slice(7));
    if (!resolved) return jsonError("UNAUTHENTICATED", "Token not recognized (or revoked).", { requestId: newRequestId() });
    const rl = await deps.limiter.consume(`token:${hashToken(auth.slice(7)).slice(0, 12)}`, 60, 60_000, deps.clock.now());
    if (!rl.ok) {
      const res = jsonError("RATE_LIMITED", "API rate limit reached (60 req/min/token).", { requestId: newRequestId() });
      res.headers.set("retry-after", String(rl.retryAfterSec));
      return res;
    }
    if (!resolved.scopes.includes(need)) {
      return jsonError("FORBIDDEN", `This token lacks the '${need}' scope.`, { requestId: newRequestId() });
    }
    return { accountId: resolved.accountId };
  }

  /** PUBLIC GET /api/v1/runs — cursor pagination ([10] §1 shape). */
  async function publicRunsRoute(req: Request): Promise<Response> {
    const gate = await bearerGate(req, "runs:read");
    if (gate instanceof Response) return gate;
    const url = new URL(req.url);
    const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 50), 1), 200);
    const cursor = url.searchParams.get("cursor");
    const where = cursor
      ? and(eq(runs.accountId, gate.accountId), lt(runs.scheduledFor, new Date(Number(Buffer.from(cursor!, "base64").toString("utf8")))))
      : eq(runs.accountId, gate.accountId);
    const rows = await db.select().from(runs).where(where).orderBy(desc(runs.scheduledFor)).limit(limit + 1);
    const page = rows.slice(0, limit);
    const nextCursor = rows.length > limit ? Buffer.from(String(page[page.length - 1]!.scheduledFor.getTime())).toString("base64") : null;
    void cursor;
    return jsonOk({
      runs: page.map((r) => ({ id: r.id, schedule_id: r.scheduleId, status: r.status, error_class: r.errorClass, rows_written: r.rowsWritten, cells_written: r.cellsWritten, scheduled_for: r.scheduledFor, finished_at: r.finishedAt })),
      next_cursor: nextCursor,
    });
  }

  /** PUBLIC POST /api/v1/schedules/{id}/trigger — schedules:trigger. */
  async function publicTriggerRoute(req: Request, scheduleId: string): Promise<Response> {
    const gate = await bearerGate(req, "schedules:trigger");
    if (gate instanceof Response) return gate;
    return deps.triggerRun(gate.accountId, scheduleId, req.headers.get("idempotency-key"));
  }

  const secure = withSecurityHeaders as (h: (req: Request) => Promise<Response>) => (req: Request) => Promise<Response>;
  return {
    listTokensRoute, issueTokenRoute, revokeTokenRoute,
    publicRunsRoute: secure(publicRunsRoute),
    publicTriggerRoute: (req: Request, scheduleId: string) => secure((r: Request) => publicTriggerRoute(r, scheduleId))(req),
  };
}
