import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getEnvVar } from "@/lib/cf-env";
import { getDataStore, type DataStore } from "@/lib/db";
import { clientIpPrefix } from "@/lib/security/rate-limit";
import type { AppUserRow, PublicUser } from "@/lib/types";
import { generateOpaqueToken, hashToken } from "./tokens";

export const SESSION_COOKIE_NAME = "shadowid_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function toPublicUser(u: AppUserRow): PublicUser {
  return {
    id: u.id,
    email: u.email,
    full_name: u.full_name,
    role: u.role,
    email_verified: Boolean(u.email_verified_at),
    requires_password_reset: u.requires_password_reset,
    created_at: u.created_at,
  };
}

export function sessionCookieOptions(expiresAt: Date) {
  const isHttps = (getEnvVar("NEXT_PUBLIC_APP_URL") || "").startsWith("https://");
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isHttps,
    path: "/",
    expires: expiresAt,
  };
}

export async function getSession(cookieHeaderValue?: string | null): Promise<{
  user: PublicUser | null;
  sessionId: string | null;
  db: DataStore;
}> {
  const db = getDataStore();
  let rawToken: string | undefined;

  if (cookieHeaderValue !== undefined) {
    rawToken = cookieHeaderValue ?? undefined;
  } else {
    try {
      const store = await cookies();
      rawToken = store.get(SESSION_COOKIE_NAME)?.value;
    } catch {
      rawToken = undefined;
    }
  }

  if (!rawToken || !rawToken.startsWith("shw_")) {
    return { user: null, sessionId: null, db };
  }

  try {
    const found = await db.getActiveSessionByTokenHash(hashToken(rawToken));
    if (!found) return { user: null, sessionId: null, db };
    return {
      user: toPublicUser(found.user),
      sessionId: found.session.id,
      db,
    };
  } catch {
    return { user: null, sessionId: null, db };
  }
}

export async function createSessionForUser(
  db: DataStore,
  userId: string,
  request: Request
): Promise<{ rawToken: string; sessionId: string; expiresAt: Date }> {
  const rawToken = generateOpaqueToken("shw");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  const ua = (request.headers.get("user-agent") || "Browser").slice(0, 180);
  const session = await db.createSession({
    id: crypto.randomUUID(),
    user_id: userId,
    token_hash: hashToken(rawToken),
    user_agent_label: ua,
    ip_prefix: clientIpPrefix(request),
    expires_at: expiresAt.toISOString(),
  });
  return { rawToken, sessionId: session.id, expiresAt };
}

export async function setSessionCookie(rawToken: string, expiresAt: Date) {
  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, rawToken, sessionCookieOptions(expiresAt));
}

export async function clearSessionCookie() {
  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, "", { ...sessionCookieOptions(new Date(0)), maxAge: 0 });
}

export function extractSessionTokenFromRequest(request: Request): string | null {
  const cookieHeader = request.headers.get("cookie") || "";
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    if (name === SESSION_COOKIE_NAME) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}
