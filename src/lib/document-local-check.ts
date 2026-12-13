export interface LocalPrivacyFinding {
  kind: "email" | "phone" | "ssn_like" | "metadata" | "filesize";
  severity: "low" | "medium" | "high";
  summary: string;
  suggestion: string;
}

export interface LocalDocumentScanResult {
  filename: string;
  sizeBytes: number;
  mimeType: string;
  findings: LocalPrivacyFinding[];
  previewRedactedSnippet: string | null;
}

function maskMatches(text: string): string {
  return text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[REDACTED_EMAIL]")
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, "[REDACTED_GOV_ID]")
    .replace(/\b(?:\+?\d{1,3}[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4})\b/g, "[REDACTED_PHONE]");
}

/**
 * Runs 100% locally in the user's browser before any bytes leave the device.
 * Detects EXIF/APP1 metadata markers in images and basic PII patterns in readable text/PDF bytes.
 */
export async function inspectDocumentLocally(file: File): Promise<LocalDocumentScanResult> {
  const buf = new Uint8Array(await file.slice(0, 512 * 1024).arrayBuffer());
  const findings: LocalPrivacyFinding[] = [];

  if (file.size > 10 * 1024 * 1024) {
    findings.push({
      kind: "filesize",
      severity: "high",
      summary: "File exceeds the 10 MB upload limit.",
      suggestion: "Compress or crop the file before uploading.",
    });
  }

  // Check JPEG EXIF APP1 marker (FF E1) or PNG tEXt/eXIf chunks
  if (file.type === "image/jpeg") {
    for (let i = 0; i < Math.min(buf.length - 1, 65_536); i++) {
      if (buf[i] === 0xff && buf[i + 1] === 0xe1) {
        findings.push({
          kind: "metadata",
          severity: "medium",
          summary: "JPEG contains EXIF/APP1 metadata header (may include camera model, timestamps, or GPS).",
          suggestion: "Strip EXIF metadata locally before sharing externally.",
        });
        break;
      }
    }
  } else if (file.type === "image/png") {
    const ascii = new TextDecoder("latin1").decode(buf.subarray(0, 65_536));
    if (ascii.includes("eXIf") || ascii.includes("tEXt") || ascii.includes("iTXt")) {
      findings.push({
        kind: "metadata",
        severity: "low",
        summary: "PNG contains embedded text or EXIF chunks.",
        suggestion: "Review or re-export without metadata chunks if sharing publicly.",
      });
    }
  }

  // Extract printable ASCII strings for local PII pattern warning
  let snippet: string | null = null;
  if (file.type === "application/pdf" || file.type.startsWith("text/")) {
    const decoded = new TextDecoder("latin1").decode(buf);
    const printable = decoded.replace(/[^\x20-\x7E\n]/g, " ").replace(/\s+/g, " ").trim();
    if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(printable)) {
      findings.push({
        kind: "email",
        severity: "medium",
        summary: "Visible email address pattern detected locally.",
        suggestion: "Mask email addresses unless required for your own review.",
      });
    }
    if (/\b\d{3}-\d{2}-\d{4}\b/.test(printable)) {
      findings.push({
        kind: "ssn_like",
        severity: "high",
        summary: "Government-ID-like numeric pattern (XXX-XX-XXXX) detected locally.",
        suggestion: "Redact sensitive ID numbers before storing or sending to external AI.",
      });
    }
    if (/\b(?:\+?\d{1,3}[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4})\b/.test(printable)) {
      findings.push({
        kind: "phone",
        severity: "medium",
        summary: "Phone number pattern detected locally.",
        suggestion: "Consider masking phone numbers before external processing.",
      });
    }
    if (printable.length > 0) {
      snippet = maskMatches(printable.slice(0, 260));
    }
  }

  return {
    filename: file.name,
    sizeBytes: file.size,
    mimeType: file.type,
    findings,
    previewRedactedSnippet: snippet,
  };
}
