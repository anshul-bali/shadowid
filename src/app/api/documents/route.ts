import crypto from "node:crypto";
import { privateJson, requireApiAuth } from "@/lib/api-guard";
import { DOCUMENT_CONSENT_STATEMENT } from "@/lib/consent";
import { getObjectStorage, PayloadTooLargeForBackendError } from "@/lib/storage";
import { MAX_USER_STORAGE_BYTES, validateUploadedDocument } from "@/lib/storage/validate";

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const scanId = new URL(request.url).searchParams.get("scan_id");
  const documents = await auth.db.listDocuments(auth.user.id, scanId);
  return privateJson({ documents });
}

export async function POST(request: Request) {
  const auth = await requireApiAuth(request, {
    requireVerified: true,
    rateBucket: "docs:upload",
    maxRequests: 15,
    windowMs: 60 * 60_000,
  });
  if (!auth.ok) return auth.response;

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const scanId = (form?.get("scan_id") as string | null) || null;
  const consentGranted = form?.get("consent_granted") === "true";

  if (!(file instanceof File)) {
    return privateJson({ error: "A file is required" }, 400);
  }

  const hasConsent =
    consentGranted || (await auth.db.hasActiveConsent(auth.user.id, "document_processing"));
  if (!hasConsent) {
    return privateJson(
      { error: "Explicit document-processing consent is required before uploading documents." },
      403
    );
  }

  if (scanId) {
    const scan = await auth.db.getScan(auth.user.id, scanId);
    if (!scan) return privateJson({ error: "Scan not found" }, 404);
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const validation = validateUploadedDocument(bytes, file.type);
  if (!validation.ok) {
    return privateJson({ error: validation.error }, 400);
  }

  const existingDocs = await auth.db.listDocuments(auth.user.id);
  const totalBytes = existingDocs.reduce((sum, d) => sum + d.file_size, 0);
  if (totalBytes + bytes.byteLength > MAX_USER_STORAGE_BYTES) {
    return privateJson(
      { error: "Personal document storage quota (50 MB) exceeded. Delete older documents first." },
      413
    );
  }

  if (consentGranted) {
    await auth.db.recordConsent({
      user_id: auth.user.id,
      scan_id: scanId,
      consent_type: "document_processing",
      authority_basis: "self_identity",
      statement: DOCUMENT_CONSENT_STATEMENT,
      granted: true,
    });
  }

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80) || "document";
  const storagePath = `${auth.user.id}/${crypto.randomUUID()}-${safeName}`;
  const storage = getObjectStorage();

  try {
    await storage.putObject(storagePath, bytes, file.type);
  } catch (err) {
    const status = err instanceof PayloadTooLargeForBackendError ? 413 : 500;
    return privateJson(
      { error: `Storage upload failed: ${err instanceof Error ? err.message : "unknown error"}` },
      status
    );
  }

  try {
    const doc = await auth.db.createDocument(auth.user.id, {
      scan_id: scanId,
      storage_path: storagePath,
      sha256: validation.sha256,
      original_filename: file.name.slice(0, 200),
      mime_type: file.type,
      file_size: bytes.byteLength,
    });
    await auth.db.recordAuditEvent({
      user_id: auth.user.id,
      event_type: "document_uploaded",
      resource_type: "documents",
      resource_id: doc.id,
      outcome: "ok",
    });
    return privateJson({ document: doc }, 201);
  } catch (err) {
    await storage.deleteObject(storagePath).catch(() => undefined);
    return privateJson(
      { error: err instanceof Error ? err.message : "Failed to save document metadata" },
      500
    );
  }
}
