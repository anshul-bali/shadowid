import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { computeExposureHistoryDiff } from "@/lib/history";
import { isDisallowedIp, validateSafePublicHttpsUrl } from "@/lib/providers/osint";
import { redactSensitive } from "@/lib/security/redact";
import { EncryptedLocalStorageAdapter } from "@/lib/storage";
import { validateUploadedDocument } from "@/lib/storage/validate";

describe("Security gates: SSRF, upload signatures, encryption, redaction, history & migration", () => {
  it("blocks private, loopback, metadata, and non-allowlisted URLs", async () => {
    expect(isDisallowedIp("127.0.0.1")).toBe(true);
    expect(isDisallowedIp("169.254.169.254")).toBe(true);
    expect(isDisallowedIp("10.10.0.5")).toBe(true);
    expect(isDisallowedIp("172.16.0.1")).toBe(true);
    expect(isDisallowedIp("192.168.1.10")).toBe(true);
    expect(isDisallowedIp("::1")).toBe(true);
    expect(isDisallowedIp("fe80::1")).toBe(true);
    expect(isDisallowedIp("::ffff:127.0.0.1")).toBe(true);
    expect(isDisallowedIp("140.82.121.4")).toBe(false);

    expect(await validateSafePublicHttpsUrl("http://github.com/octocat")).toBeNull();
    expect(await validateSafePublicHttpsUrl("https://127.0.0.1/admin")).toBeNull();
    expect(await validateSafePublicHttpsUrl("https://evil.example/profile")).toBeNull();
    expect(await validateSafePublicHttpsUrl("https://user:pass@github.com/octocat")).toBeNull();
    expect(await validateSafePublicHttpsUrl("https://github.com:8443/octocat")).toBeNull();
  });

  it("validates magic-byte signatures and encrypts private files at rest", async () => {
    const fakePng = new TextEncoder().encode("<script>alert(1)</script>");
    expect(validateUploadedDocument(fakePng, "image/png").ok).toBe(false);

    const realPdf = new TextEncoder().encode("%PDF-1.7\n1 0 obj\n<<>>\nendobj");
    expect(validateUploadedDocument(realPdf, "image/png").ok).toBe(false);
    const validPdf = validateUploadedDocument(realPdf, "application/pdf");
    expect(validPdf.ok).toBe(true);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "shadowid-enc-"));
    process.env.STORAGE_LOCAL_DIR = tmpDir;
    process.env.DOCUMENT_ENCRYPTION_KEY = "test-encryption-key-32-bytes-minimum";
    try {
      const adapter = new EncryptedLocalStorageAdapter();
      await adapter.putObject("user-1/doc.pdf", realPdf);
      const rawDisk = fs.readFileSync(path.join(tmpDir, "user-1", "doc.pdf.enc"));
      expect(rawDisk.includes(Buffer.from("%PDF-1.7"))).toBe(false); // encrypted at rest
      const decrypted = await adapter.getObject("user-1/doc.pdf");
      expect(Buffer.from(decrypted).toString()).toContain("%PDF-1.7");
      await expect(adapter.putObject("../escape.pdf", realPdf)).rejects.toThrow(/Invalid storage/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("redacts sensitive credentials and computes exposure history diffs accurately", () => {
    const syntheticKey = ["AIza", "SyntheticTestKey123456789012345"].join("");
    const redacted = redactSensitive(`Failed with ${syntheticKey} token=shw_secret123456789012345`);
    expect(redacted).not.toContain("AIza");
    expect(redacted).not.toContain("shw_secret");

    const diff = computeExposureHistoryDiff(
      [
        {
          id: "s2",
          user_id: "u1",
          subject_name: "Alex",
          handles: [],
          profile_links: [],
          context: null,
          authority_basis: "self_identity",
          status: "completed",
          stage: "done",
          stage_detail: null,
          error: null,
          shadow_score: 20,
          cancelled_at: null,
          created_at: "2026-12-02T00:00:00Z",
          updated_at: "2026-12-02T00:00:00Z",
        },
        {
          id: "s1",
          user_id: "u1",
          subject_name: "Alex",
          handles: [],
          profile_links: [],
          context: null,
          authority_basis: "self_identity",
          status: "completed",
          stage: "done",
          stage_detail: null,
          error: null,
          shadow_score: 10,
          cancelled_at: null,
          created_at: "2026-12-01T00:00:00Z",
          updated_at: "2026-12-01T00:00:00Z",
        },
      ],
      [
        {
          id: "e1",
          scan_id: "s1",
          url: "https://old.example/a",
          title: "Old",
          excerpt: null,
          source_type: "web",
          query: null,
          relevance: 0.5,
          retrieved_at: "2026-12-01T00:00:00Z",
          match_status: "possible",
          match_quotes: [],
          match_conflicting: [],
          match_notes: null,
          match_similarity: null,
          match_reviewed_by: "agent",
          match_reviewed_at: null,
          resolution_status: "open",
        },
        {
          id: "e2",
          scan_id: "s2",
          url: "https://new.example/b",
          title: "New",
          excerpt: null,
          source_type: "web",
          query: null,
          relevance: 0.8,
          retrieved_at: "2026-12-02T00:00:00Z",
          match_status: "confirmed",
          match_quotes: [],
          match_conflicting: [],
          match_notes: null,
          match_similarity: null,
          match_reviewed_by: "agent",
          match_reviewed_at: null,
          resolution_status: "open",
        },
      ]
    );
    expect(diff.items.find((i) => i.url === "https://new.example/b")?.category).toBe("newly_observed");
    expect(diff.items.find((i) => i.url === "https://old.example/a")?.category).toBe("not_retrieved");
  });

  it("validates synthetic Supabase->Oracle migration bundle in dry-run mode", () => {
    const tmpFile = path.join(os.tmpdir(), `shadowid-mig-${Date.now()}.json`);
    fs.writeFileSync(
      tmpFile,
      JSON.stringify({
        users: [{ id: "u1", email: "demo@example.com", created_at: "2026-12-01T00:00:00Z" }],
        scans: [{ id: "s1", user_id: "u1", subject_name: "Demo", status: "completed", stage: "done", created_at: "2026-12-01T00:00:00Z" }],
        consents: [{ id: "c1", user_id: "u1", scan_id: "s1", statement: "Consent", granted: true, granted_at: "2026-12-01T00:00:00Z" }],
      })
    );
    try {
      const out = execFileSync(
        process.execPath,
        ["scripts/migrate-from-supabase.mjs", "--dry-run", "--source-file", tmpFile],
        { encoding: "utf8" }
      );
      expect(out).toContain("Ownership, referential, and checksum validation: PASS");
      expect(out).toContain("[DRY-RUN] No rows written to Oracle.");
    } finally {
      fs.unlinkSync(tmpFile);
    }
  });
});
