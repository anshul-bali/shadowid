import { privateJson, requireApiAuth } from "@/lib/api-guard";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = await requireApiAuth(request, { requireVerified: false });
  if (!auth.ok) return auth.response;

  const consent = await auth.db.withdrawConsent(auth.user.id, id);
  if (!consent) return privateJson({ error: "Consent record not found" }, 404);

  await auth.db.recordAuditEvent({
    user_id: auth.user.id,
    event_type: "consent_withdrawn",
    resource_type: "consents",
    resource_id: id,
    outcome: "ok",
  });

  return privateJson({ consent });
}
