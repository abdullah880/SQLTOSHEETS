/**
 * Account route — GET /api/v1/account with session auth.
 * Repository call + ownership are trivial here (single-account rows);
 * demonstrates the route → service → repository split (skill B §8.1).
 */
import { getAccountById } from "./repositories/account-repository.ts";
import { jsonError, jsonOk, newRequestId } from "./envelope.ts";
import { SESSION_COOKIE, unsealSession, isSessionAlive } from "./session.ts";
import { parseCookie } from "./cookie.ts";

interface AuthedAccountResponse {
  account: {
    id: string;
    email: string;
    timezone: string;
    plan_tier: string;
    created_at: string;
  };
}

export function createAccountRoute(
  db: DrizzleDb,
  deps: {
    sessionSecret: Uint8Array;
    clock: { now(): number };
    sessionRegistry: { isRevoked(jti: string, accountId?: string): boolean };
  },
) {
  async function accountRoute(req: Request): Promise<Response> {
    const requestId = newRequestId();
    const cookieHeader = req.headers.get("cookie") ?? "";
    const sealed = parseCookie(cookieHeader, SESSION_COOKIE);
    if (!sealed) {
      return jsonError("UNAUTHENTICATED", "Sign in required", { requestId });
    }
    const payload = unsealSession(sealed, deps.sessionSecret);
    if (
      !payload ||
      !isSessionAlive(payload, deps.clock.now()) ||
      deps.sessionRegistry.isRevoked(payload.jti, payload.accountId)
    ) {
      return jsonError("UNAUTHENTICATED", "Session expired", { requestId });
    }
    const account = await getAccountById(db, payload.accountId);
    if (!account || account.deletedAt) {
      return jsonError("UNAUTHENTICATED", "Account not found", { requestId });
    }
    const body: AuthedAccountResponse = {
      account: {
        id: account.id,
        email: account.email,
        timezone: account.timezone,
        plan_tier: account.planTier,
        created_at: account.createdAt.toISOString(),
      },
    };
    return jsonOk(body);
  }

  return { accountRoute };
}

type DrizzleDb = Parameters<typeof getAccountById>[0];
