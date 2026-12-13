import { privateJson, requireApiAuth } from "@/lib/api-guard";
import { PRIVATE_NO_STORE_HEADERS } from "@/lib/security/redact";
import { getObjectStorage } from "@/lib/storage";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const doc = await auth.db.getDocument(auth.user.id, id);
  if (!doc) return privateJson({ error: "Document not found" }, 404);

  try {
    const bytes = await getObjectStorage().getObject(doc.storage_path);
    const safeFilename = doc.original_filename.replace(/[^a-zA-Z0-9._-]/g, "_");
    return new Response(Buffer.from(bytes), {
      status: 200,
      headers: {
        "Content-Type": doc.mime_type,
        "Content-Length": String(bytes.byteLength),
        "Content-Disposition": `attachment; filename="${safeFilename}"`,
        "X-Content-Type-Options": "nosniff",
        ...PRIVATE_NO_STORE_HEADERS,
      },
    });
  } catch {
    return privateJson({ error: "Document object unavailable" }, 404);
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const res = await auth.db.deleteDocument(auth.user.id, id);
  if (!res.deleted) return privateJson({ error: "Document not found" }, 404);

  if (res.storage_path) {
    await getObjectStorage().deleteObject(res.storage_path).catch(() => undefined);
  }

  await auth.db.recordAuditEvent({
    user_id: auth.user.id,
    event_type: "document_deleted",
    resource_type: "documents",
    resource_id: id,
    outcome: "ok",
  });

  return privateJson({ ok: true });
}
