import { clearSessionCookie } from "@/lib/auth/session";
import { privateJson, requireApiAuth } from "@/lib/api-guard";
import { verifySameOrigin } from "@/lib/security/csrf";

export async function POST(request: Request) {
  const csrf = verifySameOrigin(request);
  if (!csrf.ok) return privateJson({ error: csrf.reason || "Forbidden" }, 403);

  const auth = await requireApiAuth(request, { requireVerified: false });
  if (auth.ok) {
    await auth.db.revokeSession(auth.user.id, auth.sessionId).catch(() => undefined);
    await auth.db.recordAuditEvent({
      user_id: auth.user.id,
      event_type: "sign_out",
      resource_type: "auth_sessions",
      resource_id: auth.sessionId,
      outcome: "ok",
    }).catch(() => undefined);
  }
  await clearSessionCookie();
  return privateJson({ ok: true });
}
