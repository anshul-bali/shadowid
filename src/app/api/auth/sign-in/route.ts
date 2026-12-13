import { z } from "zod";
import { verifyPassword } from "@/lib/auth/password";
import { createSessionForUser, setSessionCookie, toPublicUser } from "@/lib/auth/session";
import { checkPublicRateLimit, privateJson } from "@/lib/api-guard";
import { getDataStore } from "@/lib/db";

const signInSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(1).max(128),
});

export async function POST(request: Request) {
  const limited = await checkPublicRateLimit(request, "auth:signin", 15, 15 * 60_000);
  if (limited) return limited;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return privateJson({ error: "Invalid JSON body" }, 400);
  }

  const parsed = signInSchema.safeParse(body);
  if (!parsed.success) {
    return privateJson({ error: "Valid email and password are required" }, 400);
  }

  const db = getDataStore();
  const user = await db.getUserByEmail(parsed.data.email.toLowerCase());
  const valid = user ? await verifyPassword(parsed.data.password, user.password_hash) : false;

  if (!user || !valid) {
    if (user) {
      await db.recordAuditEvent({
        user_id: user.id,
        event_type: "sign_in_failed",
        resource_type: "auth_sessions",
        outcome: "denied",
      }).catch(() => undefined);
    }
    return privateJson({ error: "Invalid email or password" }, 401);
  }

  if (user.requires_password_reset) {
    return privateJson(
      {
        error: "Password reset required for migrated account. Use forgot-password to set a new password.",
        code: "PASSWORD_RESET_REQUIRED",
      },
      403
    );
  }

  if (!user.email_verified_at) {
    return privateJson(
      {
        error: "Email verification required before signing in.",
        code: "EMAIL_UNVERIFIED",
      },
      403
    );
  }

  const { rawToken, expiresAt } = await createSessionForUser(db, user.id, request);
  await setSessionCookie(rawToken, expiresAt);

  await db.recordAuditEvent({
    user_id: user.id,
    event_type: "sign_in_succeeded",
    resource_type: "auth_sessions",
    outcome: "ok",
  });

  return privateJson({ user: toPublicUser(user) });
}
