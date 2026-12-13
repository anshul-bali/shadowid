import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runSingleQueueStage } from "@/lib/agents/pipeline";
import { runWithCloudflareEnv, type ScanStageMessage } from "@/lib/cf-env";
import { D1DataStore } from "@/lib/db/d1";
import { checkRateLimitAsync } from "@/lib/security/rate-limit";
import {
  D1EncryptedStorageAdapter,
  MAX_D1_BLOB_BYTES,
  PayloadTooLargeForBackendError,
} from "@/lib/storage";

vi.mock("@/lib/providers/osint", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/providers/osint")>();
  return {
    ...actual,
    collectAuxOsint: vi.fn(async () => ({
      hits: [
        {
          url: "https://github.com/offline-subject",
          title: "Test Offline Subject · GitHub",
          excerpt: "GitHub profile for Test Offline Subject.",
          source_type: "github",
          query: "Test Offline Subject",
          relevance: 0.9,
        },
      ],
      log: [{ source: "github", query: "Test Offline Subject", result_count: 1, outcome: "ok" as const, duration_ms: 15, detail: null }],
    })),
  };
});

vi.mock("@/lib/providers/google-ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/providers/google-ai")>();
  return {
    ...actual,
    generateJson: vi.fn(async (_sys: string, userPrompt: string) => {
      if (userPrompt.includes('"classifications"')) {
        return { classifications: [], connections: [], impersonation: [] };
      }
      return { findings: [] };
    }),
  };
});

vi.mock("@/lib/providers/explain", () => ({
  explainJson: vi.fn(async () => ({
    summary: "Offline queue stage summary.",
    narrative: "All four Queue stages executed sequentially.",
    recommended_actions: [{ title: "Review findings", detail: "Verify saved evidence.", priority: "low" }],
  })),
}));

/**
 * Lightweight SQLite-backed D1Database test harness executing the exact D1 migration SQL
 * (`migrations/0001_initial.sql`, `migrations/0002_auth_jobs_remediation.sql`).
 */
function createSqliteD1Shim(): { db: D1Database; close: () => void } {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON;");

  const m1 = fs.readFileSync(path.resolve(process.cwd(), "migrations/0001_initial.sql"), "utf8");
  const m2 = fs.readFileSync(path.resolve(process.cwd(), "migrations/0002_auth_jobs_remediation.sql"), "utf8");
  sqlite.exec(m1);
  sqlite.exec(m2);

  function toBindArgs(values: unknown[]) {
    return values.map((v) => {
      if (v === undefined) return null;
      if (typeof v === "boolean") return v ? 1 : 0;
      return v as string | number | bigint | Uint8Array | null;
    });
  }

  function makeStmt(query: string, bound: unknown[] = []): D1PreparedStatement {
    return {
      bind(...values: unknown[]) {
        return makeStmt(query, values);
      },
      async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
        const stmt = sqlite.prepare(query);
        const row = stmt.get(...toBindArgs(bound)) as Record<string, unknown> | undefined;
        if (!row) return null;
        if (colName) return (row[colName] as T) ?? null;
        return row as T;
      },
      async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        const stmt = sqlite.prepare(query);
        const info = stmt.run(...toBindArgs(bound));
        return {
          success: true,
          results: [],
          meta: {
            changes: Number(info.changes ?? 0),
            last_row_id: Number(info.lastInsertRowid ?? 0),
          },
        };
      },
      async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        const stmt = sqlite.prepare(query);
        const rows = stmt.all(...toBindArgs(bound)) as T[];
        return {
          success: true,
          results: rows,
          meta: { changes: 0 },
        };
      },
    };
  }

  const d1: D1Database = {
    prepare(query: string) {
      return makeStmt(query);
    },
    async batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
      sqlite.exec("BEGIN");
      try {
        const out: D1Result<T>[] = [];
        for (const s of statements) {
          out.push(await s.run<T>());
        }
        sqlite.exec("COMMIT");
        return out;
      } catch (err) {
        sqlite.exec("ROLLBACK");
        throw err;
      }
    },
  };

  return { db: d1, close: () => sqlite.close() };
}

describe("Cloudflare Free D1 repository, encrypted D1 blobs, rate limiter & stage Queue runner", () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  it("executes full D1DataStore lifecycle including isolation, consent withdrawal fencing, and export/deletion", async () => {
    const { db, close } = createSqliteD1Shim();
    cleanups.push(close);
    const store = new D1DataStore(db);

    const ping = await store.ping();
    expect(ping.ok).toBe(true);
    expect(ping.backend).toBe("d1");

    const alice = await store.createUser({
      email: "alice-d1@example.com",
      full_name: "Alice D1",
      password_hash: "pbkdf2_sha256$100000$salt$hash",
      email_verified_at: new Date().toISOString(),
    });
    const bob = await store.createUser({
      email: "bob-d1@example.com",
      full_name: "Bob D1",
      password_hash: "pbkdf2_sha256$100000$salt$hash",
      email_verified_at: new Date().toISOString(),
    });

    const { scan, consent, job } = await store.createScanWithConsentAndJob({
      user_id: alice.id,
      subject_name: "Alice D1",
      handles: ["aliced1"],
      profile_links: [],
      context: null,
      authority_basis: "self_identity",
      consent_statement: "Self identity scan consent",
    });

    // Cross-user isolation checks
    expect(await store.getScan(bob.id, scan.id)).toBeNull();
    expect(await store.deleteScan(bob.id, scan.id)).toBe(false);

    // Queue lease acquisition & stage update
    const leased = await store.acquireQueueStageLease(job.id, scan.id, alice.id, "cf-queue-test", 90);
    expect(leased).not.toBeNull();
    const token = leased!.job.lease_token!;
    expect(await store.isJobFenced(job.id, token)).toBe(false);

    const saved = await store.saveEvidenceAndSearchLogFenced(
      scan.id,
      alice.id,
      job.id,
      token,
      [
        {
          url: "https://github.com/aliced1",
          title: "Alice D1 GitHub",
          excerpt: "Alice D1 builds privacy tools as aliced1.",
          source_type: "github",
          query: "aliced1",
          relevance: 0.9,
          retrieved_at: new Date().toISOString(),
        },
      ],
      [{ source: "github", query: "aliced1", result_count: 1, outcome: "ok", duration_ms: 42, detail: null }]
    );
    expect(saved).toBe(true);

    // Withdrawing consent fences running job and cancels active scan immediately
    const withdrawn = await store.withdrawConsent(alice.id, consent.id);
    expect(withdrawn?.withdrawn_at).toBeTruthy();
    expect(await store.isJobFenced(job.id, token)).toBe(true);
    const afterWithdraw = await store.getScan(alice.id, scan.id);
    expect(afterWithdraw?.scan.status).toBe("cancelled");

    // Export and delete cascade cleanly
    const bundle = await store.exportUserData(alice.id);
    expect(bundle?.scans.length).toBe(1);
    expect(bundle?.evidence.length).toBe(1);
    expect((await store.deleteAccountCascade(alice.id)).deleted).toBe(true);
    expect(await store.getUserById(alice.id)).toBeNull();
  });

  it("encrypts and retrieves D1 document blobs and enforces the 1.25 MB D1 ceiling", async () => {
    const { db, close } = createSqliteD1Shim();
    cleanups.push(close);
    process.env.DOCUMENT_ENCRYPTION_KEY = "cf-free-test-encryption-key-material";

    const store = new D1DataStore(db);
    const alice = await store.createUser({
      email: "blob-user@example.com",
      full_name: null,
      password_hash: null,
      email_verified_at: new Date().toISOString(),
    });
    const storage = new D1EncryptedStorageAdapter(db);
    const key = `${alice.id}/sample.pdf`;
    const sample = new TextEncoder().encode("%PDF-1.7\nConfidential user upload");

    await storage.putObject(key, sample);
    const rawRow = await db
      .prepare(`SELECT ciphertext, iv, byte_length FROM document_blobs WHERE storage_key = ?`)
      .bind(key)
      .first<{ ciphertext: Uint8Array; iv: string; byte_length: number }>();
    expect(rawRow).not.toBeNull();
    expect(rawRow!.byte_length).toBe(sample.byteLength);
    expect(Buffer.from(rawRow!.ciphertext).toString()).not.toContain("Confidential user upload");

    const decrypted = await storage.getObject(key);
    expect(Buffer.from(decrypted).toString()).toContain("Confidential user upload");

    const oversized = new Uint8Array(MAX_D1_BLOB_BYTES + 1);
    await expect(storage.putObject(`${alice.id}/huge.pdf`, oversized)).rejects.toThrow(
      PayloadTooLargeForBackendError
    );

    // Cascade deletion on app_users also deletes document_blobs
    await store.deleteAccountCascade(alice.id);
    await expect(storage.getObject(key)).rejects.toThrow(/not found/i);
  });

  it("enforces D1-backed sliding-window rate limits across isolates", async () => {
    const { db, close } = createSqliteD1Shim();
    cleanups.push(close);

    await runWithCloudflareEnv({ DB: db }, async () => {
      const baseNow = 1_700_000_000_000;
      const r1 = await checkRateLimitAsync("auth:signin:192.0.2.0/24", 2, 60_000, baseNow);
      const r2 = await checkRateLimitAsync("auth:signin:192.0.2.0/24", 2, 60_000, baseNow + 100);
      const r3 = await checkRateLimitAsync("auth:signin:192.0.2.0/24", 2, 60_000, baseNow + 200);
      expect(r1.allowed).toBe(true);
      expect(r2.allowed).toBe(true);
      expect(r3.allowed).toBe(false);
      expect(r3.retryAfterSeconds).toBeGreaterThan(0);

      // After window expires, requests are allowed again
      const r4 = await checkRateLimitAsync("auth:signin:192.0.2.0/24", 2, 60_000, baseNow + 61_000);
      expect(r4.allowed).toBe(true);
    });
  });

  it("executes a scan across chunked Queue stages (collecting -> researching -> matching -> reporting)", async () => {
    const { db, close } = createSqliteD1Shim();
    cleanups.push(close);
    const store = new D1DataStore(db);

    const user = await store.createUser({
      email: "queue-user@example.com",
      full_name: null,
      password_hash: null,
      email_verified_at: new Date().toISOString(),
    });
    const { scan, job } = await store.createScanWithConsentAndJob({
      user_id: user.id,
      subject_name: "Test Offline Subject",
      handles: [],
      profile_links: [],
      context: null,
      authority_basis: "self_identity",
      consent_statement: "Authorized self scan",
    });

    const queuedMessages: ScanStageMessage[] = [];
    const mockQueue: Queue<ScanStageMessage> = {
      async send(msg) {
        queuedMessages.push(msg);
      },
    };

    // Disable external network providers so stageCollect completes deterministically offline
    const origTavily = process.env.TAVILY_API_KEY;
    delete process.env.TAVILY_API_KEY;
    try {
      const r1 = await runSingleQueueStage(
        store,
        { type: "run_stage", scanId: scan.id, userId: user.id, jobId: job.id, stage: "collecting" },
        mockQueue,
        "test-q-1"
      );
      expect(r1.outcome).toBe("enqueued_next");
      expect(queuedMessages.at(-1)?.stage).toBe("researching");

      const r2 = await runSingleQueueStage(store, queuedMessages.at(-1)!, mockQueue, "test-q-2");
      expect(r2.outcome).toBe("enqueued_next");
      expect(queuedMessages.at(-1)?.stage).toBe("matching");

      const r3 = await runSingleQueueStage(store, queuedMessages.at(-1)!, mockQueue, "test-q-3");
      expect(r3.outcome).toBe("enqueued_next");
      expect(queuedMessages.at(-1)?.stage).toBe("reporting");

      const r4 = await runSingleQueueStage(store, queuedMessages.at(-1)!, mockQueue, "test-q-4");
      expect(r4.outcome).toBe("completed");

      const finalScan = await store.getScan(user.id, scan.id);
      expect(finalScan?.scan.status).toBe("completed");
      expect(finalScan?.reportId).toBeTruthy();
    // Stage fallback test: when no AI keys exist and provider throws "not configured", scan completes conservatively
    const savedAiEnv = {
      GOOGLE_AI_API_KEY: process.env.GOOGLE_AI_API_KEY,
      DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY,
      OPENAI_API_KEY: process.env.OPENAI_API_KEY,
      GROQ_API_KEY: process.env.GROQ_API_KEY,
    };
    delete process.env.GOOGLE_AI_API_KEY;
    delete process.env.DEEPSEEK_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.GROQ_API_KEY;
    try {
      const googleAiMod = await import("@/lib/providers/google-ai");
      vi.spyOn(googleAiMod, "generateJson").mockRejectedValue(
        new Error("Google AI API key is not configured on the server")
      );
      const { scan: fallbackScan, job: fallbackJob } = await store.createScanWithConsentAndJob({
        user_id: user.id,
        subject_name: "Fallback Offline Subject",
        handles: [],
        profile_links: [],
        context: null,
        authority_basis: "self_identity",
        consent_statement: "Authorized self scan",
      });
      const fallbackMsgs: ScanStageMessage[] = [];
      const fallbackQueue: Queue<ScanStageMessage> = {
        async send(msg) {
          fallbackMsgs.push(msg);
        },
      };
      const f1 = await runSingleQueueStage(
        store,
        { type: "run_stage", scanId: fallbackScan.id, userId: user.id, jobId: fallbackJob.id, stage: "collecting" },
        fallbackQueue,
        "test-q-fb-1"
      );
      expect(f1.outcome).toBe("enqueued_next");
      const f2 = await runSingleQueueStage(store, fallbackMsgs.at(-1)!, fallbackQueue, "test-q-fb-2");
      expect(f2.outcome).toBe("enqueued_next");
      const f3 = await runSingleQueueStage(store, fallbackMsgs.at(-1)!, fallbackQueue, "test-q-fb-3");
      expect(f3.outcome).toBe("enqueued_next");
      const f4 = await runSingleQueueStage(store, fallbackMsgs.at(-1)!, fallbackQueue, "test-q-fb-4");
      expect(f4.outcome).toBe("completed");
      const completedFallback = await store.getScan(user.id, fallbackScan.id);
      expect(completedFallback?.scan.status).toBe("completed");
      const fbEvidence = await store.getEvidenceForScan(user.id, fallbackScan.id);
      expect(fbEvidence.length).toBeGreaterThan(0);
      expect(fbEvidence.every((ev) => ev.match_status === "possible")).toBe(true);
    } finally {
      for (const [k, v] of Object.entries(savedAiEnv)) {
        if (v !== undefined) process.env[k] = v;
        else delete process.env[k];
      }
    }
    } finally {
      if (origTavily) process.env.TAVILY_API_KEY = origTavily;
    }
  });
});
