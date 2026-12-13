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
import { computeShadowScore } from "@/lib/score";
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

type Row = Record<string, unknown>;

function nowIso(): string {
  return new Date().toISOString();
}

function addSecondsIso(seconds: number): string {
  return new Date(Date.now() + seconds * 1000).toISOString();
}

function parseJson<T>(v: unknown, fallback: T): T {
  if (v === null || v === undefined) return fallback;
  if (typeof v === "object") return v as T;
  if (typeof v === "string") {
    try {
      return JSON.parse(v) as T;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

function toBool(v: unknown): boolean {
  return v === 1 || v === true || v === "1";
}

function toNullableString(v: unknown): string | null {
  return v === null || v === undefined ? null : String(v);
}

function toNullableNumber(v: unknown): number | null {
  return v === null || v === undefined ? null : Number(v);
}

function mapUser(r: Row): AppUserRow {
  return {
    id: String(r.id),
    auth_subject: String(r.auth_subject),
    email: String(r.email),
    full_name: toNullableString(r.full_name),
    password_hash: toNullableString(r.password_hash),
    role: r.role === "admin" ? "admin" : "user",
    email_verified_at: toNullableString(r.email_verified_at),
    requires_password_reset: toBool(r.requires_password_reset),
    migrated_from_supabase_at: toNullableString(r.migrated_from_supabase_at),
    deleted_at: toNullableString(r.deleted_at),
    created_at: String(r.created_at),
    updated_at: String(r.updated_at),
  };
}

function mapSession(r: Row): AuthSessionRow {
  return {
    id: String(r.id),
    user_id: String(r.user_id),
    token_hash: String(r.token_hash),
    user_agent_label: toNullableString(r.user_agent_label),
    ip_prefix: toNullableString(r.ip_prefix),
    expires_at: String(r.expires_at),
    revoked_at: toNullableString(r.revoked_at),
    last_seen_at: String(r.last_seen_at),
    created_at: String(r.created_at),
  };
}

function mapToken(r: Row): AuthTokenRow {
  return {
    id: String(r.id),
    user_id: String(r.user_id),
    purpose: r.purpose === "password_reset" ? "password_reset" : "verify_email",
    token_hash: String(r.token_hash),
    expires_at: String(r.expires_at),
    used_at: toNullableString(r.used_at),
    created_at: String(r.created_at),
  };
}

function mapPrefs(r: Row): UserPreferencesRow {
  return {
    user_id: String(r.user_id),
    retention_days: Number(r.retention_days ?? 90),
    minimize_exports: toBool(r.minimize_exports),
    allow_document_ai: toBool(r.allow_document_ai),
    updated_at: String(r.updated_at),
  };
}

function mapConsent(r: Row): ConsentRow {
  return {
    id: String(r.id),
    user_id: String(r.user_id),
    scan_id: toNullableString(r.scan_id),
    consent_type: r.consent_type as ConsentType,
    authority_basis: String(r.authority_basis) as ConsentRow["authority_basis"],
    statement: String(r.statement),
    granted: toBool(r.granted),
    granted_at: String(r.granted_at),
    withdrawn_at: toNullableString(r.withdrawn_at),
  };
}

function mapScan(r: Row): ScanRow {
  return {
    id: String(r.id),
    user_id: String(r.user_id),
    subject_name: String(r.subject_name),
    handles: parseJson<string[]>(r.handles, []),
    profile_links: parseJson<string[]>(r.profile_links, []),
    context: toNullableString(r.context),
    authority_basis: String(r.authority_basis) as ScanRow["authority_basis"],
    status: r.status as ScanStatus,
    stage: r.stage as ScanStage,
    stage_detail: toNullableString(r.stage_detail),
    error: toNullableString(r.error),
    shadow_score: toNullableNumber(r.shadow_score),
    cancelled_at: toNullableString(r.cancelled_at),
    created_at: String(r.created_at),
    updated_at: String(r.updated_at),
  };
}

function mapJob(r: Row): ScanJobRow {
  return {
    id: String(r.id),
    scan_id: String(r.scan_id),
    user_id: String(r.user_id),
    status: r.status as ScanJobRow["status"],
    attempt_count: Number(r.attempt_count ?? 0),
    max_attempts: Number(r.max_attempts ?? 3),
    available_at: String(r.available_at),
    lease_expires_at: toNullableString(r.lease_expires_at),
    lease_token: toNullableString(r.lease_token),
    heartbeat_at: toNullableString(r.heartbeat_at),
    worker_id: toNullableString(r.worker_id),
    last_error: toNullableString(r.last_error),
    created_at: String(r.created_at),
    updated_at: String(r.updated_at),
  };
}

function mapEvidence(r: Row): EvidenceRow {
  return {
    id: String(r.id),
    scan_id: String(r.scan_id),
    user_id: String(r.user_id),
    url: String(r.url),
    title: String(r.title),
    excerpt: toNullableString(r.excerpt),
    source_type: String(r.source_type),
    query: toNullableString(r.query),
    relevance: toNullableNumber(r.relevance),
    retrieved_at: String(r.retrieved_at),
    created_at: String(r.created_at),
    match_status: r.match_status as MatchStatus,
    match_quotes: parseJson<string[]>(r.match_quotes, []),
    match_conflicting: parseJson<string[]>(r.match_conflicting, []),
    match_notes: toNullableString(r.match_notes),
    match_similarity: toNullableNumber(r.match_similarity),
    match_reviewed_by: toNullableString(r.match_reviewed_by) as EvidenceRow["match_reviewed_by"],
    match_reviewed_at: toNullableString(r.match_reviewed_at),
    resolution_status: r.resolution_status as ResolutionStatus,
    resolution_note: toNullableString(r.resolution_note),
    resolved_at: toNullableString(r.resolved_at),
  };
}

function mapFinding(r: Row, evidenceIds: string[] = []): FindingRow {
  return {
    id: String(r.id),
    scan_id: String(r.scan_id),
    user_id: String(r.user_id),
    agent: r.agent as AgentName,
    finding_type: String(r.finding_type),
    title: String(r.title),
    description: toNullableString(r.description),
    severity: r.severity as Severity,
    confidence: Number(r.confidence ?? 0.5),
    needs_review: toBool(r.needs_review),
    data: parseJson<Record<string, unknown>>(r.data, {}),
    created_at: String(r.created_at),
    evidence_ids: evidenceIds,
  };
}

function mapDocument(r: Row): DocumentRow {
  return {
    id: String(r.id),
    user_id: String(r.user_id),
    scan_id: toNullableString(r.scan_id),
    storage_path: String(r.storage_path),
    sha256: toNullableString(r.sha256),
    original_filename: String(r.original_filename),
    mime_type: String(r.mime_type),
    file_size: Number(r.file_size),
    status: r.status as DocumentStatus,
    analysis: parseJson<DocumentAnalysis | null>(r.analysis, null),
    error: toNullableString(r.error),
    created_at: String(r.created_at),
  };
}

function mapReport(r: Row): ReportRow {
  return {
    id: String(r.id),
    scan_id: String(r.scan_id),
    user_id: String(r.user_id),
    shadow_score: Number(r.shadow_score),
    score_breakdown: parseJson<ScoreBreakdown>(r.score_breakdown, {
      exposure: 0,
      connections: 0,
      impersonation: 0,
      documents: 0,
      weights: { exposure: 0.35, connections: 0.2, impersonation: 0.3, documents: 0.15 },
      reviewed_evidence: 0,
    }),
    summary: String(r.summary),
    narrative: toNullableString(r.narrative),
    narrative_error: toNullableString(r.narrative_error),
    recommended_actions: parseJson<RecommendedAction[]>(r.recommended_actions, []),
    uncertainty_notes: toNullableString(r.uncertainty_notes),
    created_at: String(r.created_at),
  };
}

function mapSearchLog(r: Row): SearchLogRow {
  return {
    id: String(r.id),
    scan_id: String(r.scan_id),
    user_id: String(r.user_id),
    source: String(r.source),
    query: toNullableString(r.query),
    result_count: Number(r.result_count ?? 0),
    outcome: r.outcome as SearchLogRow["outcome"],
    duration_ms: toNullableNumber(r.duration_ms),
    detail: toNullableString(r.detail),
    created_at: String(r.created_at),
  };
}

function mapRemediation(r: Row): RemediationTaskRow {
  return {
    id: String(r.id),
    user_id: String(r.user_id),
    scan_id: toNullableString(r.scan_id),
    evidence_id: toNullableString(r.evidence_id),
    title: String(r.title),
    category: String(r.category),
    priority: r.priority as Severity,
    status: r.status as RemediationStatus,
    template_key: toNullableString(r.template_key),
    notes: toNullableString(r.notes),
    completed_at: toNullableString(r.completed_at),
    created_at: String(r.created_at),
    updated_at: String(r.updated_at),
  };
}

function mapAudit(r: Row): AuditEventRow {
  return {
    id: String(r.id),
    user_id: toNullableString(r.user_id),
    event_type: String(r.event_type),
    resource_type: toNullableString(r.resource_type),
    resource_id: toNullableString(r.resource_id),
    outcome: r.outcome as AuditEventRow["outcome"],
    detail: toNullableString(r.detail),
    created_at: String(r.created_at),
  };
}

export class D1DataStore implements DataStore {
  readonly backendName = "d1" as const;

  constructor(private readonly db: D1Database) {}

  async ping(): Promise<{ ok: boolean; latencyMs: number; backend: "d1"; error?: string }> {
    const start = Date.now();
    try {
      await this.db.prepare("SELECT 1 AS ok").first();
      return { ok: true, latencyMs: Date.now() - start, backend: this.backendName };
    } catch (error) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        backend: this.backendName,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async close(): Promise<void> {
    // D1 bindings are request-managed by Cloudflare Workers.
  }

  async createUser(input: CreateUserInput & { id?: string }): Promise<AppUserRow> {
    const id = input.id ?? crypto.randomUUID();
    const now = nowIso();
    const email = input.email.trim().toLowerCase();
    const authSubject = `d1:${id}`;

    await this.db
      .prepare(
        `INSERT INTO app_users (
          id, auth_subject, email, full_name, password_hash, role,
          email_verified_at, requires_password_reset, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        authSubject,
        email,
        input.full_name ?? null,
        input.password_hash ?? null,
        input.role ?? "user",
        input.email_verified_at ?? null,
        input.requires_password_reset ? 1 : 0,
        now,
        now
      )
      .run();

    await this.db
      .prepare(
        `INSERT INTO user_preferences (user_id, retention_days, minimize_exports, allow_document_ai, updated_at)
         VALUES (?, 90, 1, 0, ?)`
      )
      .bind(id, now)
      .run();

    const row = await this.getUserById(id);
    if (!row) throw new Error("Failed to create user");
    return row;
  }

  async getUserById(userId: string): Promise<AppUserRow | null> {
    const row = await this.db
      .prepare(`SELECT * FROM app_users WHERE id = ? AND deleted_at IS NULL`)
      .bind(userId)
      .first<Row>();
    return row ? mapUser(row) : null;
  }

  async getUserByEmail(email: string): Promise<AppUserRow | null> {
    const row = await this.db
      .prepare(`SELECT * FROM app_users WHERE email = ? AND deleted_at IS NULL`)
      .bind(email.trim().toLowerCase())
      .first<Row>();
    return row ? mapUser(row) : null;
  }

  async getUserByAuthSubject(subject: string): Promise<AppUserRow | null> {
    const row = await this.db
      .prepare(`SELECT * FROM app_users WHERE auth_subject = ? AND deleted_at IS NULL`)
      .bind(subject)
      .first<Row>();
    return row ? mapUser(row) : null;
  }

  async updateUser(
    userId: string,
    patch: Partial<Pick<AppUserRow, "full_name" | "password_hash" | "email_verified_at" | "requires_password_reset">>
  ): Promise<AppUserRow | null> {
    const current = await this.getUserById(userId);
    if (!current) return null;
    const now = nowIso();
    await this.db
      .prepare(
        `UPDATE app_users
         SET full_name = ?, password_hash = ?, email_verified_at = ?, requires_password_reset = ?, updated_at = ?
         WHERE id = ? AND deleted_at IS NULL`
      )
      .bind(
        patch.full_name !== undefined ? patch.full_name : current.full_name,
        patch.password_hash !== undefined ? patch.password_hash : current.password_hash,
        patch.email_verified_at !== undefined ? patch.email_verified_at : current.email_verified_at,
        patch.requires_password_reset !== undefined
          ? patch.requires_password_reset
            ? 1
            : 0
          : current.requires_password_reset
            ? 1
            : 0,
        now,
        userId
      )
      .run();
    return this.getUserById(userId);
  }

  async deleteAccountCascade(userId: string): Promise<{ deleted: boolean; storagePaths: string[] }> {
    const docRows = await this.db
      .prepare(`SELECT storage_path FROM documents WHERE user_id = ?`)
      .bind(userId)
      .all<{ storage_path: string }>();
    const storagePaths = (docRows.results ?? []).map((r) => r.storage_path);
    const res = await this.db.prepare(`DELETE FROM app_users WHERE id = ?`).bind(userId).run();
    return {
      deleted: (res.meta.changes ?? 0) > 0,
      storagePaths,
    };
  }

  async createSession(input: CreateSessionInput & { id?: string }): Promise<AuthSessionRow> {
    const id = input.id ?? crypto.randomUUID();
    const now = nowIso();
    await this.db
      .prepare(
        `INSERT INTO auth_sessions (
          id, user_id, token_hash, user_agent_label, ip_prefix, expires_at, last_seen_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        input.user_id,
        input.token_hash,
        input.user_agent_label ?? null,
        input.ip_prefix ?? null,
        input.expires_at,
        now,
        now
      )
      .run();
    const row = await this.db.prepare(`SELECT * FROM auth_sessions WHERE id = ?`).bind(id).first<Row>();
    if (!row) throw new Error("Failed to create session");
    return mapSession(row);
  }

  async getActiveSessionByTokenHash(tokenHash: string): Promise<{ session: AuthSessionRow; user: AppUserRow } | null> {
    const now = nowIso();
    const sRow = await this.db
      .prepare(
        `SELECT * FROM auth_sessions
         WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > ?`
      )
      .bind(tokenHash, now)
      .first<Row>();
    if (!sRow) return null;
    const session = mapSession(sRow);
    const user = await this.getUserById(session.user_id);
    if (!user) return null;
    return { session, user };
  }

  async touchSession(sessionId: string): Promise<void> {
    await this.db
      .prepare(`UPDATE auth_sessions SET last_seen_at = ? WHERE id = ?`)
      .bind(nowIso(), sessionId)
      .run();
  }

  async listUserSessions(userId: string): Promise<AuthSessionRow[]> {
    const res = await this.db
      .prepare(`SELECT * FROM auth_sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 20`)
      .bind(userId)
      .all<Row>();
    return (res.results ?? []).map(mapSession);
  }

  async revokeSession(userId: string, sessionId: string): Promise<boolean> {
    const res = await this.db
      .prepare(`UPDATE auth_sessions SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL`)
      .bind(nowIso(), sessionId, userId)
      .run();
    return (res.meta.changes ?? 0) > 0;
  }

  async revokeAllUserSessions(userId: string, exceptSessionId?: string): Promise<number> {
    const now = nowIso();
    const res = exceptSessionId
      ? await this.db
          .prepare(
            `UPDATE auth_sessions SET revoked_at = ?
             WHERE user_id = ? AND id != ? AND revoked_at IS NULL`
          )
          .bind(now, userId, exceptSessionId)
          .run()
      : await this.db
          .prepare(
            `UPDATE auth_sessions SET revoked_at = ?
             WHERE user_id = ? AND revoked_at IS NULL`
          )
          .bind(now, userId)
          .run();
    return res.meta.changes ?? 0;
  }

  async createAuthToken(input: CreateTokenInput & { id?: string }): Promise<AuthTokenRow> {
    const id = input.id ?? crypto.randomUUID();
    const now = nowIso();
    await this.db
      .prepare(
        `INSERT INTO auth_tokens (id, user_id, purpose, token_hash, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(id, input.user_id, input.purpose, input.token_hash, input.expires_at, now)
      .run();
    const row = await this.db.prepare(`SELECT * FROM auth_tokens WHERE id = ?`).bind(id).first<Row>();
    if (!row) throw new Error("Failed to create auth token");
    return mapToken(row);
  }

  async consumeAuthToken(tokenHash: string, purpose: AuthTokenRow["purpose"]): Promise<AuthTokenRow | null> {
    const now = nowIso();
    const row = await this.db
      .prepare(
        `SELECT * FROM auth_tokens
         WHERE token_hash = ? AND purpose = ? AND used_at IS NULL AND expires_at > ?`
      )
      .bind(tokenHash, purpose, now)
      .first<Row>();
    if (!row) return null;

    const updateRes = await this.db
      .prepare(
        `UPDATE auth_tokens SET used_at = ?
         WHERE id = ? AND used_at IS NULL`
      )
      .bind(now, String(row.id))
      .run();
    if ((updateRes.meta.changes ?? 0) === 0) return null;

    const updated = await this.db.prepare(`SELECT * FROM auth_tokens WHERE id = ?`).bind(String(row.id)).first<Row>();
    return updated ? mapToken(updated) : null;
  }

  async getPreferences(userId: string): Promise<UserPreferencesRow> {
    const row = await this.db
      .prepare(`SELECT * FROM user_preferences WHERE user_id = ?`)
      .bind(userId)
      .first<Row>();
    if (row) return mapPrefs(row);
    const now = nowIso();
    await this.db
      .prepare(
        `INSERT OR IGNORE INTO user_preferences (user_id, retention_days, minimize_exports, allow_document_ai, updated_at)
         VALUES (?, 90, 1, 0, ?)`
      )
      .bind(userId, now)
      .run();
    const created = await this.db
      .prepare(`SELECT * FROM user_preferences WHERE user_id = ?`)
      .bind(userId)
      .first<Row>();
    return created
      ? mapPrefs(created)
      : {
          user_id: userId,
          retention_days: 90,
          minimize_exports: true,
          allow_document_ai: false,
          updated_at: now,
        };
  }

  async upsertPreferences(
    userId: string,
    patch: Partial<Pick<UserPreferencesRow, "retention_days" | "minimize_exports" | "allow_document_ai">>
  ): Promise<UserPreferencesRow> {
    const current = await this.getPreferences(userId);
    const now = nowIso();
    const retention = patch.retention_days ?? current.retention_days;
    const minimize = patch.minimize_exports ?? current.minimize_exports;
    const allowAi = patch.allow_document_ai ?? current.allow_document_ai;
    await this.db
      .prepare(
        `INSERT INTO user_preferences (user_id, retention_days, minimize_exports, allow_document_ai, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           retention_days = excluded.retention_days,
           minimize_exports = excluded.minimize_exports,
           allow_document_ai = excluded.allow_document_ai,
           updated_at = excluded.updated_at`
      )
      .bind(userId, retention, minimize ? 1 : 0, allowAi ? 1 : 0, now)
      .run();
    return this.getPreferences(userId);
  }

  async recordConsent(input: {
    user_id: string;
    scan_id?: string | null;
    consent_type: ConsentType;
    authority_basis: ConsentRow["authority_basis"];
    statement: string;
    granted: boolean;
  }): Promise<ConsentRow> {
    const id = crypto.randomUUID();
    const now = nowIso();
    await this.db
      .prepare(
        `INSERT INTO consents (id, user_id, scan_id, consent_type, authority_basis, statement, granted, granted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        input.user_id,
        input.scan_id ?? null,
        input.consent_type,
        input.authority_basis,
        input.statement,
        input.granted ? 1 : 0,
        now
      )
      .run();
    const row = await this.db.prepare(`SELECT * FROM consents WHERE id = ?`).bind(id).first<Row>();
    if (!row) throw new Error("Failed to record consent");
    return mapConsent(row);
  }

  async listConsents(userId: string): Promise<ConsentRow[]> {
    const res = await this.db
      .prepare(`SELECT * FROM consents WHERE user_id = ? ORDER BY granted_at DESC`)
      .bind(userId)
      .all<Row>();
    return (res.results ?? []).map(mapConsent);
  }

  async hasActiveConsent(userId: string, consentType: ConsentType, scanId?: string): Promise<boolean> {
    if (scanId) {
      const row = await this.db
        .prepare(
          `SELECT id FROM consents
           WHERE user_id = ? AND consent_type = ? AND scan_id = ? AND granted = 1 AND withdrawn_at IS NULL
           LIMIT 1`
        )
        .bind(userId, consentType, scanId)
        .first<Row>();
      return Boolean(row);
    }
    const row = await this.db
      .prepare(
        `SELECT id FROM consents
         WHERE user_id = ? AND consent_type = ? AND granted = 1 AND withdrawn_at IS NULL
         LIMIT 1`
      )
      .bind(userId, consentType)
      .first<Row>();
    return Boolean(row);
  }

  async withdrawConsent(userId: string, consentId: string): Promise<ConsentRow | null> {
    const row = await this.db
      .prepare(`SELECT * FROM consents WHERE id = ? AND user_id = ?`)
      .bind(consentId, userId)
      .first<Row>();
    if (!row) return null;

    const now = nowIso();
    await this.db
      .prepare(`UPDATE consents SET withdrawn_at = ?, granted = 0 WHERE id = ? AND user_id = ?`)
      .bind(now, consentId, userId)
      .run();

    const scanId = toNullableString(row.scan_id);
    if (scanId) {
      await this.db
        .prepare(
          `UPDATE scans
           SET status = 'cancelled', stage = 'cancelled', stage_detail = 'Consent withdrawn by user',
               cancelled_at = ?, updated_at = ?
           WHERE id = ? AND user_id = ? AND status IN ('pending', 'running')`
        )
        .bind(now, now, scanId, userId)
        .run();

      await this.db
        .prepare(
          `UPDATE scan_jobs
           SET status = 'cancelled', lease_token = NULL, lease_expires_at = NULL, updated_at = ?
           WHERE scan_id = ? AND user_id = ? AND status IN ('queued', 'running')`
        )
        .bind(now, scanId, userId)
        .run();
    } else if (row.consent_type === "identity_scan") {
      await this.db
        .prepare(
          `UPDATE scans
           SET status = 'cancelled', stage = 'cancelled', stage_detail = 'Identity-scan consent withdrawn',
               cancelled_at = ?, updated_at = ?
           WHERE user_id = ? AND status IN ('pending', 'running')`
        )
        .bind(now, now, userId)
        .run();

      await this.db
        .prepare(
          `UPDATE scan_jobs
           SET status = 'cancelled', lease_token = NULL, lease_expires_at = NULL, updated_at = ?
           WHERE user_id = ? AND status IN ('queued', 'running')`
        )
        .bind(now, userId)
        .run();
    }

    const updated = await this.db.prepare(`SELECT * FROM consents WHERE id = ?`).bind(consentId).first<Row>();
    return updated ? mapConsent(updated) : null;
  }

  async createScanWithConsentAndJob(
    input: CreateScanInput
  ): Promise<{ scan: ScanRow; consent: ConsentRow; job: ScanJobRow }> {
    const scanId = crypto.randomUUID();
    const consentId = crypto.randomUUID();
    const jobId = crypto.randomUUID();
    const now = nowIso();
    const stageDetail = "Queued for background scan";

    await this.db.batch([
      this.db
        .prepare(
          `INSERT INTO scans (
            id, user_id, subject_name, handles, profile_links, context,
            authority_basis, status, stage, stage_detail, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 'queued', ?, ?, ?)`
        )
        .bind(
          scanId,
          input.user_id,
          input.subject_name,
          JSON.stringify(input.handles),
          JSON.stringify(input.profile_links),
          input.context ?? null,
          input.authority_basis,
          stageDetail,
          now,
          now
        ),
      this.db
        .prepare(
          `INSERT INTO consents (
            id, user_id, scan_id, consent_type, authority_basis, statement, granted, granted_at
          ) VALUES (?, ?, ?, 'identity_scan', ?, ?, 1, ?)`
        )
        .bind(consentId, input.user_id, scanId, input.authority_basis, input.consent_statement, now),
      this.db
        .prepare(
          `INSERT INTO scan_jobs (
            id, scan_id, user_id, status, attempt_count, max_attempts, available_at, created_at, updated_at
          ) VALUES (?, ?, ?, 'queued', 0, 3, ?, ?, ?)`
        )
        .bind(jobId, scanId, input.user_id, now, now, now),
    ]);

    const scanRow = await this.db.prepare(`SELECT * FROM scans WHERE id = ?`).bind(scanId).first<Row>();
    const consentRow = await this.db.prepare(`SELECT * FROM consents WHERE id = ?`).bind(consentId).first<Row>();
    const jobRow = await this.db.prepare(`SELECT * FROM scan_jobs WHERE id = ?`).bind(jobId).first<Row>();
    if (!scanRow || !consentRow || !jobRow) {
      throw new Error("Failed to read created scan bundle");
    }
    return {
      scan: mapScan(scanRow),
      consent: mapConsent(consentRow),
      job: mapJob(jobRow),
    };
  }

  async listScans(userId: string, limit = 50): Promise<ScanRow[]> {
    const res = await this.db
      .prepare(`SELECT * FROM scans WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`)
      .bind(userId, Math.max(1, Math.min(200, limit)))
      .all<Row>();
    return (res.results ?? []).map(mapScan);
  }

  async getScan(
    userId: string,
    scanId: string
  ): Promise<{ scan: ScanRow; job: ScanJobRow | null; reportId: string | null } | null> {
    const scanRow = await this.db
      .prepare(`SELECT * FROM scans WHERE id = ? AND user_id = ?`)
      .bind(scanId, userId)
      .first<Row>();
    if (!scanRow) return null;

    const [jobRow, reportRow] = await Promise.all([
      this.db.prepare(`SELECT * FROM scan_jobs WHERE scan_id = ? AND user_id = ?`).bind(scanId, userId).first<Row>(),
      this.db.prepare(`SELECT id FROM reports WHERE scan_id = ? AND user_id = ?`).bind(scanId, userId).first<Row>(),
    ]);
    return {
      scan: mapScan(scanRow),
      job: jobRow ? mapJob(jobRow) : null,
      reportId: reportRow ? String(reportRow.id) : null,
    };
  }

  async deleteScan(userId: string, scanId: string): Promise<boolean> {
    const res = await this.db
      .prepare(`DELETE FROM scans WHERE id = ? AND user_id = ?`)
      .bind(scanId, userId)
      .run();
    return (res.meta.changes ?? 0) > 0;
  }

  async cancelScan(userId: string, scanId: string): Promise<{ scan: ScanRow; job: ScanJobRow | null } | null> {
    const existing = await this.getScan(userId, scanId);
    if (!existing) return null;
    if (existing.scan.status !== "pending" && existing.scan.status !== "running") {
      return { scan: existing.scan, job: existing.job };
    }
    const now = nowIso();
    await this.db.batch([
      this.db
        .prepare(
          `UPDATE scans
           SET status = 'cancelled', stage = 'cancelled', stage_detail = 'Cancelled by user',
               cancelled_at = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`
        )
        .bind(now, now, scanId, userId),
      this.db
        .prepare(
          `UPDATE scan_jobs
           SET status = 'cancelled', lease_token = NULL, lease_expires_at = NULL, updated_at = ?
           WHERE scan_id = ? AND user_id = ?`
        )
        .bind(now, scanId, userId),
    ]);
    const refreshed = await this.getScan(userId, scanId);
    return refreshed ? { scan: refreshed.scan, job: refreshed.job } : null;
  }

  async retryScan(userId: string, scanId: string): Promise<{ scan: ScanRow; job: ScanJobRow } | null> {
    const existing = await this.getScan(userId, scanId);
    if (!existing) return null;
    const hasConsent = await this.hasActiveConsent(userId, "identity_scan", scanId);
    if (!hasConsent) {
      throw new Error("CONSENT_WITHDRAWN");
    }
    const now = nowIso();
    const jobId = existing.job?.id ?? crypto.randomUUID();

    await this.db.batch([
      this.db
        .prepare(
          `UPDATE scans
           SET status = 'pending', stage = 'queued', stage_detail = 'Re-queued for background worker',
               error = NULL, cancelled_at = NULL, updated_at = ?
           WHERE id = ? AND user_id = ?`
        )
        .bind(now, scanId, userId),
      existing.job
        ? this.db
            .prepare(
              `UPDATE scan_jobs
               SET status = 'queued', available_at = ?, lease_token = NULL, lease_expires_at = NULL,
                   last_error = NULL, updated_at = ?
               WHERE id = ? AND user_id = ?`
            )
            .bind(now, now, existing.job.id, userId)
        : this.db
            .prepare(
              `INSERT INTO scan_jobs (
                id, scan_id, user_id, status, attempt_count, max_attempts, available_at, created_at, updated_at
              ) VALUES (?, ?, ?, 'queued', 0, 3, ?, ?, ?)`
            )
            .bind(jobId, scanId, userId, now, now, now),
    ]);

    const refreshed = await this.getScan(userId, scanId);
    if (!refreshed || !refreshed.job) throw new Error("Failed to re-queue scan");
    return { scan: refreshed.scan, job: refreshed.job };
  }

  async claimNextJob(workerId: string, leaseSeconds: number): Promise<ScanJobRow | null> {
    const now = nowIso();
    const leaseExpires = addSecondsIso(leaseSeconds);

    const candidate = await this.db
      .prepare(
        `SELECT j.id FROM scan_jobs j
         INNER JOIN scans s ON s.id = j.scan_id AND s.user_id = j.user_id
         WHERE ((j.status = 'queued' AND j.available_at <= ?)
             OR (j.status = 'running' AND j.lease_expires_at IS NOT NULL AND j.lease_expires_at <= ?))
           AND j.attempt_count < j.max_attempts
           AND s.status IN ('pending', 'running')
           AND EXISTS (
             SELECT 1 FROM consents c
             WHERE c.user_id = j.user_id AND c.scan_id = j.scan_id
               AND c.consent_type = 'identity_scan' AND c.granted = 1 AND c.withdrawn_at IS NULL
           )
         ORDER BY j.available_at ASC
         LIMIT 1`
      )
      .bind(now, now)
      .first<{ id: string }>();

    if (!candidate) return null;

    const leaseToken = crypto.randomUUID();
    const claimRes = await this.db
      .prepare(
        `UPDATE scan_jobs
         SET status = 'running', attempt_count = attempt_count + 1, lease_token = ?,
             lease_expires_at = ?, heartbeat_at = ?, worker_id = ?, updated_at = ?
         WHERE id = ?
           AND ((status = 'queued' AND available_at <= ?)
             OR (status = 'running' AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?))`
      )
      .bind(leaseToken, leaseExpires, now, workerId, now, candidate.id, now, now)
      .run();

    if ((claimRes.meta.changes ?? 0) === 0) return null;
    const row = await this.db.prepare(`SELECT * FROM scan_jobs WHERE id = ?`).bind(candidate.id).first<Row>();
    return row ? mapJob(row) : null;
  }

  /**
   * Acquires or refreshes a short fenced lease for a single stage executed inside Cloudflare Queues.
   * Increments attempt_count only on initial claim ('queued' or expired lease), never across normal stage hops.
   */
  async acquireQueueStageLease(
    jobId: string,
    scanId: string,
    userId: string,
    workerId: string,
    leaseSeconds: number
  ): Promise<{ job: ScanJobRow; scan: ScanRow } | null> {
    const now = nowIso();
    const leaseExpires = addSecondsIso(leaseSeconds);
    const leaseToken = crypto.randomUUID();

    const row = await this.db
      .prepare(
        `SELECT j.*, s.status AS scan_status FROM scan_jobs j
         INNER JOIN scans s ON s.id = j.scan_id AND s.user_id = j.user_id
         WHERE j.id = ? AND j.scan_id = ? AND j.user_id = ?
           AND j.status IN ('queued', 'running')
           AND s.status IN ('pending', 'running')
           AND EXISTS (
             SELECT 1 FROM consents c
             WHERE c.user_id = j.user_id AND c.scan_id = j.scan_id
               AND c.consent_type = 'identity_scan' AND c.granted = 1 AND c.withdrawn_at IS NULL
           )`
      )
      .bind(jobId, scanId, userId)
      .first<Row>();

    if (!row) return null;

    const wasQueuedOrExpired =
      row.status === "queued" || (typeof row.lease_expires_at === "string" && row.lease_expires_at <= now);
    const incrementAttempt = wasQueuedOrExpired ? 1 : 0;

    await this.db
      .prepare(
        `UPDATE scan_jobs
         SET status = 'running',
             attempt_count = attempt_count + ?,
             lease_token = ?,
             lease_expires_at = ?,
             heartbeat_at = ?,
             worker_id = ?,
             updated_at = ?
         WHERE id = ? AND status IN ('queued', 'running')`
      )
      .bind(incrementAttempt, leaseToken, leaseExpires, now, workerId, now, jobId)
      .run();

    const [updatedJob, updatedScan] = await Promise.all([
      this.db.prepare(`SELECT * FROM scan_jobs WHERE id = ?`).bind(jobId).first<Row>(),
      this.db.prepare(`SELECT * FROM scans WHERE id = ? AND user_id = ?`).bind(scanId, userId).first<Row>(),
    ]);
    if (!updatedJob || !updatedScan) return null;
    return { job: mapJob(updatedJob), scan: mapScan(updatedScan) };
  }

  async heartbeatJob(jobId: string, leaseToken: string, leaseSeconds: number): Promise<boolean> {
    const now = nowIso();
    const leaseExpires = addSecondsIso(leaseSeconds);
    const res = await this.db
      .prepare(
        `UPDATE scan_jobs
         SET heartbeat_at = ?, lease_expires_at = ?, updated_at = ?
         WHERE id = ? AND lease_token = ? AND status = 'running'`
      )
      .bind(now, leaseExpires, now, jobId, leaseToken)
      .run();
    return (res.meta.changes ?? 0) > 0;
  }

  async isJobFenced(jobId: string, leaseToken: string): Promise<boolean> {
    const row = await this.db
      .prepare(
        `SELECT j.id FROM scan_jobs j
         INNER JOIN scans s ON s.id = j.scan_id AND s.user_id = j.user_id
         WHERE j.id = ? AND j.lease_token = ? AND j.status = 'running'
           AND s.status IN ('pending', 'running')
           AND EXISTS (
             SELECT 1 FROM consents c
             WHERE c.user_id = j.user_id AND c.scan_id = j.scan_id
               AND c.consent_type = 'identity_scan' AND c.granted = 1 AND c.withdrawn_at IS NULL
           )`
      )
      .bind(jobId, leaseToken)
      .first<Row>();
    return !row;
  }

  async getScanForWorker(scanId: string, userId: string, jobId: string, leaseToken: string): Promise<ScanRow | null> {
    if (await this.isJobFenced(jobId, leaseToken)) return null;
    const row = await this.db
      .prepare(`SELECT * FROM scans WHERE id = ? AND user_id = ?`)
      .bind(scanId, userId)
      .first<Row>();
    return row ? mapScan(row) : null;
  }

  async updateScanStageFenced(
    scanId: string,
    userId: string,
    jobId: string,
    leaseToken: string,
    patch: { status?: ScanStatus; stage?: ScanStage; stage_detail?: string | null }
  ): Promise<boolean> {
    if (await this.isJobFenced(jobId, leaseToken)) return false;
    const current = await this.db
      .prepare(`SELECT status, stage, stage_detail FROM scans WHERE id = ? AND user_id = ?`)
      .bind(scanId, userId)
      .first<{ status: ScanStatus; stage: ScanStage; stage_detail: string | null }>();
    if (!current) return false;
    const res = await this.db
      .prepare(
        `UPDATE scans
         SET status = ?, stage = ?, stage_detail = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
      .bind(
        patch.status ?? current.status,
        patch.stage ?? current.stage,
        patch.stage_detail !== undefined ? patch.stage_detail : current.stage_detail,
        nowIso(),
        scanId,
        userId
      )
      .run();
    return (res.meta.changes ?? 0) > 0;
  }

  async saveEvidenceAndSearchLogFenced(
    scanId: string,
    userId: string,
    jobId: string,
    leaseToken: string,
    evidenceInputs: NewEvidenceInput[],
    searchLogInputs: NewSearchLogInput[]
  ): Promise<boolean> {
    if (await this.isJobFenced(jobId, leaseToken)) return false;

    const now = nowIso();
    const statements: D1PreparedStatement[] = [];

    for (const ev of evidenceInputs) {
      const id = crypto.randomUUID();
      statements.push(
        this.db
          .prepare(
            `INSERT INTO source_evidence (
              id, scan_id, user_id, url, title, excerpt, source_type, query, relevance,
              retrieved_at, created_at, match_status, match_quotes, match_conflicting, resolution_status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unreviewed', '[]', '[]', 'open')`
          )
          .bind(
            id,
            scanId,
            userId,
            ev.url,
            ev.title,
            ev.excerpt ?? null,
            ev.source_type,
            ev.query ?? null,
            ev.relevance ?? null,
            now,
            now
          )
      );
    }

    for (const log of searchLogInputs) {
      statements.push(
        this.db
          .prepare(
            `INSERT INTO search_log (
              id, scan_id, user_id, source, query, result_count, outcome, duration_ms, detail, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            crypto.randomUUID(),
            scanId,
            userId,
            log.source,
            log.query ?? null,
            log.result_count,
            log.outcome,
            log.duration_ms ?? null,
            log.detail ?? null,
            now
          )
      );
    }

    if (statements.length > 0) {
      await this.db.batch(statements);
    }

    return true;
  }

  async getEvidenceForScan(userId: string, scanId: string): Promise<EvidenceRow[]> {
    const res = await this.db
      .prepare(`SELECT * FROM source_evidence WHERE scan_id = ? AND user_id = ? ORDER BY created_at ASC`)
      .bind(scanId, userId)
      .all<Row>();
    return (res.results ?? []).map(mapEvidence);
  }

  async saveFindingsFenced(
    scanId: string,
    userId: string,
    jobId: string,
    leaseToken: string,
    agent: AgentName,
    findings: NewFindingInput[]
  ): Promise<boolean> {
    if (await this.isJobFenced(jobId, leaseToken)) return false;
    const now = nowIso();
    const statements: D1PreparedStatement[] = [];

    for (const f of findings) {
      const findingId = crypto.randomUUID();
      statements.push(
        this.db
          .prepare(
            `INSERT INTO agent_findings (
              id, scan_id, user_id, agent, finding_type, title, description,
              severity, confidence, needs_review, data, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            findingId,
            scanId,
            userId,
            agent,
            f.finding_type,
            f.title,
            f.description ?? null,
            f.severity,
            f.confidence,
            f.needs_review ? 1 : 0,
            JSON.stringify(f.data ?? {}),
            now
          )
      );

      for (const evId of f.evidence_ids ?? []) {
        statements.push(
          this.db
            .prepare(
              `INSERT OR IGNORE INTO finding_evidence (finding_id, evidence_id, scan_id, user_id)
               VALUES (?, ?, ?, ?)`
            )
            .bind(findingId, evId, scanId, userId)
        );
      }
    }

    if (statements.length > 0) {
      await this.db.batch(statements);
    }

    return true;
  }

  async applyMatchClassificationsFenced(
    scanId: string,
    userId: string,
    jobId: string,
    leaseToken: string,
    patches: MatchClassificationPatch[]
  ): Promise<boolean> {
    if (await this.isJobFenced(jobId, leaseToken)) return false;
    if (patches.length === 0) return true;
    const now = nowIso();
    const statements = patches.map((p) =>
      this.db
        .prepare(
          `UPDATE source_evidence
           SET match_status = ?, match_quotes = ?, match_conflicting = ?,
               match_notes = ?, match_similarity = ?, match_reviewed_by = 'agent', match_reviewed_at = ?
           WHERE id = ? AND scan_id = ? AND user_id = ?
             AND (match_reviewed_by IS NULL OR match_reviewed_by != 'user')`
        )
        .bind(
          p.status,
          JSON.stringify(p.matching_quotes ?? []),
          JSON.stringify(p.conflicting_quotes ?? []),
          p.reasoning ?? null,
          p.similarity ?? null,
          now,
          p.evidence_id,
          scanId,
          userId
        )
    );
    await this.db.batch(statements);
    return true;
  }

  async getFindingsForScan(userId: string, scanId: string): Promise<FindingRow[]> {
    const [fRes, feRes] = await Promise.all([
      this.db
        .prepare(`SELECT * FROM agent_findings WHERE scan_id = ? AND user_id = ? ORDER BY created_at ASC`)
        .bind(scanId, userId)
        .all<Row>(),
      this.db
        .prepare(`SELECT finding_id, evidence_id FROM finding_evidence WHERE scan_id = ? AND user_id = ?`)
        .bind(scanId, userId)
        .all<{ finding_id: string; evidence_id: string }>(),
    ]);

    const mapByFinding = new Map<string, string[]>();
    for (const row of feRes.results ?? []) {
      const list = mapByFinding.get(row.finding_id) ?? [];
      list.push(row.evidence_id);
      mapByFinding.set(row.finding_id, list);
    }

    return (fRes.results ?? []).map((r) => mapFinding(r, mapByFinding.get(String(r.id)) ?? []));
  }

  async getDocumentsForScan(userId: string, scanId: string): Promise<DocumentRow[]> {
    const res = await this.db
      .prepare(`SELECT * FROM documents WHERE scan_id = ? AND user_id = ? ORDER BY created_at DESC`)
      .bind(scanId, userId)
      .all<Row>();
    return (res.results ?? []).map(mapDocument);
  }

  async upsertReportAndCompleteScanFenced(
    scanId: string,
    userId: string,
    jobId: string,
    leaseToken: string,
    input: {
      shadow_score: number;
      score_breakdown: ScoreBreakdown;
      summary: string;
      narrative: string | null;
      narrative_error: string | null;
      recommended_actions: RecommendedAction[];
      uncertainty_notes: string | null;
    }
  ): Promise<boolean> {
    if (await this.isJobFenced(jobId, leaseToken)) return false;
    const now = nowIso();
    const existing = await this.db
      .prepare(`SELECT id FROM reports WHERE scan_id = ? AND user_id = ?`)
      .bind(scanId, userId)
      .first<{ id: string }>();
    const reportId = existing?.id ?? crypto.randomUUID();

    await this.db.batch([
      existing
        ? this.db
            .prepare(
              `UPDATE reports
               SET shadow_score = ?, score_breakdown = ?, summary = ?, narrative = ?,
                   narrative_error = ?, recommended_actions = ?, uncertainty_notes = ?
               WHERE id = ? AND user_id = ?`
            )
            .bind(
              input.shadow_score,
              JSON.stringify(input.score_breakdown),
              input.summary,
              input.narrative,
              input.narrative_error,
              JSON.stringify(input.recommended_actions),
              input.uncertainty_notes,
              reportId,
              userId
            )
        : this.db
            .prepare(
              `INSERT INTO reports (
                id, scan_id, user_id, shadow_score, score_breakdown, summary,
                narrative, narrative_error, recommended_actions, uncertainty_notes, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(
              reportId,
              scanId,
              userId,
              input.shadow_score,
              JSON.stringify(input.score_breakdown),
              input.summary,
              input.narrative,
              input.narrative_error,
              JSON.stringify(input.recommended_actions),
              input.uncertainty_notes,
              now
            ),
      this.db
        .prepare(
          `UPDATE scans
           SET status = 'completed', stage = 'done', stage_detail = 'Report generated',
               shadow_score = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`
        )
        .bind(input.shadow_score, now, scanId, userId),
      this.db
        .prepare(
          `UPDATE scan_jobs
           SET status = 'completed', lease_token = NULL, lease_expires_at = NULL, updated_at = ?
           WHERE id = ? AND user_id = ?`
        )
        .bind(now, jobId, userId),
    ]);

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
  ): Promise<void> {
    if (await this.isJobFenced(jobId, leaseToken)) return;
    const row = await this.db.prepare(`SELECT * FROM scan_jobs WHERE id = ?`).bind(jobId).first<Row>();
    if (!row) return;
    const now = nowIso();
    const attemptCount = Number(row.attempt_count ?? 1);
    const maxAttempts = Number(row.max_attempts ?? 3);
    const truncated = errorMessage.slice(0, 1000);

    if (attemptCount < maxAttempts && backoffSeconds > 0) {
      const availableAt = addSecondsIso(backoffSeconds);
      await this.db.batch([
        this.db
          .prepare(
            `UPDATE scan_jobs
             SET status = 'queued', available_at = ?, lease_token = NULL, lease_expires_at = NULL,
                 last_error = ?, updated_at = ?
             WHERE id = ?`
          )
          .bind(availableAt, truncated, now, jobId),
        this.db
          .prepare(
            `UPDATE scans
             SET status = 'pending', stage = ?, stage_detail = ?, updated_at = ?
             WHERE id = ? AND user_id = ?`
          )
          .bind(stage, `Retry ${attemptCount}/${maxAttempts} scheduled`, now, scanId, userId),
      ]);
      return;
    }

    await this.db.batch([
      this.db
        .prepare(
          `UPDATE scan_jobs
           SET status = 'failed', lease_token = NULL, lease_expires_at = NULL, last_error = ?, updated_at = ?
           WHERE id = ?`
        )
        .bind(truncated, now, jobId),
      this.db
        .prepare(
          `UPDATE scans
           SET status = 'failed', stage = ?, stage_detail = NULL, error = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`
        )
        .bind(stage, `Failed during ${stage}: ${truncated}`.slice(0, 1000), now, scanId, userId),
    ]);
  }

  async getSearchLogsForScan(userId: string, scanId: string): Promise<SearchLogRow[]> {
    const res = await this.db
      .prepare(`SELECT * FROM search_log WHERE scan_id = ? AND user_id = ? ORDER BY created_at ASC`)
      .bind(scanId, userId)
      .all<Row>();
    return (res.results ?? []).map(mapSearchLog);
  }

  async getEvidenceById(userId: string, evidenceId: string): Promise<EvidenceRow | null> {
    const row = await this.db
      .prepare(`SELECT * FROM source_evidence WHERE id = ? AND user_id = ?`)
      .bind(evidenceId, userId)
      .first<Row>();
    return row ? mapEvidence(row) : null;
  }

  async updateEvidenceReview(
    userId: string,
    evidenceId: string,
    patch: { match_status?: MatchStatus; resolution_status?: ResolutionStatus; resolution_note?: string | null }
  ): Promise<{ evidence: EvidenceRow; shadow_score: number; breakdown: ScoreBreakdown } | null> {
    const existing = await this.getEvidenceById(userId, evidenceId);
    if (!existing) return null;
    const now = nowIso();
    const nextMatchStatus = patch.match_status ?? existing.match_status;
    const nextResStatus = patch.resolution_status ?? existing.resolution_status;
    const nextResNote = patch.resolution_note !== undefined ? patch.resolution_note : existing.resolution_note;

    await this.db
      .prepare(
        `UPDATE source_evidence
         SET match_status = ?,
             match_reviewed_by = ?,
             match_reviewed_at = ?,
             resolution_status = ?,
             resolution_note = ?,
             resolved_at = ?
         WHERE id = ? AND user_id = ?`
      )
      .bind(
        nextMatchStatus,
        patch.match_status !== undefined ? "user" : existing.match_reviewed_by,
        patch.match_status !== undefined ? now : existing.match_reviewed_at,
        nextResStatus,
        nextResNote,
        patch.resolution_status !== undefined
          ? nextResStatus === "resolved"
            ? now
            : null
          : existing.resolved_at,
        evidenceId,
        userId
      )
      .run();

    const [allEv, allFindings, allDocs] = await Promise.all([
      this.getEvidenceForScan(userId, existing.scan_id),
      this.getFindingsForScan(userId, existing.scan_id),
      this.getDocumentsForScan(userId, existing.scan_id),
    ]);
    const score = computeShadowScore(allFindings, allDocs, allEv);

    const reportRow = await this.db
      .prepare(`SELECT id FROM reports WHERE scan_id = ? AND user_id = ?`)
      .bind(existing.scan_id, userId)
      .first<{ id: string }>();
    if (reportRow) {
      await this.db.batch([
        this.db
          .prepare(`UPDATE reports SET shadow_score = ?, score_breakdown = ? WHERE id = ? AND user_id = ?`)
          .bind(score.score, JSON.stringify(score.breakdown), reportRow.id, userId),
        this.db
          .prepare(`UPDATE scans SET shadow_score = ?, updated_at = ? WHERE id = ? AND user_id = ?`)
          .bind(score.score, now, existing.scan_id, userId),
      ]);
    }

    const updatedEv = await this.getEvidenceById(userId, evidenceId);
    if (!updatedEv) return null;
    return {
      evidence: updatedEv,
      shadow_score: score.score,
      breakdown: score.breakdown,
    };
  }

  async listAllUserEvidence(userId: string): Promise<EvidenceRow[]> {
    const res = await this.db
      .prepare(`SELECT * FROM source_evidence WHERE user_id = ? ORDER BY retrieved_at DESC LIMIT 500`)
      .bind(userId)
      .all<Row>();
    return (res.results ?? []).map(mapEvidence);
  }

  async listDocuments(userId: string, scanId?: string): Promise<DocumentRow[]> {
    const res = scanId
      ? await this.db
          .prepare(`SELECT * FROM documents WHERE user_id = ? AND scan_id = ? ORDER BY created_at DESC`)
          .bind(userId, scanId)
          .all<Row>()
      : await this.db
          .prepare(`SELECT * FROM documents WHERE user_id = ? ORDER BY created_at DESC`)
          .bind(userId)
          .all<Row>();
    return (res.results ?? []).map(mapDocument);
  }

  async getDocument(userId: string, docId: string): Promise<DocumentRow | null> {
    const row = await this.db
      .prepare(`SELECT * FROM documents WHERE id = ? AND user_id = ?`)
      .bind(docId, userId)
      .first<Row>();
    return row ? mapDocument(row) : null;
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
    const id = input.id ?? crypto.randomUUID();
    const now = nowIso();
    await this.db
      .prepare(
        `INSERT INTO documents (
          id, user_id, scan_id, storage_path, sha256, original_filename, mime_type, file_size, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
      )
      .bind(
        id,
        userId,
        input.scan_id ?? null,
        input.storage_path,
        input.sha256 ?? null,
        input.original_filename,
        input.mime_type,
        input.file_size,
        now
      )
      .run();
    const created = await this.getDocument(userId, id);
    if (!created) throw new Error("Failed to create document");
    return created;
  }

  async updateDocument(
    userId: string,
    docId: string,
    patch: Partial<Pick<DocumentRow, "status" | "analysis" | "error">>
  ): Promise<DocumentRow | null> {
    const current = await this.getDocument(userId, docId);
    if (!current) return null;
    await this.db
      .prepare(
        `UPDATE documents
         SET status = ?, analysis = ?, error = ?
         WHERE id = ? AND user_id = ?`
      )
      .bind(
        patch.status ?? current.status,
        patch.analysis !== undefined ? (patch.analysis ? JSON.stringify(patch.analysis) : null) : current.analysis ? JSON.stringify(current.analysis) : null,
        patch.error !== undefined ? patch.error : current.error,
        docId,
        userId
      )
      .run();
    return this.getDocument(userId, docId);
  }

  async deleteDocument(userId: string, docId: string): Promise<{ deleted: boolean; storage_path: string | null }> {
    const doc = await this.getDocument(userId, docId);
    if (!doc) return { deleted: false, storage_path: null };
    const res = await this.db
      .prepare(`DELETE FROM documents WHERE id = ? AND user_id = ?`)
      .bind(docId, userId)
      .run();
    return {
      deleted: (res.meta.changes ?? 0) > 0,
      storage_path: doc.storage_path,
    };
  }

  async listReports(userId: string, scanId?: string): Promise<ReportListItem[]> {
    const sql = scanId
      ? `SELECT r.*, s.subject_name FROM reports r
         INNER JOIN scans s ON s.id = r.scan_id AND s.user_id = r.user_id
         WHERE r.user_id = ? AND r.scan_id = ?
         ORDER BY r.created_at DESC`
      : `SELECT r.*, s.subject_name FROM reports r
         INNER JOIN scans s ON s.id = r.scan_id AND s.user_id = r.user_id
         WHERE r.user_id = ?
         ORDER BY r.created_at DESC`;
    const res = scanId
      ? await this.db.prepare(sql).bind(userId, scanId).all<Row>()
      : await this.db.prepare(sql).bind(userId).all<Row>();
    return (res.results ?? []).map((r) => ({
      ...mapReport(r),
      subject_name: String(r.subject_name),
    }));
  }

  async getReportBundle(userId: string, reportId: string): Promise<ReportBundle | null> {
    const row = await this.db
      .prepare(`SELECT * FROM reports WHERE id = ? AND user_id = ?`)
      .bind(reportId, userId)
      .first<Row>();
    if (!row) return null;
    const report = mapReport(row);
    const [scanRow, evidence, findings, searchLog, documents, consentRow] = await Promise.all([
      this.db.prepare(`SELECT * FROM scans WHERE id = ? AND user_id = ?`).bind(report.scan_id, userId).first<Row>(),
      this.getEvidenceForScan(userId, report.scan_id),
      this.getFindingsForScan(userId, report.scan_id),
      this.getSearchLogsForScan(userId, report.scan_id),
      this.getDocumentsForScan(userId, report.scan_id),
      this.db
        .prepare(`SELECT * FROM consents WHERE scan_id = ? AND user_id = ? ORDER BY granted_at DESC LIMIT 1`)
        .bind(report.scan_id, userId)
        .first<Row>(),
    ]);

    return {
      report,
      scan: scanRow ? mapScan(scanRow) : null,
      evidence,
      findings,
      searchLog,
      documents,
      consent: consentRow ? mapConsent(consentRow) : null,
    };
  }

  async updateReportNarrative(
    userId: string,
    reportId: string,
    patch: { summary: string; narrative: string | null; narrative_error: string | null; recommended_actions: RecommendedAction[] }
  ): Promise<ReportRow | null> {
    const res = await this.db
      .prepare(
        `UPDATE reports
         SET summary = ?, narrative = ?, narrative_error = ?, recommended_actions = ?
         WHERE id = ? AND user_id = ?`
      )
      .bind(
        patch.summary,
        patch.narrative,
        patch.narrative_error,
        JSON.stringify(patch.recommended_actions),
        reportId,
        userId
      )
      .run();
    if ((res.meta.changes ?? 0) === 0) return null;
    const updated = await this.db
      .prepare(`SELECT * FROM reports WHERE id = ? AND user_id = ?`)
      .bind(reportId, userId)
      .first<Row>();
    return updated ? mapReport(updated) : null;
  }

  async listRemediationTasks(userId: string): Promise<RemediationTaskRow[]> {
    const res = await this.db
      .prepare(`SELECT * FROM remediation_tasks WHERE user_id = ? ORDER BY created_at DESC`)
      .bind(userId)
      .all<Row>();
    return (res.results ?? []).map(mapRemediation);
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
    const id = crypto.randomUUID();
    const now = nowIso();
    await this.db
      .prepare(
        `INSERT INTO remediation_tasks (
          id, user_id, scan_id, evidence_id, title, category, priority, status, template_key, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'todo', ?, ?, ?, ?)`
      )
      .bind(
        id,
        userId,
        input.scan_id ?? null,
        input.evidence_id ?? null,
        input.title,
        input.category ?? "privacy_hardening",
        input.priority ?? "medium",
        input.template_key ?? null,
        input.notes ?? null,
        now,
        now
      )
      .run();
    const row = await this.db
      .prepare(`SELECT * FROM remediation_tasks WHERE id = ? AND user_id = ?`)
      .bind(id, userId)
      .first<Row>();
    if (!row) throw new Error("Failed to create remediation task");
    return mapRemediation(row);
  }

  async updateRemediationTask(
    userId: string,
    taskId: string,
    patch: { status?: RemediationStatus; priority?: Severity; notes?: string | null }
  ): Promise<RemediationTaskRow | null> {
    const row = await this.db
      .prepare(`SELECT * FROM remediation_tasks WHERE id = ? AND user_id = ?`)
      .bind(taskId, userId)
      .first<Row>();
    if (!row) return null;
    const current = mapRemediation(row);
    const now = nowIso();
    const nextStatus = patch.status ?? current.status;
    await this.db
      .prepare(
        `UPDATE remediation_tasks
         SET status = ?, priority = ?, notes = ?, completed_at = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
      .bind(
        nextStatus,
        patch.priority ?? current.priority,
        patch.notes !== undefined ? patch.notes : current.notes,
        patch.status ? (nextStatus === "done" ? now : null) : current.completed_at,
        now,
        taskId,
        userId
      )
      .run();
    const updated = await this.db
      .prepare(`SELECT * FROM remediation_tasks WHERE id = ? AND user_id = ?`)
      .bind(taskId, userId)
      .first<Row>();
    return updated ? mapRemediation(updated) : null;
  }

  async deleteRemediationTask(userId: string, taskId: string): Promise<boolean> {
    const res = await this.db
      .prepare(`DELETE FROM remediation_tasks WHERE id = ? AND user_id = ?`)
      .bind(taskId, userId)
      .run();
    return (res.meta.changes ?? 0) > 0;
  }

  async recordAuditEvent(input: {
    user_id?: string | null;
    event_type: string;
    resource_type?: string | null;
    resource_id?: string | null;
    outcome?: "ok" | "denied" | "failed";
    detail?: string | null;
  }): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO audit_events (id, user_id, event_type, resource_type, resource_id, outcome, detail, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        crypto.randomUUID(),
        input.user_id ?? null,
        input.event_type,
        input.resource_type ?? null,
        input.resource_id ?? null,
        input.outcome ?? "ok",
        input.detail ?? null,
        nowIso()
      )
      .run();
  }

  async listAuditEvents(userId: string, limit = 50): Promise<AuditEventRow[]> {
    const res = await this.db
      .prepare(`SELECT * FROM audit_events WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`)
      .bind(userId, Math.max(1, Math.min(200, limit)))
      .all<Row>();
    return (res.results ?? []).map(mapAudit);
  }

  async getProviderMetricsSummary(userId: string): Promise<ProviderMetricsSummary> {
    const [scanRows, sourceRows] = await Promise.all([
      this.db
        .prepare(`SELECT status, COUNT(*) AS cnt FROM scans WHERE user_id = ? GROUP BY status`)
        .bind(userId)
        .all<{ status: ScanStatus; cnt: number }>(),
      this.db
        .prepare(
          `SELECT source,
                  COUNT(*) AS total,
                  SUM(CASE WHEN outcome = 'ok' THEN 1 ELSE 0 END) AS ok_cnt,
                  SUM(CASE WHEN outcome = 'empty' THEN 1 ELSE 0 END) AS empty_cnt,
                  SUM(CASE WHEN outcome = 'failed' THEN 1 ELSE 0 END) AS fail_cnt,
                  AVG(duration_ms) AS avg_ms
           FROM search_log
           WHERE user_id = ?
           GROUP BY source
           ORDER BY total DESC`
        )
        .bind(userId)
        .all<{ source: string; total: number; ok_cnt: number; empty_cnt: number; fail_cnt: number; avg_ms: number | null }>(),
    ]);

    const counts = new Map<string, number>();
    let total = 0;
    for (const r of scanRows.results ?? []) {
      const cnt = Number(r.cnt ?? 0);
      counts.set(String(r.status), cnt);
      total += cnt;
    }

    return {
      total_scans: total,
      completed_scans: counts.get("completed") ?? 0,
      failed_scans: counts.get("failed") ?? 0,
      cancelled_scans: counts.get("cancelled") ?? 0,
      sources: (sourceRows.results ?? []).map((r) => ({
        source: String(r.source),
        total: Number(r.total ?? 0),
        ok: Number(r.ok_cnt ?? 0),
        empty: Number(r.empty_cnt ?? 0),
        failed: Number(r.fail_cnt ?? 0),
        avg_duration_ms: r.avg_ms === null || r.avg_ms === undefined ? null : Math.round(Number(r.avg_ms)),
      })),
    };
  }

  async exportUserData(userId: string): Promise<UserExportBundle | null> {
    const fullUser = await this.getUserById(userId);
    if (!fullUser) return null;
    const { password_hash: _omit, ...safeUser } = fullUser;
    void _omit;

    const [preferences, consents, scans, evidence, findings, reports, documents, tasks, audits] = await Promise.all([
      this.getPreferences(userId),
      this.listConsents(userId),
      this.listScans(userId, 200),
      this.listAllUserEvidence(userId),
      this.db
        .prepare(`SELECT * FROM agent_findings WHERE user_id = ? ORDER BY created_at DESC LIMIT 500`)
        .bind(userId)
        .all<Row>(),
      this.db
        .prepare(`SELECT * FROM reports WHERE user_id = ? ORDER BY created_at DESC`)
        .bind(userId)
        .all<Row>(),
      this.listDocuments(userId),
      this.listRemediationTasks(userId),
      this.listAuditEvents(userId, 200),
    ]);

    return {
      exported_at: nowIso(),
      user: safeUser,
      preferences,
      consents,
      scans,
      evidence,
      findings: (findings.results ?? []).map((r) => mapFinding(r)),
      reports: (reports.results ?? []).map(mapReport),
      documents,
      remediation_tasks: tasks,
      audit_events: audits,
    };
  }
}
