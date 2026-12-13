import crypto from "node:crypto";
import { getEnvVar } from "@/lib/cf-env";

export interface OutboxEmail {
  to: string;
  subject: string;
  purpose: "verify_email" | "password_reset";
  actionUrl: string;
  token: string;
  sentAt: string;
}

const testOutbox: OutboxEmail[] = [];

export function generateOpaqueToken(prefix = "shw"): string {
  return `${prefix}_${crypto.randomBytes(32).toString("base64url")}`;
}

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function getTestOutbox(): OutboxEmail[] {
  return [...testOutbox];
}

export function clearTestOutbox() {
  testOutbox.length = 0;
}

/**
 * Sends transactional verification/recovery emails via configured Resend API or SMTP webhook.
 * In automated tests (NODE_ENV=test / VITEST), captures in memory without sending external mail.
 */
export async function sendAuthEmail(email: {
  to: string;
  subject: string;
  purpose: "verify_email" | "password_reset";
  actionUrl: string;
  token: string;
}): Promise<{ delivered: boolean; mode: "resend" | "webhook" | "test-outbox" | "unconfigured" }> {
  if (process.env.NODE_ENV === "test" || process.env.VITEST) {
    testOutbox.push({ ...email, sentAt: new Date().toISOString() });
    return { delivered: true, mode: "test-outbox" };
  }

  const from = getEnvVar("EMAIL_FROM") || "ShadowID <no-reply@shadowid.local>";
  const resendKey = getEnvVar("RESEND_API_KEY");
  if (resendKey) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [email.to],
        subject: email.subject,
        text: `${email.subject}\n\nOpen this link to continue (valid for 30 minutes):\n${email.actionUrl}\n\nIf you did not request this, you can safely ignore this message.`,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      throw new Error(`Email provider rejected request (HTTP ${res.status})`);
    }
    return { delivered: true, mode: "resend" };
  }

  const webhook = getEnvVar("EMAIL_WEBHOOK_URL");
  const webhookSecret = getEnvVar("EMAIL_WEBHOOK_SECRET");
  if (webhook) {
    const res = await fetch(webhook, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(webhookSecret ? { "x-webhook-secret": webhookSecret } : {}),
      },
      body: JSON.stringify({ to: email.to, subject: email.subject, actionUrl: email.actionUrl, purpose: email.purpose }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Email webhook failed (HTTP ${res.status})`);
    return { delivered: true, mode: "webhook" };
  }

  // Staging/local without mail provider configured: never expose tokens in logs.
  // Explicit staging test preview only if ALLOW_DEV_VERIFICATION_PREVIEW=true.
  if (getEnvVar("ALLOW_DEV_VERIFICATION_PREVIEW") === "true" && getEnvVar("NODE_ENV") !== "production") {
    testOutbox.push({ ...email, sentAt: new Date().toISOString() });
  }
  return { delivered: false, mode: "unconfigured" };
}
