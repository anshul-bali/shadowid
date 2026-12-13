import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashPassword } from "@/lib/auth/password";
import { hashToken } from "@/lib/auth/tokens";
import { MemoryTestStore } from "@/lib/db/memory-test";
import { setDataStoreForTesting } from "@/lib/db";
import { TestMemoryStorageAdapter, setObjectStorageForTesting } from "@/lib/storage";
import { resetRateLimitsForTesting } from "@/lib/security/rate-limit";

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => undefined,
    set: () => undefined,
  }),
}));

import { POST as createScanPost, GET as listScansGet } from "@/app/api/scans/route";
import { GET as getScanGet, DELETE as deleteScanDelete, POST as scanActionPost } from "@/app/api/scans/[id]/route";
import { PATCH as patchEvidence } from "@/app/api/evidence/[id]/route";
import { GET as getReportGet } from "@/app/api/reports/[id]/route";
import { POST as uploadDocPost } from "@/app/api/documents/route";
import { GET as downloadDocGet, DELETE as deleteDocDelete } from "@/app/api/documents/[id]/route";
import { POST as analyzeDocPost } from "@/app/api/documents/[id]/analyze/route";
import { POST as withdrawConsentPost } from "@/app/api/account/consents/[id]/withdraw/route";
import { GET as exportAccountGet } from "@/app/api/account/export/route";
import { DELETE as deleteAccountDelete } from "@/app/api/account/route";
import { PATCH as patchTask, DELETE as deleteTask } from "@/app/api/remediation/[id]/route";

function authReq(url: string, cookie: string, method = "GET", body?: unknown) {
  return new Request(url, {
    method,
    headers: {
      cookie: `shadowid_session=${cookie}`,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

async function seedVerifiedUser(store: MemoryTestStore, email: string) {
  const user = await store.createUser({
    email,
    full_name: email.split("@")[0],
    password_hash: await hashPassword("Password123!"),
    email_verified_at: new Date().toISOString(),
  });
  const rawToken = `shw_${email.replace(/[^a-z0-9]/gi, "")}_${crypto.randomUUID()}`;
  await store.createSession({
    id: crypto.randomUUID(),
    user_id: user.id,
    token_hash: hashToken(rawToken),
    user_agent_label: "Vitest",
    ip_prefix: "127.0.0.0/24",
    expires_at: new Date(Date.now() + 3600_000).toISOString(),
  });
  return { user, cookie: rawToken };
}

const VALID_PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]);

describe("Two-account isolation (IDOR/BOLA), consent enforcement, export & deletion", () => {
  let store: MemoryTestStore;
  let storage: TestMemoryStorageAdapter;

  beforeEach(() => {
    store = new MemoryTestStore();
    storage = new TestMemoryStorageAdapter();
    setDataStoreForTesting(store);
    setObjectStorageForTesting(storage);
    resetRateLimitsForTesting();
  });

  it("blocks scans without consent or authority attestation", async () => {
    const alice = await seedVerifiedUser(store, "alice@example.com");

    const noConsent = await createScanPost(
      authReq("http://localhost/api/scans", alice.cookie, "POST", {
        subject_name: "Alice",
        authority_basis: "self_identity",
        authority_attestation: true,
        consent_granted: false,
      })
    );
    expect(noConsent.status).toBe(403);

    const noAuthority = await createScanPost(
      authReq("http://localhost/api/scans", alice.cookie, "POST", {
        subject_name: "Alice",
        authority_basis: "self_identity",
        authority_attestation: false,
        consent_granted: true,
      })
    );
    expect(noAuthority.status).toBe(400);
  });

  it("enforces strict cross-user isolation across scans, evidence, reports, documents, and remediation", async () => {
    const alice = await seedVerifiedUser(store, "alice@example.com");
    const bob = await seedVerifiedUser(store, "bob@example.com");

    // Alice creates a scan + evidence + report + task + document
    const scanRes = await createScanPost(
      authReq("http://localhost/api/scans", alice.cookie, "POST", {
        subject_name: "Alice Example",
        handles: ["alice"],
        authority_basis: "self_identity",
        authority_attestation: true,
        consent_granted: true,
      })
    );
    expect(scanRes.status).toBe(201);
    const { scan } = await scanRes.json();

    const job = await store.claimNextJob("test-worker", 120);
    expect(job).not.toBeNull();
    await store.saveEvidenceAndSearchLogFenced(
      scan.id,
      alice.user.id,
      job!.id,
      job!.lease_token!,
      [
        {
          url: "https://github.com/alice",
          title: "Alice GitHub",
          excerpt: "Alice Example profile",
          source_type: "github",
          query: "alice",
          relevance: 0.9,
          retrieved_at: new Date().toISOString(),
        },
      ],
      []
    );
    const ev = (await store.getEvidenceForScan(alice.user.id, scan.id))[0];
    await store.upsertReportAndCompleteScanFenced(scan.id, alice.user.id, job!.id, job!.lease_token!, {
      shadow_score: 25,
      score_breakdown: {
        exposure: 20,
        connections: 0,
        impersonation: 0,
        documents: 0,
        weights: { exposure: 0.35, connections: 0.2, impersonation: 0.3, documents: 0.15 },
        reviewed_evidence: 1,
      },
      summary: "Private summary",
      narrative: "Private narrative",
      narrative_error: null,
      recommended_actions: [],
      uncertainty_notes: "Test",
    });
    const reportId = (await store.listReports(alice.user.id))[0].id;
    const task = await store.createRemediationTask(alice.user.id, { title: "Alice private task" });

    // Upload document as Alice with separate document consent
    const form = new FormData();
    form.append("file", new File([VALID_PNG_BYTES], "id.png", { type: "image/png" }));
    form.append("consent_granted", "true");
    form.append("scan_id", scan.id);
    const upRes = await uploadDocPost(
      new Request("http://localhost/api/documents", {
        method: "POST",
        headers: { cookie: `shadowid_session=${alice.cookie}` },
        body: form,
      })
    );
    expect(upRes.status).toBe(201);
    const { document: doc } = await upRes.json();

    // Bob cannot see or mutate ANY of Alice's resources!
    expect((await (await listScansGet(authReq("http://localhost/api/scans", bob.cookie))).json()).scans).toHaveLength(0);
    expect((await getScanGet(authReq(`http://localhost/api/scans/${scan.id}`, bob.cookie), { params: Promise.resolve({ id: scan.id }) })).status).toBe(404);
    expect((await deleteScanDelete(authReq(`http://localhost/api/scans/${scan.id}`, bob.cookie, "DELETE"), { params: Promise.resolve({ id: scan.id }) })).status).toBe(404);
    expect((await scanActionPost(authReq(`http://localhost/api/scans/${scan.id}`, bob.cookie, "POST", { action: "cancel" }), { params: Promise.resolve({ id: scan.id }) })).status).toBe(404);
    expect((await patchEvidence(authReq(`http://localhost/api/evidence/${ev.id}`, bob.cookie, "PATCH", { match_status: "confirmed" }), { params: Promise.resolve({ id: ev.id }) })).status).toBe(404);
    expect((await getReportGet(authReq(`http://localhost/api/reports/${reportId}`, bob.cookie), { params: Promise.resolve({ id: reportId }) })).status).toBe(404);
    expect((await downloadDocGet(authReq(`http://localhost/api/documents/${doc.id}`, bob.cookie), { params: Promise.resolve({ id: doc.id }) })).status).toBe(404);
    expect((await deleteDocDelete(authReq(`http://localhost/api/documents/${doc.id}`, bob.cookie, "DELETE"), { params: Promise.resolve({ id: doc.id }) })).status).toBe(404);
    expect((await analyzeDocPost(authReq(`http://localhost/api/documents/${doc.id}/analyze`, bob.cookie, "POST", { allow_external_ai: true }), { params: Promise.resolve({ id: doc.id }) })).status).toBe(404);
    expect((await patchTask(authReq(`http://localhost/api/remediation/${task.id}`, bob.cookie, "PATCH", { status: "done" }), { params: Promise.resolve({ id: task.id }) })).status).toBe(404);
    expect((await deleteTask(authReq(`http://localhost/api/remediation/${task.id}`, bob.cookie, "DELETE"), { params: Promise.resolve({ id: task.id }) })).status).toBe(404);

    // Alice CAN export (minimized by default, never contains password_hash) and delete her account cleanly
    const expRes = await exportAccountGet(authReq("http://localhost/api/account/export?minimize=1", alice.cookie));
    expect(expRes.status).toBe(200);
    const expJson = await expRes.json();
    expect(expJson.user.password_hash).toBeUndefined();
    expect(expJson.scans).toHaveLength(1);
    expect(expJson.evidence[0].excerpt).toContain("[minimized]");

    // Alice's document exists in storage before deletion and is purged upon account deletion
    expect(storage.has(doc.storage_path)).toBe(true);
    const delAcc = await deleteAccountDelete(
      authReq("http://localhost/api/account", alice.cookie, "DELETE", { confirm_email: "alice@example.com" })
    );
    expect(delAcc.status).toBe(200);
    expect(storage.has(doc.storage_path)).toBe(false);
    expect(await store.getUserById(alice.user.id)).toBeNull();
  });

  it("withdraws consent, fences active jobs, and blocks retry", async () => {
    const alice = await seedVerifiedUser(store, "withdraw@example.com");
    const created = await store.createScanWithConsentAndJob({
      user_id: alice.user.id,
      subject_name: "Alice Withdraw",
      handles: [],
      profile_links: [],
      context: null,
      authority_basis: "self_identity",
      consent_statement: "Consent text",
    });

    const job = await store.claimNextJob("worker-1", 120);
    expect(job).not.toBeNull();
    expect(await store.isJobFenced(job!.id, job!.lease_token!)).toBe(false);

    const wRes = await withdrawConsentPost(
      authReq(`http://localhost/api/account/consents/${created.consent.id}/withdraw`, alice.cookie, "POST"),
      { params: Promise.resolve({ id: created.consent.id }) }
    );
    expect(wRes.status).toBe(200);

    // Worker lease is now fenced and cannot write!
    expect(await store.isJobFenced(job!.id, job!.lease_token!)).toBe(true);
    const fencedWrite = await store.updateScanStageFenced(
      created.scan.id,
      alice.user.id,
      job!.id,
      job!.lease_token!,
      { stage: "researching" }
    );
    expect(fencedWrite).toBe(false);

    // Retry must be refused while consent is withdrawn
    const retryRes = await scanActionPost(
      authReq(`http://localhost/api/scans/${created.scan.id}`, alice.cookie, "POST", { action: "retry" }),
      { params: Promise.resolve({ id: created.scan.id }) }
    );
    expect(retryRes.status).toBe(403);
  });
});
