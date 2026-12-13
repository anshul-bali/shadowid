import { z } from "zod";
import { hashPassword } from "@/lib/auth/password";
import { createSessionForUser, setSessionCookie } from "@/lib/auth/session";
import { hashToken } from "@/lib/auth/tokens";
import { checkPublicRateLimit, privateJson } from "@/lib/api-guard";
import { getDataStore } from "@/lib/db";

const schema = z.object({
  token: z.string().min(10).max(200),
  password: z.string().min(8).max(128),
});

export async function POST(request: Request) {
  const limited = await checkPublicRateLimit(request, "auth:reset", 10, 15 * 60_000);
  if (limited) return limited;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return privateJson({ error: "Invalid JSON body" }, 400);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return privateJson({ error: "Valid token and password (min 8 chars) required" }, 400);
  }

  const db = getDataStore();
  const tokenRow = await db.consumeAuthToken(hashToken(parsed.data.token), "password_reset");
  if (!tokenRow) {
    return privateJson({ error: "Password reset token is invalid or expired" }, 400);
  }

  const user = await db.getUserById(tokenRow.user_id);
  if (!user) return privateJson({ error: "Account not found" }, 404);

  const passwordHash = await hashPassword(parsed.data.password);
  await db.updateUser(user.id, {
    password_hash: passwordHash,
    requires_password_reset: false,
    email_verified_at: user.email_verified_at ?? new Date().toISOString(),
  });
  await db.revokeAllUserSessions(user.id);

  const { rawToken, expiresAt } = await createSessionForUser(db, user.id, request);
  await setSessionCookie(rawToken, expiresAt);

  await db.recordAuditEvent({
    user_id: user.id,
    event_type: "password_reset_completed",
    resource_type: "app_users",
    resource_id: user.id,
    outcome: "ok",
  });

  return privateJson({ ok: true });
}
