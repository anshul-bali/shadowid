import { z } from "zod";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { clearSessionCookie, toPublicUser } from "@/lib/auth/session";
import { privateJson, requireApiAuth } from "@/lib/api-guard";
import { getObjectStorage } from "@/lib/storage";

const updateSchema = z.object({
  full_name: z.string().trim().max(120).optional(),
  retention_days: z.number().int().min(7).max(365).optional(),
  minimize_exports: z.boolean().optional(),
  allow_document_ai: z.boolean().optional(),
  current_password: z.string().optional(),
  new_password: z.string().min(8).max(128).optional(),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request, { requireVerified: false });
  if (!auth.ok) return auth.response;

  const [preferences, sessions, consents, audits] = await Promise.all([
    auth.db.getPreferences(auth.user.id),
    auth.db.listUserSessions(auth.user.id),
    auth.db.listConsents(auth.user.id),
    auth.db.listAuditEvents(auth.user.id, 30),
  ]);

  return privateJson({
    user: auth.user,
    current_session_id: auth.sessionId,
    preferences,
    sessions,
    consents,
    audits,
  });
}

export async function PATCH(request: Request) {
  const auth = await requireApiAuth(request, { requireVerified: false });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return privateJson({ error: "Invalid JSON body" }, 400);
  }

  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return privateJson({ error: parsed.error.issues.map((i) => i.message).join("; ") }, 400);
  }

  const d = parsed.data;
  if (d.new_password) {
    const dbUser = await auth.db.getUserById(auth.user.id);
    if (!dbUser) return privateJson({ error: "Account not found" }, 404);
    const valid = await verifyPassword(d.current_password ?? "", dbUser.password_hash);
    if (!valid) {
      return privateJson({ error: "Current password is incorrect" }, 403);
    }
    const passwordHash = await hashPassword(d.new_password);
    await auth.db.updateUser(auth.user.id, { password_hash: passwordHash, requires_password_reset: false });
    await auth.db.revokeAllUserSessions(auth.user.id, auth.sessionId);
    await auth.db.recordAuditEvent({
      user_id: auth.user.id,
      event_type: "password_changed",
      resource_type: "app_users",
      resource_id: auth.user.id,
      outcome: "ok",
    });
  }

  if (d.full_name !== undefined) {
    await auth.db.updateUser(auth.user.id, { full_name: d.full_name || null });
  }

  const preferences = await auth.db.upsertPreferences(auth.user.id, {
    ...(d.retention_days !== undefined ? { retention_days: d.retention_days } : {}),
    ...(d.minimize_exports !== undefined ? { minimize_exports: d.minimize_exports } : {}),
    ...(d.allow_document_ai !== undefined ? { allow_document_ai: d.allow_document_ai } : {}),
  });

  const freshUser = await auth.db.getUserById(auth.user.id);
  return privateJson({
    user: freshUser ? toPublicUser(freshUser) : auth.user,
    preferences,
  });
}

export async function DELETE(request: Request) {
  const auth = await requireApiAuth(request, { requireVerified: false });
  if (!auth.ok) return auth.response;

  let body: { confirm_email?: string } = {};
  try {
    body = await request.json();
  } catch {
    return privateJson({ error: "Confirmation payload required" }, 400);
  }

  if ((body.confirm_email ?? "").trim().toLowerCase() !== auth.user.email.toLowerCase()) {
    return privateJson({ error: "Type your exact email address to confirm permanent deletion." }, 400);
  }

  const res = await auth.db.deleteAccountCascade(auth.user.id);
  const storage = getObjectStorage();
  for (const p of res.storagePaths) {
    await storage.deleteObject(p).catch(() => undefined);
  }
  await clearSessionCookie();
  return privateJson({ deleted: res.deleted, deleted_objects: res.storagePaths.length });
}
