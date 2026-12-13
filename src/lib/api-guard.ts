import { NextResponse } from "next/server";
import { getSession, extractSessionTokenFromRequest } from "@/lib/auth/session";
import type { DataStore } from "@/lib/db";
import { verifySameOrigin } from "@/lib/security/csrf";
import { checkRateLimitAsync, clientIpPrefix } from "@/lib/security/rate-limit";
import { PRIVATE_NO_STORE_HEADERS } from "@/lib/security/redact";
import type { PublicUser } from "@/lib/types";

export function privateJson(body: unknown, status = 200, extraHeaders?: Record<string, string>) {
  return NextResponse.json(body, {
    status,
    headers: { ...PRIVATE_NO_STORE_HEADERS, ...extraHeaders },
  });
}

export async function requireApiAuth(
  request: Request,
  options: {
    requireVerified?: boolean;
    rateBucket?: string;
    maxRequests?: number;
    windowMs?: number;
  } = {}
): Promise<
  | { ok: true; user: PublicUser; sessionId: string; db: DataStore }
  | { ok: false; response: NextResponse }
> {
  const csrf = verifySameOrigin(request);
  if (!csrf.ok) {
    return { ok: false, response: privateJson({ error: csrf.reason || "Forbidden" }, 403) };
  }

  const rawCookie = extractSessionTokenFromRequest(request);
  const { user, sessionId, db } = await getSession(rawCookie);
  if (!user || !sessionId) {
    return { ok: false, response: privateJson({ error: "Not authenticated" }, 401) };
  }

  if (options.requireVerified !== false && !user.email_verified) {
    return { ok: false, response: privateJson({ error: "Email verification required" }, 403) };
  }

  if (options.rateBucket) {
    const rl = await checkRateLimitAsync(
      `${options.rateBucket}:${user.id}`,
      options.maxRequests ?? 60,
      options.windowMs ?? 60_000
    );
    if (!rl.allowed) {
      return {
        ok: false,
        response: privateJson(
          { error: "Too many requests. Please slow down." },
          429,
          { "Retry-After": String(rl.retryAfterSeconds) }
        ),
      };
    }
  }

  return { ok: true, user, sessionId, db };
}

export async function checkPublicRateLimit(request: Request, bucket: string, maxRequests: number, windowMs: number) {
  const csrf = verifySameOrigin(request);
  if (!csrf.ok) {
    return privateJson({ error: csrf.reason || "Forbidden" }, 403);
  }
  const rl = await checkRateLimitAsync(`${bucket}:${clientIpPrefix(request)}`, maxRequests, windowMs);
  if (!rl.allowed) {
    return privateJson(
      { error: "Too many requests. Please try again later." },
      429,
      { "Retry-After": String(rl.retryAfterSeconds) }
    );
  }
  return null;
}
