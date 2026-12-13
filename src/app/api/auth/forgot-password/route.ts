import crypto from "node:crypto";
import { z } from "zod";
import { getEnvVar } from "@/lib/cf-env";
import { generateOpaqueToken, hashToken, sendAuthEmail } from "@/lib/auth/tokens";
import { checkPublicRateLimit, privateJson } from "@/lib/api-guard";
import { getDataStore } from "@/lib/db";

const schema = z.object({ email: z.string().trim().email().max(320) });

export async function POST(request: Request) {
  const limited = await checkPublicRateLimit(request, "auth:forgot", 5, 15 * 60_000);
  if (limited) return limited;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return privateJson({ error: "Invalid JSON body" }, 400);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return privateJson({ error: "Valid email required" }, 400);

  const db = getDataStore();
  const user = await db.getUserByEmail(parsed.data.email.toLowerCase());
  if (user) {
    const rawToken = generateOpaqueToken("rst");
    await db.createAuthToken({
      id: crypto.randomUUID(),
      user_id: user.id,
      purpose: "password_reset",
      token_hash: hashToken(rawToken),
      expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
    });
    const baseUrl = getEnvVar("NEXT_PUBLIC_APP_URL") || "http://localhost:3000";
    await sendAuthEmail({
      to: user.email,
      subject: "Reset your ShadowID password",
      purpose: "password_reset",
      actionUrl: `${baseUrl}/reset-password?token=${encodeURIComponent(rawToken)}`,
      token: rawToken,
    }).catch(() => undefined);
    await db.recordAuditEvent({
      user_id: user.id,
      event_type: "password_reset_requested",
      resource_type: "auth_tokens",
      outcome: "ok",
    });
  }

  return privateJson({
    ok: true,
    message: "If an account exists for that email, a password reset link has been sent.",
  });
}
