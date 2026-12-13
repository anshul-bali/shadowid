import crypto from "node:crypto";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const MAX_USER_STORAGE_BYTES = 50 * 1024 * 1024;
export const ALLOWED_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/pdf",
]);

export interface FileValidationResult {
  ok: boolean;
  detectedMime: string | null;
  sha256: string;
  error?: string;
}

function detectMagicMime(bytes: Uint8Array): string | null {
  if (bytes.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  // PDF: %PDF-
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d) {
    return "application/pdf";
  }
  return null;
}

export function validateUploadedDocument(bytes: Uint8Array, declaredMime: string): FileValidationResult {
  const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");

  if (bytes.byteLength === 0) {
    return { ok: false, detectedMime: null, sha256, error: "File is empty" };
  }
  if (bytes.byteLength > MAX_UPLOAD_BYTES) {
    return { ok: false, detectedMime: null, sha256, error: "File exceeds the 10 MB limit" };
  }
  if (!ALLOWED_MIME_TYPES.has(declaredMime)) {
    return {
      ok: false,
      detectedMime: null,
      sha256,
      error: `Unsupported file type ${declaredMime}. Allowed: PNG, JPEG, WebP, PDF.`,
    };
  }

  const detectedMime = detectMagicMime(bytes);
  if (!detectedMime) {
    return {
      ok: false,
      detectedMime: null,
      sha256,
      error: "File signature did not match any permitted document format (PNG, JPEG, WebP, PDF).",
    };
  }
  if (detectedMime !== declaredMime) {
    return {
      ok: false,
      detectedMime,
      sha256,
      error: `File signature (${detectedMime}) does not match declared MIME type (${declaredMime}).`,
    };
  }

  return { ok: true, detectedMime, sha256 };
}
