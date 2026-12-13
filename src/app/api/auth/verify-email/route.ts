import { z } from "zod";
import { createSessionForUser, setSessionCookie } from "@/lib/auth/session";
import { hashToken } from "@/lib/auth/tokens";
import { checkPublicRateLimit, privateJson } from "@/lib/api-guard";
import { getDataStore } from "@/lib/db";

const verifySchema = z.object({
  token: z.string().min(10).max(200),
});

export async function POST(request: Request) {
  const limited = await checkPublicRateLimit(request, "auth:verify", 20, 15 * 60_000);
  if (limited) return limited;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return privateJson({ error: "Invalid JSON body" }, 400);
  }
  const parsed = verifySchema.safeParse(body);
  if (!parsed.success) return privateJson({ error: "Valid verification token is required" }, 400);

  const db = getDataStore();
  const tokenRow = await db.consumeAuthToken(hashToken(parsed.data.token), "verify_email");
  if (!tokenRow) {
    return privateJson({ error: "Verification token is invalid or expired" }, 400);
  }

  const now = new Date().toISOString();
  await db.updateUser(tokenRow.user_id, { email_verified_at: now });
  const { rawToken, expiresAt } = await createSessionForUser(db, tokenRow.user_id, request);
  await setSessionCookie(rawToken, expiresAt);

  await db.recordAuditEvent({
    user_id: tokenRow.user_id,
    event_type: "email_verified",
    resource_type: "app_users",
    resource_id: tokenRow.user_id,
    outcome: "ok",
  });

  return privateJson({ ok: true, verified: true });
}
