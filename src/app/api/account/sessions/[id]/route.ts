import { privateJson, requireApiAuth } from "@/lib/api-guard";

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = await requireApiAuth(request, { requireVerified: false });
  if (!auth.ok) return auth.response;

  if (id === "others") {
    const count = await auth.db.revokeAllUserSessions(auth.user.id, auth.sessionId);
    return privateJson({ revoked: count });
  }

  const ok = await auth.db.revokeSession(auth.user.id, id);
  if (!ok) return privateJson({ error: "Session not found" }, 404);
  return privateJson({ ok: true });
}
