import crypto from "node:crypto";
import { computeShadowScore } from "@/lib/score";
import type {
  AgentName,
  AppUserRow,
  AuditEventRow,
  AuthSessionRow,
  AuthTokenRow,
  ConsentRow,
  ConsentType,
  DocumentAnalysis,
  DocumentRow,
  DocumentStatus,
  EvidenceRow,
  FindingRow,
  MatchStatus,
  RecommendedAction,
  RemediationStatus,
  RemediationTaskRow,
  ReportRow,
  ResolutionStatus,
  ScanJobRow,
  ScanRow,
  ScanStage,
  ScanStatus,
  ScoreBreakdown,
  SearchLogRow,
  Severity,
  UserPreferencesRow,
} from "@/lib/types";
import type {
  CreateScanInput,
  CreateSessionInput,
  CreateTokenInput,
  CreateUserInput,
  DataStore,
  MatchClassificationPatch,
  NewEvidenceInput,
  NewFindingInput,
  NewSearchLogInput,
  ProviderMetricsSummary,
  ReportBundle,
  ReportListItem,
  UserExportBundle,
} from "./interface";

/**
 * In-memory DataStore strictly for Vitest unit/security/isolation tests.
 * Never used in production or staging runtimes.
 */
export class MemoryTestStore implements DataStore {
  readonly backendName = "memory-test" as const;

  users = new Map<string, AppUserRow>();
  sessions = new Map<string, AuthSessionRow>();
  tokens = new Map<string, AuthTokenRow>();
  prefs = new Map<string, UserPreferencesRow>();
  consents = new Map<string, ConsentRow>();
  scans = new Map<string, ScanRow>();
  jobs = new Map<string, ScanJobRow>();
  evidence = new Map<string, EvidenceRow>();
  findings = new Map<string, FindingRow>();
  documents = new Map<string, DocumentRow>();
  reports = new Map<string, ReportRow>();
  searchLogs = new Map<string, SearchLogRow>();
  remediation = new Map<string, RemediationTaskRow>();
  audits: AuditEventRow[] = [];

  async ping() {
    return { ok: true, backend: "memory-test" as const, latencyMs: 1 };
  }

  async close() {}

  async createUser(input: CreateUserInput): Promise<AppUserRow> {
    const email = input.email.trim().toLowerCase();
    for (const u of this.users.values()) {
      if (u.email === email) throw new Error("ORA-00001: unique constraint (EMAIL) violated");
    }
    const now = new Date().toISOString();
    const id = input.id || crypto.randomUUID();
    const user: AppUserRow = {
      id,
      auth_subject: input.auth_subject || id,
      email,
      full_name: input.full_name,
      password_hash: input.password_hash,
      role: input.role ?? "user",
      email_verified_at: input.email_verified_at ?? null,
      requires_password_reset: Boolean(input.requires_password_reset),
      migrated_from_supabase_at: input.migrated_from_supabase_at ?? null,
      deleted_at: null,
      created_at: now,
      updated_at: now,
    };
    this.users.set(id, user);
    this.prefs.set(id, {
      user_id: id,
      retention_days: 90,
      minimize_exports: true,
      allow_document_ai: false,
      updated_at: now,
    });
    return { ...user };
  }

  async getUserById(userId: string) {
    const u = this.users.get(userId);
    return u && !u.deleted_at ? { ...u } : null;
  }

  async getUserByEmail(email: string) {
    const norm = email.trim().toLowerCase();
    for (const u of this.users.values()) {
      if (u.email === norm && !u.deleted_at) return { ...u };
    }
    return null;
  }

  async getUserByAuthSubject(subject: string) {
    for (const u of this.users.values()) {
      if (u.auth_subject === subject && !u.deleted_at) return { ...u };
    }
    return null;
  }

  async updateUser(
    userId: string,
    patch: Partial<Pick<AppUserRow, "full_name" | "password_hash" | "email_verified_at" | "requires_password_reset">>
  ) {
    const u = this.users.get(userId);
    if (!u || u.deleted_at) return null;
    const updated: AppUserRow = { ...u, ...patch, updated_at: new Date().toISOString() };
    this.users.set(userId, updated);
    return { ...updated };
  }

  async deleteAccountCascade(userId: string) {
    const u = this.users.get(userId);
    if (!u) return { deleted: false, storagePaths: [] };
    const storagePaths: string[] = [];
    for (const [id, d] of this.documents) {
      if (d.user_id === userId) {
        storagePaths.push(d.storage_path);
        this.documents.delete(id);
      }
    }
    for (const [id, j] of this.jobs) {
      if (j.user_id === userId) this.jobs.delete(id);
    }
    for (const [id, s] of this.scans) {
      if (s.user_id === userId) this.scans.delete(id);
    }
    for (const [id, e] of this.evidence) if (e.user_id === userId) this.evidence.delete(id);
    for (const [id, f] of this.findings) if (f.user_id === userId) this.findings.delete(id);
    for (const [id, r] of this.reports) if (r.user_id === userId) this.reports.delete(id);
    for (const [id, c] of this.consents) if (c.user_id === userId) this.consents.delete(id);
    for (const [id, sl] of this.searchLogs) if (sl.user_id === userId) this.searchLogs.delete(id);
    for (const [id, rt] of this.remediation) if (rt.user_id === userId) this.remediation.delete(id);
    for (const [id, s] of this.sessions) if (s.user_id === userId) this.sessions.delete(id);
    for (const [id, t] of this.tokens) if (t.user_id === userId) this.tokens.delete(id);
    this.prefs.delete(userId);
    this.users.delete(userId);
    await this.recordAuditEvent({
      user_id: null,
      event_type: "account_deleted",
      resource_type: "app_users",
      resource_id: userId,
      outcome: "ok",
      detail: "User requested full account deletion",
    });
    return { deleted: true, storagePaths };
  }

  async createSession(input: CreateSessionInput): Promise<AuthSessionRow> {
    const now = new Date().toISOString();
    const row: AuthSessionRow = { ...input, revoked_at: null, last_seen_at: now, created_at: now };
    this.sessions.set(input.id, row);
    return { ...row };
  }

  async getActiveSessionByTokenHash(tokenHash: string) {
    const now = Date.now();
    for (const s of this.sessions.values()) {
      if (s.token_hash === tokenHash && !s.revoked_at && new Date(s.expires_at).getTime() > now) {
        const u = this.users.get(s.user_id);
        if (u && !u.deleted_at) return { session: { ...s }, user: { ...u } };
      }
    }
    return null;
  }

  async touchSession(sessionId: string) {
    const s = this.sessions.get(sessionId);
    if (s) s.last_seen_at = new Date().toISOString();
  }

  async listUserSessions(userId: string) {
    const now = Date.now();
    return [...this.sessions.values()]
      .filter((s) => s.user_id === userId && !s.revoked_at && new Date(s.expires_at).getTime() > now)
      .sort((a, b) => b.last_seen_at.localeCompare(a.last_seen_at));
  }

  async revokeSession(userId: string, sessionId: string) {
    const s = this.sessions.get(sessionId);
    if (!s || s.user_id !== userId || s.revoked_at) return false;
    s.revoked_at = new Date().toISOString();
    return true;
  }

  async revokeAllUserSessions(userId: string, exceptSessionId?: string) {
    let count = 0;
    const now = new Date().toISOString();
    for (const s of this.sessions.values()) {
      if (s.user_id === userId && s.id !== exceptSessionId && !s.revoked_at) {
        s.revoked_at = now;
        count++;
      }
    }
    return count;
  }

  async createAuthToken(input: CreateTokenInput): Promise<AuthTokenRow> {
    const row: AuthTokenRow = { ...input, used_at: null, created_at: new Date().toISOString() };
    this.tokens.set(input.id, row);
    return { ...row };
  }

  async consumeAuthToken(tokenHash: string, purpose: "verify_email" | "password_reset") {
    const now = Date.now();
    for (const t of this.tokens.values()) {
      if (t.token_hash === tokenHash && t.purpose === purpose && !t.used_at && new Date(t.expires_at).getTime() > now) {
        t.used_at = new Date().toISOString();
        return { ...t };
      }
    }
    return null;
  }

  async getPreferences(userId: string): Promise<UserPreferencesRow> {
    return (
      this.prefs.get(userId) ?? {
        user_id: userId,
        retention_days: 90,
        minimize_exports: true,
        allow_document_ai: false,
        updated_at: new Date().toISOString(),
      }
    );
  }

  async upsertPreferences(
    userId: string,
    patch: Partial<Pick<UserPreferencesRow, "retention_days" | "minimize_exports" | "allow_document_ai">>
  ) {
    const cur = await this.getPreferences(userId);
    const next = { ...cur, ...patch, updated_at: new Date().toISOString() };
    this.prefs.set(userId, next);
    return { ...next };
  }

  async recordConsent(input: {
    user_id: string;
    scan_id?: string | null;
    consent_type: ConsentType;
    authority_basis: "self_identity" | "authorized_representative";
    statement: string;
    granted: boolean;
  }): Promise<ConsentRow> {
    const row: ConsentRow = {
      id: crypto.randomUUID(),
      user_id: input.user_id,
      scan_id: input.scan_id ?? null,
      consent_type: input.consent_type,
      authority_basis: input.authority_basis,
      statement: input.statement,
      granted: input.granted,
      granted_at: new Date().toISOString(),
      withdrawn_at: null,
    };
    this.consents.set(row.id, row);
    return { ...row };
  }

  async listConsents(userId: string) {
    return [...this.consents.values()]
      .filter((c) => c.user_id === userId)
      .sort((a, b) => b.granted_at.localeCompare(a.granted_at));
  }

  async hasActiveConsent(userId: string, consentType: ConsentType, scanId?: string | null) {
    for (const c of this.consents.values()) {
      if (c.user_id === userId && c.consent_type === consentType && c.granted && !c.withdrawn_at) {
        if (!scanId || c.scan_id === scanId) return true;
      }
    }
    return false;
  }

  async withdrawConsent(userId: string, consentId: string) {
    const c = this.consents.get(consentId);
    if (!c || c.user_id !== userId) return null;
    c.withdrawn_at = new Date().toISOString();
    if (c.scan_id) {
      for (const j of this.jobs.values()) {
        if (j.scan_id === c.scan_id && j.user_id === userId && (j.status === "queued" || j.status === "running")) {
          j.status = "cancelled";
          j.lease_token = null;
        }
      }
      const s = this.scans.get(c.scan_id);
      if (s && s.user_id === userId && (s.status === "pending" || s.status === "running")) {
        s.status = "cancelled";
        s.stage = "cancelled";
        s.cancelled_at = new Date().toISOString();
      }
    }
    return { ...c };
  }

  async createScanWithConsentAndJob(input: CreateScanInput) {
    const now = new Date().toISOString();
    const scanId = crypto.randomUUID();
    const scan: ScanRow = {
      id: scanId,
      user_id: input.user_id,
      subject_name: input.subject_name,
      handles: input.handles,
      profile_links: input.profile_links,
      context: input.context,
      authority_basis: input.authority_basis,
      status: "pending",
      stage: "queued",
      stage_detail: "Queued for background worker",
      error: null,
      shadow_score: null,
      cancelled_at: null,
      created_at: now,
      updated_at: now,
    };
    const consent: ConsentRow = {
      id: crypto.randomUUID(),
      user_id: input.user_id,
      scan_id: scanId,
      consent_type: "identity_scan",
      authority_basis: input.authority_basis,
      statement: input.consent_statement,
      granted: true,
      granted_at: now,
      withdrawn_at: null,
    };
    const job: ScanJobRow = {
      id: crypto.randomUUID(),
      scan_id: scanId,
      user_id: input.user_id,
      status: "queued",
      attempt_count: 0,
      max_attempts: 3,
      available_at: now,
      lease_expires_at: null,
      lease_token: null,
      heartbeat_at: null,
      worker_id: null,
      last_error: null,
      created_at: now,
      updated_at: now,
    };
    this.scans.set(scanId, scan);
    this.consents.set(consent.id, consent);
    this.jobs.set(job.id, job);
    return { scan: { ...scan }, consent: { ...consent }, job: { ...job } };
  }

  async listScans(userId: string, limit = 50) {
    return [...this.scans.values()]
      .filter((s) => s.user_id === userId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, limit);
  }

  async getScan(userId: string, scanId: string) {
    const s = this.scans.get(scanId);
    if (!s || s.user_id !== userId) return null;
    const job = [...this.jobs.values()].find((j) => j.scan_id === scanId && j.user_id === userId) ?? null;
    const report = [...this.reports.values()].find((r) => r.scan_id === scanId && r.user_id === userId) ?? null;
    return { scan: { ...s }, job: job ? { ...job } : null, reportId: report?.id ?? null };
  }

  async deleteScan(userId: string, scanId: string) {
    const s = this.scans.get(scanId);
    if (!s || s.user_id !== userId) return false;
    for (const d of this.documents.values()) {
      if (d.scan_id === scanId && d.user_id === userId) d.scan_id = null;
    }
    for (const [id, j] of this.jobs) if (j.scan_id === scanId) this.jobs.delete(id);
    for (const [id, e] of this.evidence) if (e.scan_id === scanId) this.evidence.delete(id);
    for (const [id, f] of this.findings) if (f.scan_id === scanId) this.findings.delete(id);
    for (const [id, r] of this.reports) if (r.scan_id === scanId) this.reports.delete(id);
    for (const [id, c] of this.consents) if (c.scan_id === scanId) this.consents.delete(id);
    for (const [id, sl] of this.searchLogs) if (sl.scan_id === scanId) this.searchLogs.delete(id);
    this.scans.delete(scanId);
    return true;
  }

  async cancelScan(userId: string, scanId: string) {
    const s = this.scans.get(scanId);
    if (!s || s.user_id !== userId) return null;
    const now = new Date().toISOString();
    let job: ScanJobRow | null = null;
    for (const j of this.jobs.values()) {
      if (j.scan_id === scanId && j.user_id === userId) {
        if (j.status === "queued" || j.status === "running") {
          j.status = "cancelled";
          j.lease_token = null;
          j.lease_expires_at = null;
          j.updated_at = now;
        }
        job = { ...j };
      }
    }
    if (s.status === "pending" || s.status === "running") {
      s.status = "cancelled";
      s.stage = "cancelled";
      s.stage_detail = "Cancelled by user";
      s.cancelled_at = now;
      s.updated_at = now;
    }
    return { scan: { ...s }, job };
  }

  async retryScan(userId: string, scanId: string) {
    const s = this.scans.get(scanId);
    if (!s || s.user_id !== userId) return null;
    const hasConsent = await this.hasActiveConsent(userId, "identity_scan", scanId);
    if (!hasConsent) throw new Error("CONSENT_WITHDRAWN");
    const stageOrder: ScanStage[] = ["collecting", "researching", "matching", "reporting"];
    const resumeStage: ScanStage = stageOrder.includes(s.stage) ? s.stage : "collecting";

    if (resumeStage === "collecting") {
      for (const [id, e] of this.evidence) if (e.scan_id === scanId) this.evidence.delete(id);
      for (const [id, sl] of this.searchLogs) if (sl.scan_id === scanId) this.searchLogs.delete(id);
    } else if (resumeStage === "researching") {
      for (const [id, f] of this.findings) if (f.scan_id === scanId && f.agent === "research") this.findings.delete(id);
    } else if (resumeStage === "matching") {
      for (const [id, f] of this.findings) if (f.scan_id === scanId && f.agent === "match") this.findings.delete(id);
      for (const e of this.evidence.values()) {
        if (e.scan_id === scanId && e.match_reviewed_by !== "user") {
          e.match_status = "unreviewed";
          e.match_quotes = [];
          e.match_conflicting = [];
          e.match_notes = null;
          e.match_similarity = null;
          e.match_reviewed_by = null;
          e.match_reviewed_at = null;
        }
      }
    } else {
      for (const [id, r] of this.reports) if (r.scan_id === scanId) this.reports.delete(id);
    }

    const now = new Date().toISOString();
    s.status = "pending";
    s.stage = resumeStage;
    s.stage_detail = "Re-queued for retry";
    s.error = null;
    s.cancelled_at = null;
    s.updated_at = now;

    const job = [...this.jobs.values()].find((j) => j.scan_id === scanId && j.user_id === userId)!;
    job.status = "queued";
    job.attempt_count = 0;
    job.available_at = now;
    job.lease_expires_at = null;
    job.lease_token = null;
    job.last_error = null;
    job.updated_at = now;
    return { scan: { ...s }, job: { ...job } };
  }

  async claimNextJob(workerId: string, leaseSeconds: number): Promise<ScanJobRow | null> {
    const now = Date.now();
    const candidates = [...this.jobs.values()]
      .filter(
        (j) =>
          (j.status === "queued" && new Date(j.available_at).getTime() <= now) ||
          (j.status === "running" &&
            j.lease_expires_at &&
            new Date(j.lease_expires_at).getTime() < now &&
            j.attempt_count < j.max_attempts)
      )
      .sort((a, b) => a.available_at.localeCompare(b.available_at));

    const job = candidates[0];
    if (!job) return null;

    const user = this.users.get(job.user_id);
    const hasConsent = await this.hasActiveConsent(job.user_id, "identity_scan", job.scan_id);
    if (!user || user.deleted_at || !hasConsent) {
      job.status = "cancelled";
      job.lease_token = null;
      job.last_error = "Consent withdrawn or user inactive";
      const s = this.scans.get(job.scan_id);
      if (s && (s.status === "pending" || s.status === "running")) {
        s.status = "cancelled";
        s.stage = "cancelled";
      }
      return null;
    }

    const leaseToken = crypto.randomUUID();
    const nowIso = new Date(now).toISOString();
    job.status = "running";
    job.attempt_count += 1;
    job.lease_token = leaseToken;
    job.lease_expires_at = new Date(now + leaseSeconds * 1000).toISOString();
    job.heartbeat_at = nowIso;
    job.worker_id = workerId;
    job.updated_at = nowIso;
    const scan = this.scans.get(job.scan_id);
    if (scan && (scan.status === "pending" || scan.status === "running")) {
      scan.status = "running";
      scan.updated_at = nowIso;
    }
    return { ...job };
  }

  async heartbeatJob(jobId: string, leaseToken: string, leaseSeconds: number) {
    const j = this.jobs.get(jobId);
    if (!j || j.status !== "running" || j.lease_token !== leaseToken) return false;
    const now = Date.now();
    j.lease_expires_at = new Date(now + leaseSeconds * 1000).toISOString();
    j.heartbeat_at = new Date(now).toISOString();
    j.updated_at = j.heartbeat_at;
    return true;
  }

  async isJobFenced(jobId: string, leaseToken: string) {
    const j = this.jobs.get(jobId);
    if (!j || j.status !== "running" || j.lease_token !== leaseToken) return true;
    const user = this.users.get(j.user_id);
    if (!user || user.deleted_at) return true;
    const hasConsent = await this.hasActiveConsent(j.user_id, "identity_scan", j.scan_id);
    return !hasConsent;
  }

  async getScanForWorker(scanId: string, userId: string, jobId: string, leaseToken: string) {
    if (await this.isJobFenced(jobId, leaseToken)) return null;
    const s = this.scans.get(scanId);
    return s && s.user_id === userId ? { ...s } : null;
  }

  async updateScanStageFenced(
    scanId: string,
    userId: string,
    jobId: string,
    leaseToken: string,
    patch: { status?: ScanStatus; stage?: ScanStage; stage_detail?: string | null }
  ) {
    if (await this.isJobFenced(jobId, leaseToken)) return false;
    const s = this.scans.get(scanId);
    if (!s || s.user_id !== userId) return false;
    Object.assign(s, patch, { updated_at: new Date().toISOString() });
    return true;
  }

  async saveEvidenceAndSearchLogFenced(
    scanId: string,
    userId: string,
    jobId: string,
    leaseToken: string,
    evidence: NewEvidenceInput[],
    searchLogs: NewSearchLogInput[]
  ) {
    if (await this.isJobFenced(jobId, leaseToken)) return false;
    for (const [id, e] of this.evidence) if (e.scan_id === scanId && e.user_id === userId) this.evidence.delete(id);
    for (const [id, sl] of this.searchLogs) if (sl.scan_id === scanId && sl.user_id === userId) this.searchLogs.delete(id);
    const now = new Date().toISOString();
    for (const e of evidence) {
      const id = crypto.randomUUID();
      this.evidence.set(id, {
        id,
        scan_id: scanId,
        user_id: userId,
        url: e.url,
        title: e.title.slice(0, 300),
        excerpt: e.excerpt,
        source_type: e.source_type,
        query: e.query,
        relevance: e.relevance,
        retrieved_at: e.retrieved_at,
        created_at: now,
        match_status: "unreviewed",
        match_quotes: [],
        match_conflicting: [],
        match_notes: null,
        match_similarity: null,
        match_reviewed_by: null,
        match_reviewed_at: null,
        resolution_status: "open",
        resolution_note: null,
        resolved_at: null,
      });
    }
    for (const s of searchLogs) {
      const id = crypto.randomUUID();
      this.searchLogs.set(id, {
        id,
        scan_id: scanId,
        user_id: userId,
        source: s.source,
        query: s.query,
        result_count: s.result_count,
        outcome: s.outcome,
        duration_ms: s.duration_ms,
        detail: s.detail,
        created_at: now,
      });
    }
    return true;
  }

  async getEvidenceForScan(userId: string, scanId: string) {
    return [...this.evidence.values()]
      .filter((e) => e.scan_id === scanId && e.user_id === userId)
      .sort((a, b) => (b.relevance ?? -1) - (a.relevance ?? -1));
  }

  async saveFindingsFenced(
    scanId: string,
    userId: string,
    jobId: string,
    leaseToken: string,
    agent: AgentName,
    findings: NewFindingInput[]
  ) {
    if (await this.isJobFenced(jobId, leaseToken)) return false;
    for (const [id, f] of this.findings) {
      if (f.scan_id === scanId && f.user_id === userId && f.agent === agent) this.findings.delete(id);
    }
    const now = new Date().toISOString();
    for (const f of findings) {
      const id = crypto.randomUUID();
      this.findings.set(id, {
        id,
        scan_id: scanId,
        user_id: userId,
        agent,
        finding_type: f.finding_type,
        title: f.title.slice(0, 300),
        description: f.description,
        severity: f.severity,
        confidence: f.confidence,
        needs_review: f.needs_review,
        evidence_ids: [...new Set(f.evidence_ids)],
        data: f.data ?? {},
        created_at: now,
      });
    }
    return true;
  }

  async applyMatchClassificationsFenced(
    scanId: string,
    userId: string,
    jobId: string,
    leaseToken: string,
    classifications: MatchClassificationPatch[]
  ) {
    if (await this.isJobFenced(jobId, leaseToken)) return false;
    const now = new Date().toISOString();
    for (const c of classifications) {
      const e = this.evidence.get(c.evidence_id);
      if (e && e.scan_id === scanId && e.user_id === userId && e.match_reviewed_by !== "user") {
        e.match_status = c.status;
        e.match_quotes = c.matching_quotes;
        e.match_conflicting = c.conflicting_quotes;
        e.match_notes = c.reasoning;
        e.match_similarity = c.similarity;
        e.match_reviewed_by = "agent";
        e.match_reviewed_at = now;
      }
    }
    return true;
  }

  async getFindingsForScan(userId: string, scanId: string) {
    return [...this.findings.values()].filter((f) => f.scan_id === scanId && f.user_id === userId);
  }

  async getDocumentsForScan(userId: string, scanId: string) {
    return [...this.documents.values()].filter((d) => d.scan_id === scanId && d.user_id === userId);
  }

  async upsertReportAndCompleteScanFenced(
    scanId: string,
    userId: string,
    jobId: string,
    leaseToken: string,
    report: {
      shadow_score: number;
      score_breakdown: ScoreBreakdown;
      summary: string;
      narrative: string | null;
      narrative_error: string | null;
      recommended_actions: RecommendedAction[];
      uncertainty_notes: string | null;
    }
  ) {
    if (await this.isJobFenced(jobId, leaseToken)) return false;
    const existing = [...this.reports.values()].find((r) => r.scan_id === scanId && r.user_id === userId);
    const now = new Date().toISOString();
    if (existing) {
      Object.assign(existing, report);
    } else {
      const id = crypto.randomUUID();
      this.reports.set(id, { id, scan_id: scanId, user_id: userId, ...report, created_at: now });
    }
    const scan = this.scans.get(scanId);
    if (scan) {
      scan.status = "completed";
      scan.stage = "done";
      scan.stage_detail = null;
      scan.error = null;
      scan.shadow_score = report.shadow_score;
      scan.updated_at = now;
    }
    const job = this.jobs.get(jobId);
    if (job) {
      job.status = "completed";
      job.lease_token = null;
      job.lease_expires_at = null;
      job.updated_at = now;
    }
    return true;
  }

  async failOrRequeueJobFenced(
    jobId: string,
    scanId: string,
    userId: string,
    leaseToken: string,
    stage: ScanStage,
    errorMessage: string,
    backoffSeconds: number
  ) {
    const job = this.jobs.get(jobId);
    if (!job || job.status !== "running" || job.lease_token !== leaseToken) return;
    const now = Date.now();
    const scan = this.scans.get(scanId);
    if (job.attempt_count < job.max_attempts && backoffSeconds > 0) {
      job.status = "queued";
      job.lease_token = null;
      job.lease_expires_at = null;
      job.available_at = new Date(now + backoffSeconds * 1000).toISOString();
      job.last_error = errorMessage.slice(0, 1000);
      if (scan && scan.user_id === userId) {
        scan.status = "pending";
        scan.stage = stage;
        scan.stage_detail = `Retry ${job.attempt_count}/${job.max_attempts} scheduled`;
      }
    } else {
      job.status = "failed";
      job.lease_token = null;
      job.lease_expires_at = null;
      job.last_error = errorMessage.slice(0, 1000);
      if (scan && scan.user_id === userId) {
        scan.status = "failed";
        scan.stage = stage;
        scan.stage_detail = null;
        scan.error = `Failed during ${stage}: ${errorMessage}`.slice(0, 1000);
      }
    }
  }

  async getSearchLogsForScan(userId: string, scanId: string) {
    return [...this.searchLogs.values()].filter((s) => s.scan_id === scanId && s.user_id === userId);
  }

  async getEvidenceById(userId: string, evidenceId: string) {
    const e = this.evidence.get(evidenceId);
    return e && e.user_id === userId ? { ...e } : null;
  }

  async updateEvidenceReview(
    userId: string,
    evidenceId: string,
    patch: { match_status?: MatchStatus; resolution_status?: ResolutionStatus; resolution_note?: string | null }
  ) {
    const e = this.evidence.get(evidenceId);
    if (!e || e.user_id !== userId) return null;
    if (patch.match_status !== undefined) {
      e.match_status = patch.match_status;
      e.match_reviewed_by = "user";
      e.match_reviewed_at = new Date().toISOString();
    }
    if (patch.resolution_status !== undefined) {
      e.resolution_status = patch.resolution_status;
      e.resolved_at = patch.resolution_status === "resolved" ? new Date().toISOString() : null;
    }
    if (patch.resolution_note !== undefined) e.resolution_note = patch.resolution_note;

    const allEvidence = await this.getEvidenceForScan(userId, e.scan_id);
    const findings = await this.getFindingsForScan(userId, e.scan_id);
    const docs = await this.getDocumentsForScan(userId, e.scan_id);
    const { score, breakdown, uncertaintyNotes } = computeShadowScore(findings, docs, allEvidence);
    const report = [...this.reports.values()].find((r) => r.scan_id === e.scan_id && r.user_id === userId);
    if (report) {
      report.shadow_score = score;
      report.score_breakdown = breakdown;
      report.uncertainty_notes = uncertaintyNotes;
    }
    const scan = this.scans.get(e.scan_id);
    if (scan) scan.shadow_score = score;
    return { evidence: { ...e }, shadow_score: score, breakdown };
  }

  async listAllUserEvidence(userId: string) {
    return [...this.evidence.values()]
      .filter((e) => e.user_id === userId)
      .map((e) => {
        const s = this.scans.get(e.scan_id);
        return { ...e, subject_name: s?.subject_name, scan_created_at: s?.created_at };
      });
  }

  async listDocuments(userId: string, scanId?: string | null) {
    return [...this.documents.values()]
      .filter((d) => d.user_id === userId && (!scanId || d.scan_id === scanId))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async getDocument(userId: string, docId: string) {
    const d = this.documents.get(docId);
    return d && d.user_id === userId ? { ...d } : null;
  }

  async createDocument(
    userId: string,
    input: {
      id?: string;
      scan_id: string | null;
      storage_path: string;
      sha256: string | null;
      original_filename: string;
      mime_type: string;
      file_size: number;
    }
  ): Promise<DocumentRow> {
    const id = input.id || crypto.randomUUID();
    const row: DocumentRow = {
      id,
      user_id: userId,
      scan_id: input.scan_id,
      storage_path: input.storage_path,
      sha256: input.sha256,
      original_filename: input.original_filename.slice(0, 200),
      mime_type: input.mime_type,
      file_size: input.file_size,
      status: "pending",
      analysis: null,
      error: null,
      created_at: new Date().toISOString(),
    };
    this.documents.set(id, row);
    return { ...row };
  }

  async updateDocument(
    userId: string,
    docId: string,
    patch: { status?: DocumentStatus; analysis?: DocumentAnalysis | null; error?: string | null }
  ) {
    const d = this.documents.get(docId);
    if (!d || d.user_id !== userId) return null;
    Object.assign(d, patch);
    return { ...d };
  }

  async deleteDocument(userId: string, docId: string) {
    const d = this.documents.get(docId);
    if (!d || d.user_id !== userId) return { deleted: false, storage_path: null };
    this.documents.delete(docId);
    return { deleted: true, storage_path: d.storage_path };
  }

  async listReports(userId: string, scanId?: string | null): Promise<ReportListItem[]> {
    return [...this.reports.values()]
      .filter((r) => r.user_id === userId && (!scanId || r.scan_id === scanId))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((r) => ({
        id: r.id,
        scan_id: r.scan_id,
        shadow_score: r.shadow_score,
        summary: r.summary,
        narrative_error: r.narrative_error,
        created_at: r.created_at,
        subject_name: this.scans.get(r.scan_id)?.subject_name ?? null,
      }));
  }

  async getReportBundle(userId: string, reportId: string): Promise<ReportBundle | null> {
    const report = this.reports.get(reportId);
    if (!report || report.user_id !== userId) return null;
    const scan = this.scans.get(report.scan_id) ?? null;
    const findings = await this.getFindingsForScan(userId, report.scan_id);
    const evidence = await this.getEvidenceForScan(userId, report.scan_id);
    const documents = await this.getDocumentsForScan(userId, report.scan_id);
    const consent =
      [...this.consents.values()].find((c) => c.scan_id === report.scan_id && c.user_id === userId) ?? null;
    const searchLog = await this.getSearchLogsForScan(userId, report.scan_id);
    return { report: { ...report }, scan: scan ? { ...scan } : null, findings, evidence, documents, consent, searchLog };
  }

  async updateReportNarrative(
    userId: string,
    reportId: string,
    patch: { summary: string; narrative: string | null; narrative_error: string | null; recommended_actions: RecommendedAction[] }
  ) {
    const r = this.reports.get(reportId);
    if (!r || r.user_id !== userId) return null;
    Object.assign(r, patch);
    return { ...r };
  }

  async listRemediationTasks(userId: string) {
    return [...this.remediation.values()]
      .filter((t) => t.user_id === userId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async createRemediationTask(
    userId: string,
    input: {
      scan_id?: string | null;
      evidence_id?: string | null;
      title: string;
      category?: string;
      priority?: Severity;
      template_key?: string | null;
      notes?: string | null;
    }
  ): Promise<RemediationTaskRow> {
    const now = new Date().toISOString();
    const row: RemediationTaskRow = {
      id: crypto.randomUUID(),
      user_id: userId,
      scan_id: input.scan_id ?? null,
      evidence_id: input.evidence_id ?? null,
      title: input.title.slice(0, 200),
      category: input.category ?? "privacy_hardening",
      priority: input.priority ?? "medium",
      status: "todo",
      template_key: input.template_key ?? null,
      notes: input.notes ?? null,
      completed_at: null,
      created_at: now,
      updated_at: now,
    };
    this.remediation.set(row.id, row);
    return { ...row };
  }

  async updateRemediationTask(
    userId: string,
    taskId: string,
    patch: { status?: RemediationStatus; notes?: string | null; priority?: Severity; title?: string }
  ) {
    const t = this.remediation.get(taskId);
    if (!t || t.user_id !== userId) return null;
    Object.assign(t, patch, {
      updated_at: new Date().toISOString(),
      completed_at: patch.status === "done" ? new Date().toISOString() : patch.status ? null : t.completed_at,
    });
    return { ...t };
  }

  async deleteRemediationTask(userId: string, taskId: string) {
    const t = this.remediation.get(taskId);
    if (!t || t.user_id !== userId) return false;
    this.remediation.delete(taskId);
    return true;
  }

  async recordAuditEvent(input: {
    user_id: string | null;
    event_type: string;
    resource_type?: string | null;
    resource_id?: string | null;
    outcome?: "ok" | "denied" | "failed";
    detail?: string | null;
  }) {
    this.audits.unshift({
      id: crypto.randomUUID(),
      user_id: input.user_id,
      event_type: input.event_type,
      resource_type: input.resource_type ?? null,
      resource_id: input.resource_id ?? null,
      outcome: input.outcome ?? "ok",
      detail: input.detail ?? null,
      created_at: new Date().toISOString(),
    });
  }

  async listAuditEvents(userId: string, limit = 50) {
    return this.audits.filter((a) => a.user_id === userId).slice(0, limit);
  }

  async getProviderMetricsSummary(userId: string): Promise<ProviderMetricsSummary> {
    const scans = [...this.scans.values()].filter((s) => s.user_id === userId);
    const logs = [...this.searchLogs.values()].filter((l) => l.user_id === userId);
    const bySource = new Map<string, { total: number; ok: number; empty: number; failed: number; durs: number[] }>();
    for (const l of logs) {
      const entry = bySource.get(l.source) ?? { total: 0, ok: 0, empty: 0, failed: 0, durs: [] };
      entry.total++;
      entry[l.outcome]++;
      if (typeof l.duration_ms === "number") entry.durs.push(l.duration_ms);
      bySource.set(l.source, entry);
    }
    return {
      total_scans: scans.length,
      completed_scans: scans.filter((s) => s.status === "completed").length,
      failed_scans: scans.filter((s) => s.status === "failed").length,
      cancelled_scans: scans.filter((s) => s.status === "cancelled").length,
      sources: [...bySource.entries()].map(([source, s]) => ({
        source,
        total: s.total,
        ok: s.ok,
        empty: s.empty,
        failed: s.failed,
        avg_duration_ms: s.durs.length ? Math.round(s.durs.reduce((a, b) => a + b, 0) / s.durs.length) : null,
      })),
    };
  }

  async exportUserData(userId: string): Promise<UserExportBundle | null> {
    const u = await this.getUserById(userId);
    if (!u) return null;
    const { password_hash: _omit, ...safeUser } = u;
    void _omit;
    return {
      exported_at: new Date().toISOString(),
      user: safeUser,
      preferences: await this.getPreferences(userId),
      consents: await this.listConsents(userId),
      scans: await this.listScans(userId, 500),
      evidence: [...this.evidence.values()].filter((e) => e.user_id === userId),
      findings: [...this.findings.values()].filter((f) => f.user_id === userId),
      reports: [...this.reports.values()].filter((r) => r.user_id === userId),
      documents: await this.listDocuments(userId),
      remediation_tasks: await this.listRemediationTasks(userId),
      audit_events: await this.listAuditEvents(userId, 200),
    };
  }
}
