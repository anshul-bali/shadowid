import crypto from "node:crypto";
import { z } from "zod";
import { getEnvVar } from "@/lib/cf-env";
import { hashPassword } from "@/lib/auth/password";
import { generateOpaqueToken, hashToken, sendAuthEmail } from "@/lib/auth/tokens";
import { checkPublicRateLimit, privateJson } from "@/lib/api-guard";
import { getDataStore } from "@/lib/db";

const signUpSchema = z.object({
  email: z.string().trim().email("A valid email is required").max(320),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
  full_name: z.string().trim().max(120).optional().nullable(),
});

export async function POST(request: Request) {
  const limited = await checkPublicRateLimit(request, "auth:signup", 10, 15 * 60_000);
  if (limited) return limited;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return privateJson({ error: "Invalid JSON body" }, 400);
  }

  const parsed = signUpSchema.safeParse(body);
  if (!parsed.success) {
    return privateJson({ error: parsed.error.issues.map((i) => i.message).join("; ") }, 400);
  }

  const email = parsed.data.email.toLowerCase();
  const db = getDataStore();

  const existing = await db.getUserByEmail(email);
  if (existing) {
    return privateJson({ error: "An account with this email already exists. Try signing in." }, 409);
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const user = await db.createUser({
    email,
    full_name: parsed.data.full_name || null,
    password_hash: passwordHash,
    email_verified_at: null,
  });

  const rawToken = generateOpaqueToken("vrf");
  const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
  await db.createAuthToken({
    id: crypto.randomUUID(),
    user_id: user.id,
    purpose: "verify_email",
    token_hash: hashToken(rawToken),
    expires_at: expiresAt,
  });

  const baseUrl = getEnvVar("NEXT_PUBLIC_APP_URL") || "http://localhost:3000";
  const verifyUrl = `${baseUrl}/verify-email?token=${encodeURIComponent(rawToken)}`;
  const mail = await sendAuthEmail({
    to: email,
    subject: "Verify your ShadowID email address",
    purpose: "verify_email",
    actionUrl: verifyUrl,
    token: rawToken,
  }).catch(() => ({ delivered: false, mode: "unconfigured" as const }));

  await db.recordAuditEvent({
    user_id: user.id,
    event_type: "account_registered",
    resource_type: "app_users",
    resource_id: user.id,
    outcome: "ok",
    detail: `Email verification required (delivery: ${mail.mode})`,
  });

  return privateJson(
    {
      id: user.id,
      email: user.email,
      email_verified: false,
      verification_delivery: mail.mode,
      message: "Account created. Verify your email address before signing in.",
    },
    201
  );
}
