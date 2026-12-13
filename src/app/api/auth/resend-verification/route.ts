import crypto from "node:crypto";
import { z } from "zod";
import { getEnvVar } from "@/lib/cf-env";
import { generateOpaqueToken, hashToken, sendAuthEmail } from "@/lib/auth/tokens";
import { checkPublicRateLimit, privateJson } from "@/lib/api-guard";
import { getDataStore } from "@/lib/db";

const emailSchema = z.object({ email: z.string().trim().email().max(320) });

export async function POST(request: Request) {
  const limited = await checkPublicRateLimit(request, "auth:resend", 5, 15 * 60_000);
  if (limited) return limited;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return privateJson({ error: "Invalid JSON body" }, 400);
  }
  const parsed = emailSchema.safeParse(body);
  if (!parsed.success) return privateJson({ error: "Valid email required" }, 400);

  const db = getDataStore();
  const user = await db.getUserByEmail(parsed.data.email.toLowerCase());
  if (user && !user.email_verified_at) {
    const rawToken = generateOpaqueToken("vrf");
    await db.createAuthToken({
      id: crypto.randomUUID(),
      user_id: user.id,
      purpose: "verify_email",
      token_hash: hashToken(rawToken),
      expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
    });
    const baseUrl = getEnvVar("NEXT_PUBLIC_APP_URL") || "http://localhost:3000";
    await sendAuthEmail({
      to: user.email,
      subject: "Verify your ShadowID email address",
      purpose: "verify_email",
      actionUrl: `${baseUrl}/verify-email?token=${encodeURIComponent(rawToken)}`,
      token: rawToken,
    }).catch(() => undefined);
  }

  return privateJson({
    ok: true,
    message: "If an unverified account exists for that email, a verification link has been sent.",
  });
}
