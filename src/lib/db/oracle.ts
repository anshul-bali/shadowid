import crypto from "node:crypto";
import oracledb from "oracledb";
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

oracledb.fetchAsString = [oracledb.CLOB];
oracledb.outFormat = oracledb.OUT_FORMAT_OBJECT;

type Row = Record<string, unknown>;

function validateIdent(name: string): string {
  const clean = name.trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]{0,63}$/.test(clean)) {
    throw new Error(`Invalid Oracle identifier: ${name}`);
  }
  return clean;
}

function iso(v: unknown): string {
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "string" && v) return v;
  return new Date().toISOString();
}

function isoOrNull(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  return String(v);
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

function mapUser(r: Row): AppUserRow {
  return {
    id: String(r.ID),
    auth_subject: String(r.AUTH_SUBJECT),
    email: String(r.EMAIL),
    full_name: (r.FULL_NAME as string | null) ?? null,
    password_hash: (r.PASSWORD_HASH as string | null) ?? null,
    role: r.ROLE === "admin" ? "admin" : "user",
    email_verified_at: isoOrNull(r.EMAIL_VERIFIED_AT),
    requires_password_reset: toBool(r.REQUIRES_PASSWORD_RESET),
    migrated_from_supabase_at: isoOrNull(r.MIGRATED_FROM_SUPABASE_AT),
    deleted_at: isoOrNull(r.DELETED_AT),
    created_at: iso(r.CREATED_AT),
    updated_at: iso(r.UPDATED_AT),
  };
}

function mapSession(r: Row): AuthSessionRow {
  return {
    id: String(r.ID),
    user_id: String(r.USER_ID),
    token_hash: String(r.TOKEN_HASH),
    user_agent_label: (r.USER_AGENT_LABEL as string | null) ?? null,
    ip_prefix: (r.IP_PREFIX as string | null) ?? null,
    expires_at: iso(r.EXPIRES_AT),
    revoked_at: isoOrNull(r.REVOKED_AT),
    last_seen_at: iso(r.LAST_SEEN_AT),
    created_at: iso(r.CREATED_AT),
  };
}

function mapToken(r: Row): AuthTokenRow {
  return {
    id: String(r.ID),
    user_id: String(r.USER_ID),
    purpose: r.PURPOSE === "password_reset" ? "password_reset" : "verify_email",
    token_hash: String(r.TOKEN_HASH),
    expires_at: iso(r.EXPIRES_AT),
    used_at: isoOrNull(r.USED_AT),
    created_at: iso(r.CREATED_AT),
  };
}

function mapPrefs(r: Row): UserPreferencesRow {
  return {
    user_id: String(r.USER_ID),
    retention_days: Number(r.RETENTION_DAYS ?? 90),
    minimize_exports: toBool(r.MINIMIZE_EXPORTS),
    allow_document_ai: toBool(r.ALLOW_DOCUMENT_AI),
    updated_at: iso(r.UPDATED_AT),
  };
}

function mapConsent(r: Row): ConsentRow {
  return {
    id: String(r.ID),
    user_id: String(r.USER_ID),
    scan_id: (r.SCAN_ID as string | null) ?? null,
    consent_type: (r.CONSENT_TYPE as ConsentType) ?? "identity_scan",
    authority_basis: r.AUTHORITY_BASIS === "authorized_representative" ? "authorized_representative" : "self_identity",
    statement: String(r.STATEMENT),
    granted: toBool(r.GRANTED),
    granted_at: iso(r.GRANTED_AT),
    withdrawn_at: isoOrNull(r.WITHDRAWN_AT),
  };
}

function mapScan(r: Row): ScanRow {
  return {
    id: String(r.ID),
    user_id: String(r.USER_ID),
    subject_name: String(r.SUBJECT_NAME),
    handles: parseJson<string[]>(r.HANDLES, []),
    profile_links: parseJson<string[]>(r.PROFILE_LINKS, []),
    context: (r.CONTEXT as string | null) ?? null,
    authority_basis: r.AUTHORITY_BASIS === "authorized_representative" ? "authorized_representative" : "self_identity",
    status: (r.STATUS as ScanStatus) ?? "pending",
    stage: (r.STAGE as ScanStage) ?? "queued",
    stage_detail: (r.STAGE_DETAIL as string | null) ?? null,
    error: (r.ERROR as string | null) ?? null,
    shadow_score: r.SHADOW_SCORE === null || r.SHADOW_SCORE === undefined ? null : Number(r.SHADOW_SCORE),
    cancelled_at: isoOrNull(r.CANCELLED_AT),
    created_at: iso(r.CREATED_AT),
    updated_at: iso(r.UPDATED_AT),
  };
}

function mapJob(r: Row): ScanJobRow {
  return {
    id: String(r.ID),
    scan_id: String(r.SCAN_ID),
    user_id: String(r.USER_ID),
    status: (r.STATUS as ScanJobRow["status"]) ?? "queued",
    attempt_count: Number(r.ATTEMPT_COUNT ?? 0),
    max_attempts: Number(r.MAX_ATTEMPTS ?? 3),
    available_at: iso(r.AVAILABLE_AT),
    lease_expires_at: isoOrNull(r.LEASE_EXPIRES_AT),
    lease_token: (r.LEASE_TOKEN as string | null) ?? null,
    heartbeat_at: isoOrNull(r.HEARTBEAT_AT),
    worker_id: (r.WORKER_ID as string | null) ?? null,
    last_error: (r.LAST_ERROR as string | null) ?? null,
    created_at: iso(r.CREATED_AT),
    updated_at: iso(r.UPDATED_AT),
  };
}

function mapEvidence(r: Row): EvidenceRow {
  return {
    id: String(r.ID),
    scan_id: String(r.SCAN_ID),
    user_id: String(r.USER_ID),
    url: String(r.URL),
    title: String(r.TITLE),
    excerpt: (r.EXCERPT as string | null) ?? null,
    source_type: String(r.SOURCE_TYPE),
    query: (r.QUERY as string | null) ?? null,
    relevance: r.RELEVANCE === null || r.RELEVANCE === undefined ? null : Number(r.RELEVANCE),
    retrieved_at: iso(r.RETRIEVED_AT),
    created_at: iso(r.CREATED_AT),
    match_status: (r.MATCH_STATUS as MatchStatus) ?? "unreviewed",
    match_quotes: parseJson<string[]>(r.MATCH_QUOTES, []),
    match_conflicting: parseJson<string[]>(r.MATCH_CONFLICTING, []),
    match_notes: (r.MATCH_NOTES as string | null) ?? null,
    match_similarity: r.MATCH_SIMILARITY === null || r.MATCH_SIMILARITY === undefined ? null : Number(r.MATCH_SIMILARITY),
    match_reviewed_by: (r.MATCH_REVIEWED_BY as "agent" | "user" | null) ?? null,
    match_reviewed_at: isoOrNull(r.MATCH_REVIEWED_AT),
    resolution_status: (r.RESOLUTION_STATUS as ResolutionStatus) ?? "open",
    resolution_note: (r.RESOLUTION_NOTE as string | null) ?? null,
    resolved_at: isoOrNull(r.RESOLVED_AT),
  };
}

function mapFinding(r: Row, evidenceIds: string[]): FindingRow {
  return {
    id: String(r.ID),
    scan_id: String(r.SCAN_ID),
    user_id: String(r.USER_ID),
    agent: r.AGENT as AgentName,
    finding_type: String(r.FINDING_TYPE),
    title: String(r.TITLE),
    description: (r.DESCRIPTION as string | null) ?? null,
    severity: r.SEVERITY as Severity,
    confidence: Number(r.CONFIDENCE ?? 0.5),
    needs_review: toBool(r.NEEDS_REVIEW),
    evidence_ids: evidenceIds,
    data: parseJson<Record<string, unknown>>(r.DATA, {}),
    created_at: iso(r.CREATED_AT),
  };
}

function mapDocument(r: Row): DocumentRow {
  return {
    id: String(r.ID),
    user_id: String(r.USER_ID),
    scan_id: (r.SCAN_ID as string | null) ?? null,
    storage_path: String(r.STORAGE_PATH),
    sha256: (r.SHA256 as string | null) ?? null,
    original_filename: String(r.ORIGINAL_FILENAME),
    mime_type: String(r.MIME_TYPE),
    file_size: Number(r.FILE_SIZE),
    status: (r.STATUS as DocumentStatus) ?? "pending",
    analysis: r.ANALYSIS ? parseJson<DocumentAnalysis | null>(r.ANALYSIS, null) : null,
    error: (r.ERROR as string | null) ?? null,
    created_at: iso(r.CREATED_AT),
  };
}

function mapReport(r: Row): ReportRow {
  return {
    id: String(r.ID),
    scan_id: String(r.SCAN_ID),
    user_id: String(r.USER_ID),
    shadow_score: Number(r.SHADOW_SCORE ?? 0),
    score_breakdown: parseJson<ScoreBreakdown>(r.SCORE_BREAKDOWN, {
      exposure: 0,
      connections: 0,
      impersonation: 0,
      documents: 0,
      weights: { exposure: 0.35, connections: 0.2, impersonation: 0.3, documents: 0.15 },
      reviewed_evidence: 0,
    }),
    summary: String(r.SUMMARY ?? ""),
    narrative: (r.NARRATIVE as string | null) ?? null,
    narrative_error: (r.NARRATIVE_ERROR as string | null) ?? null,
    recommended_actions: parseJson<RecommendedAction[]>(r.RECOMMENDED_ACTIONS, []),
    uncertainty_notes: (r.UNCERTAINTY_NOTES as string | null) ?? null,
    created_at: iso(r.CREATED_AT),
  };
}

function mapSearchLog(r: Row): SearchLogRow {
  return {
    id: String(r.ID),
    scan_id: String(r.SCAN_ID),
    user_id: String(r.USER_ID),
    source: String(r.SOURCE),
    query: (r.QUERY as string | null) ?? null,
    result_count: Number(r.RESULT_COUNT ?? 0),
    outcome: (r.OUTCOME as SearchLogRow["outcome"]) ?? "ok",
    duration_ms: r.DURATION_MS === null || r.DURATION_MS === undefined ? null : Number(r.DURATION_MS),
    detail: (r.DETAIL as string | null) ?? null,
    created_at: iso(r.CREATED_AT),
  };
}

function mapRemediation(r: Row): RemediationTaskRow {
  return {
    id: String(r.ID),
    user_id: String(r.USER_ID),
    scan_id: (r.SCAN_ID as string | null) ?? null,
    evidence_id: (r.EVIDENCE_ID as string | null) ?? null,
    title: String(r.TITLE),
    category: String(r.CATEGORY),
    priority: r.PRIORITY as Severity,
    status: r.STATUS as RemediationStatus,
    template_key: (r.TEMPLATE_KEY as string | null) ?? null,
    notes: (r.NOTES as string | null) ?? null,
    completed_at: isoOrNull(r.COMPLETED_AT),
    created_at: iso(r.CREATED_AT),
    updated_at: iso(r.UPDATED_AT),
  };
}

function mapAudit(r: Row): AuditEventRow {
  return {
    id: String(r.ID),
    user_id: (r.USER_ID as string | null) ?? null,
    event_type: String(r.EVENT_TYPE),
    resource_type: (r.RESOURCE_TYPE as string | null) ?? null,
    resource_id: (r.RESOURCE_ID as string | null) ?? null,
    outcome: (r.OUTCOME as AuditEventRow["outcome"]) ?? "ok",
    detail: (r.DETAIL as string | null) ?? null,
    created_at: iso(r.CREATED_AT),
  };
}

export class OracleDataStore implements DataStore {
  readonly backendName = "oracle" as const;
  private poolPromise: Promise<oracledb.Pool> | null = null;
  private readonly owner: string;

  constructor() {
    this.owner = validateIdent(process.env.ORACLE_SCHEMA_OWNER || "RM_SHADOWID_OWNER");
  }

  private t(table: string): string {
    return `${this.owner}.${table}`;
  }

  private async getPool(): Promise<oracledb.Pool> {
    if (!this.poolPromise) {
      const user = process.env.ORACLE_RUNTIME_USER || process.env.ORACLE_USER || "RM_SHADOWID_APP";
      const password = process.env.ORACLE_RUNTIME_PASSWORD || process.env.ORACLE_PASSWORD;
      const connectString = process.env.ORACLE_CONNECT_STRING;
      const walletDir = process.env.TNS_ADMIN || process.env.ORACLE_WALLET_DIR;
      const walletPassword = process.env.ORACLE_WALLET_PASSWORD;
      const poolMax = Math.max(1, Math.min(8, Number(process.env.ORACLE_POOL_MAX ?? 2)));

      if (!password || !connectString) {
        throw new Error("Oracle runtime credentials (ORACLE_RUNTIME_PASSWORD / ORACLE_CONNECT_STRING) are not configured.");
      }

      this.poolPromise = oracledb.createPool({
        user,
        password,
        connectString,
        ...(walletDir ? { configDir: walletDir, walletLocation: walletDir } : {}),
        ...(walletPassword ? { walletPassword } : {}),
        poolMin: 0,
        poolMax,
        poolIncrement: 1,
        poolTimeout: 60,
        connectTimeout: 10,
      }).catch((err: unknown) => {
        this.poolPromise = null;
        throw err;
      });
    }
    return this.poolPromise;
  }

  private async withConn<T>(fn: (conn: oracledb.Connection) => Promise<T>, tx = false): Promise<T> {
    const pool = await this.getPool();
    const conn = await pool.getConnection();
    conn.callTimeout = 15_000;
    try {
      const result = await fn(conn);
      if (tx) await conn.commit();
      return result;
    } catch (err) {
      if (tx) {
        await conn.rollback().catch(() => undefined);
      }
      throw err;
    } finally {
      await conn.close().catch(() => undefined);
    }
  }

  async ping() {
    const t0 = performance.now();
    try {
      await this.withConn(async (conn) => {
        await conn.execute(`SELECT 1 AS OK FROM DUAL`);
      });
      return { ok: true, backend: "oracle" as const, latencyMs: Math.round(performance.now() - t0) };
    } catch (err) {
      return {
        ok: false,
        backend: "oracle" as const,
        latencyMs: Math.round(performance.now() - t0),
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async close() {
    if (this.poolPromise) {
      const pool = await this.poolPromise;
      this.poolPromise = null;
      await pool.close(2);
    }
  }

  // --- Users & Auth ---

  async createUser(input: CreateUserInput): Promise<AppUserRow> {
    const id = input.id || crypto.randomUUID();
    const authSubject = input.auth_subject || id;
    const email = input.email.trim().toLowerCase();
    return this.withConn(async (conn) => {
      await conn.execute(
        `INSERT INTO ${this.t("app_users")}
          (id, auth_subject, email, full_name, password_hash, role, email_verified_at, requires_password_reset, migrated_from_supabase_at)
         VALUES (:id, :authSubject, :email, :fullName, :passwordHash, :role, :verifiedAt, :reqReset, :migratedAt)`,
        {
          id,
          authSubject,
          email,
          fullName: input.full_name,
          passwordHash: input.password_hash,
          role: input.role ?? "user",
          verifiedAt: input.email_verified_at ? new Date(input.email_verified_at) : null,
          reqReset: input.requires_password_reset ? 1 : 0,
          migratedAt: input.migrated_from_supabase_at ? new Date(input.migrated_from_supabase_at) : null,
        }
      );
      await conn.execute(
        `INSERT INTO ${this.t("user_preferences")} (user_id, retention_days, minimize_exports, allow_document_ai)
         VALUES (:userId, 90, 1, 0)`,
        { userId: id }
      );
      const res = await conn.execute<Row>(`SELECT * FROM ${this.t("app_users")} WHERE id = :id`, { id });
      return mapUser(res.rows![0]);
    }, true);
  }

  async getUserById(userId: string): Promise<AppUserRow | null> {
    return this.withConn(async (conn) => {
      const res = await conn.execute<Row>(
        `SELECT * FROM ${this.t("app_users")} WHERE id = :userId AND deleted_at IS NULL`,
        { userId }
      );
      return res.rows?.[0] ? mapUser(res.rows[0]) : null;
    });
  }

  async getUserByEmail(email: string): Promise<AppUserRow | null> {
    const norm = email.trim().toLowerCase();
    return this.withConn(async (conn) => {
      const res = await conn.execute<Row>(
        `SELECT * FROM ${this.t("app_users")} WHERE email = :email AND deleted_at IS NULL`,
        { email: norm }
      );
      return res.rows?.[0] ? mapUser(res.rows[0]) : null;
    });
  }

  async getUserByAuthSubject(subject: string): Promise<AppUserRow | null> {
    return this.withConn(async (conn) => {
      const res = await conn.execute<Row>(
        `SELECT * FROM ${this.t("app_users")} WHERE auth_subject = :subject AND deleted_at IS NULL`,
        { subject }
      );
      return res.rows?.[0] ? mapUser(res.rows[0]) : null;
    });
  }

  async updateUser(
    userId: string,
    patch: Partial<Pick<AppUserRow, "full_name" | "password_hash" | "email_verified_at" | "requires_password_reset">>
  ): Promise<AppUserRow | null> {
    return this.withConn(async (conn) => {
      const sets: string[] = ["updated_at = SYSTIMESTAMP"];
      const binds: Record<string, unknown> = { userId };
      if (patch.full_name !== undefined) {
        sets.push("full_name = :fullName");
        binds.fullName = patch.full_name;
      }
      if (patch.password_hash !== undefined) {
        sets.push("password_hash = :passwordHash");
        binds.passwordHash = patch.password_hash;
      }
      if (patch.email_verified_at !== undefined) {
        sets.push("email_verified_at = :verifiedAt");
        binds.verifiedAt = patch.email_verified_at ? new Date(patch.email_verified_at) : null;
      }
      if (patch.requires_password_reset !== undefined) {
        sets.push("requires_password_reset = :reqReset");
        binds.reqReset = patch.requires_password_reset ? 1 : 0;
      }
      await conn.execute(
        `UPDATE ${this.t("app_users")} SET ${sets.join(", ")} WHERE id = :userId AND deleted_at IS NULL`,
        binds
      );
      const res = await conn.execute<Row>(
        `SELECT * FROM ${this.t("app_users")} WHERE id = :userId AND deleted_at IS NULL`,
        { userId }
      );
      return res.rows?.[0] ? mapUser(res.rows[0]) : null;
    }, true);
  }

  async deleteAccountCascade(userId: string): Promise<{ deleted: boolean; storagePaths: string[] }> {
    return this.withConn(async (conn) => {
      const docs = await conn.execute<Row>(
        `SELECT storage_path FROM ${this.t("documents")} WHERE user_id = :userId`,
        { userId }
      );
      const storagePaths = (docs.rows ?? []).map((r) => String(r.STORAGE_PATH));

      await conn.execute(
        `UPDATE ${this.t("scan_jobs")} SET status = 'cancelled', lease_token = NULL, updated_at = SYSTIMESTAMP
         WHERE user_id = :userId AND status IN ('queued','running')`,
        { userId }
      );
      await conn.execute(`DELETE FROM ${this.t("documents")} WHERE user_id = :userId`, { userId });
      await conn.execute(`DELETE FROM ${this.t("remediation_tasks")} WHERE user_id = :userId`, { userId });
      await conn.execute(`DELETE FROM ${this.t("consents")} WHERE user_id = :userId`, { userId });
      await conn.execute(`DELETE FROM ${this.t("scans")} WHERE user_id = :userId`, { userId });
      await conn.execute(`DELETE FROM ${this.t("auth_tokens")} WHERE user_id = :userId`, { userId });
      await conn.execute(`DELETE FROM ${this.t("auth_sessions")} WHERE user_id = :userId`, { userId });
      await conn.execute(`DELETE FROM ${this.t("user_preferences")} WHERE user_id = :userId`, { userId });
      const res = await conn.execute(`DELETE FROM ${this.t("app_users")} WHERE id = :userId`, { userId });

      await conn.execute(
        `INSERT INTO ${this.t("audit_events")} (id, user_id, event_type, resource_type, resource_id, outcome, detail)
         VALUES (:id, NULL, 'account_deleted', 'app_users', :resId, 'ok', 'User requested full account deletion')`,
        { id: crypto.randomUUID(), resId: userId }
      );

      return { deleted: (res.rowsAffected ?? 0) > 0, storagePaths };
    }, true);
  }

  // --- Sessions & Tokens ---

  async createSession(input: CreateSessionInput): Promise<AuthSessionRow> {
    return this.withConn(async (conn) => {
      await conn.execute(
        `INSERT INTO ${this.t("auth_sessions")}
          (id, user_id, token_hash, user_agent_label, ip_prefix, expires_at)
         VALUES (:id, :userId, :tokenHash, :ua, :ip, :expiresAt)`,
        {
          id: input.id,
          userId: input.user_id,
          tokenHash: input.token_hash,
          ua: input.user_agent_label,
          ip: input.ip_prefix,
          expiresAt: new Date(input.expires_at),
        }
      );
      const res = await conn.execute<Row>(`SELECT * FROM ${this.t("auth_sessions")} WHERE id = :id`, { id: input.id });
      return mapSession(res.rows![0]);
    }, true);
  }

  async getActiveSessionByTokenHash(tokenHash: string): Promise<{ session: AuthSessionRow; user: AppUserRow } | null> {
    return this.withConn(async (conn) => {
      const res = await conn.execute<Row>(
        `SELECT s.id AS S_ID, s.user_id AS S_USER_ID, s.token_hash AS S_TOKEN_HASH,
                s.user_agent_label AS S_UA, s.ip_prefix AS S_IP, s.expires_at AS S_EXPIRES,
                s.revoked_at AS S_REVOKED, s.last_seen_at AS S_LAST_SEEN, s.created_at AS S_CREATED,
                u.*
         FROM ${this.t("auth_sessions")} s
         JOIN ${this.t("app_users")} u ON u.id = s.user_id
         WHERE s.token_hash = :tokenHash
           AND s.revoked_at IS NULL
           AND s.expires_at > SYSTIMESTAMP
           AND u.deleted_at IS NULL`,
        { tokenHash }
      );
      const row = res.rows?.[0];
      if (!row) return null;
      const session: AuthSessionRow = {
        id: String(row.S_ID),
        user_id: String(row.S_USER_ID),
        token_hash: String(row.S_TOKEN_HASH),
        user_agent_label: (row.S_UA as string | null) ?? null,
        ip_prefix: (row.S_IP as string | null) ?? null,
        expires_at: iso(row.S_EXPIRES),
        revoked_at: isoOrNull(row.S_REVOKED),
        last_seen_at: iso(row.S_LAST_SEEN),
        created_at: iso(row.S_CREATED),
      };
      return { session, user: mapUser(row) };
    });
  }

  async touchSession(sessionId: string): Promise<void> {
    await this.withConn(async (conn) => {
      await conn.execute(
        `UPDATE ${this.t("auth_sessions")} SET last_seen_at = SYSTIMESTAMP WHERE id = :sessionId`,
        { sessionId }
      );
    }, true);
  }

  async listUserSessions(userId: string): Promise<AuthSessionRow[]> {
    return this.withConn(async (conn) => {
      const res = await conn.execute<Row>(
        `SELECT * FROM ${this.t("auth_sessions")}
         WHERE user_id = :userId AND revoked_at IS NULL AND expires_at > SYSTIMESTAMP
         ORDER BY last_seen_at DESC`,
        { userId }
      );
      return (res.rows ?? []).map(mapSession);
    });
  }

  async revokeSession(userId: string, sessionId: string): Promise<boolean> {
    return this.withConn(async (conn) => {
      const res = await conn.execute(
        `UPDATE ${this.t("auth_sessions")} SET revoked_at = SYSTIMESTAMP
         WHERE id = :sessionId AND user_id = :userId AND revoked_at IS NULL`,
        { sessionId, userId }
      );
      return (res.rowsAffected ?? 0) > 0;
    }, true);
  }

  async revokeAllUserSessions(userId: string, exceptSessionId?: string): Promise<number> {
    return this.withConn(async (conn) => {
      const res = exceptSessionId
        ? await conn.execute(
            `UPDATE ${this.t("auth_sessions")} SET revoked_at = SYSTIMESTAMP
             WHERE user_id = :userId AND id != :exceptId AND revoked_at IS NULL`,
            { userId, exceptId: exceptSessionId }
          )
        : await conn.execute(
            `UPDATE ${this.t("auth_sessions")} SET revoked_at = SYSTIMESTAMP
             WHERE user_id = :userId AND revoked_at IS NULL`,
            { userId }
          );
      return res.rowsAffected ?? 0;
    }, true);
  }

  async createAuthToken(input: CreateTokenInput): Promise<AuthTokenRow> {
    return this.withConn(async (conn) => {
      await conn.execute(
        `INSERT INTO ${this.t("auth_tokens")} (id, user_id, purpose, token_hash, expires_at)
         VALUES (:id, :userId, :purpose, :tokenHash, :expiresAt)`,
        {
          id: input.id,
          userId: input.user_id,
          purpose: input.purpose,
          tokenHash: input.token_hash,
          expiresAt: new Date(input.expires_at),
        }
      );
      const res = await conn.execute<Row>(`SELECT * FROM ${this.t("auth_tokens")} WHERE id = :id`, { id: input.id });
      return mapToken(res.rows![0]);
    }, true);
  }

  async consumeAuthToken(tokenHash: string, purpose: "verify_email" | "password_reset"): Promise<AuthTokenRow | null> {
    return this.withConn(async (conn) => {
      const res = await conn.execute<Row>(
        `SELECT * FROM ${this.t("auth_tokens")}
         WHERE token_hash = :tokenHash AND purpose = :purpose AND used_at IS NULL AND expires_at > SYSTIMESTAMP
         FOR UPDATE`,
        { tokenHash, purpose }
      );
      const row = res.rows?.[0];
      if (!row) return null;
      await conn.execute(`UPDATE ${this.t("auth_tokens")} SET used_at = SYSTIMESTAMP WHERE id = :id`, {
        id: row.ID,
      });
      return { ...mapToken(row), used_at: new Date().toISOString() };
    }, true);
  }

  // --- Preferences & Consents ---

  async getPreferences(userId: string): Promise<UserPreferencesRow> {
    return this.withConn(async (conn) => {
      const res = await conn.execute<Row>(
        `SELECT * FROM ${this.t("user_preferences")} WHERE user_id = :userId`,
        { userId }
      );
      if (res.rows?.[0]) return mapPrefs(res.rows[0]);
      return {
        user_id: userId,
        retention_days: 90,
        minimize_exports: true,
        allow_document_ai: false,
        updated_at: new Date().toISOString(),
      };
    });
  }

  async upsertPreferences(
    userId: string,
    patch: Partial<Pick<UserPreferencesRow, "retention_days" | "minimize_exports" | "allow_document_ai">>
  ): Promise<UserPreferencesRow> {
    return this.withConn(async (conn) => {
      const current = await conn.execute<Row>(
        `SELECT * FROM ${this.t("user_preferences")} WHERE user_id = :userId`,
        { userId }
      );
      const existing = current.rows?.[0] ? mapPrefs(current.rows[0]) : null;
      const retentionDays = patch.retention_days ?? existing?.retention_days ?? 90;
      const minimizeExports = patch.minimize_exports ?? existing?.minimize_exports ?? true;
      const allowDocumentAi = patch.allow_document_ai ?? existing?.allow_document_ai ?? false;

      if (existing) {
        await conn.execute(
          `UPDATE ${this.t("user_preferences")}
           SET retention_days = :retentionDays, minimize_exports = :minimizeExports,
               allow_document_ai = :allowDocAi, updated_at = SYSTIMESTAMP
           WHERE user_id = :userId`,
          {
            userId,
            retentionDays,
            minimizeExports: minimizeExports ? 1 : 0,
            allowDocAi: allowDocumentAi ? 1 : 0,
          }
        );
      } else {
        await conn.execute(
          `INSERT INTO ${this.t("user_preferences")} (user_id, retention_days, minimize_exports, allow_document_ai)
           VALUES (:userId, :retentionDays, :minimizeExports, :allowDocAi)`,
          {
            userId,
            retentionDays,
            minimizeExports: minimizeExports ? 1 : 0,
            allowDocAi: allowDocumentAi ? 1 : 0,
          }
        );
      }
      const res = await conn.execute<Row>(
        `SELECT * FROM ${this.t("user_preferences")} WHERE user_id = :userId`,
        { userId }
      );
      return mapPrefs(res.rows![0]);
    }, true);
  }

  async recordConsent(input: {
    user_id: string;
    scan_id?: string | null;
    consent_type: ConsentType;
    authority_basis: "self_identity" | "authorized_representative";
    statement: string;
    granted: boolean;
  }): Promise<ConsentRow> {
    const id = crypto.randomUUID();
    return this.withConn(async (conn) => {
      await conn.execute(
        `INSERT INTO ${this.t("consents")}
          (id, user_id, scan_id, consent_type, authority_basis, statement, granted)
         VALUES (:id, :userId, :scanId, :consentType, :authorityBasis, :statement, :granted)`,
        {
          id,
          userId: input.user_id,
          scanId: input.scan_id ?? null,
          consentType: input.consent_type,
          authorityBasis: input.authority_basis,
          statement: input.statement,
          granted: input.granted ? 1 : 0,
        }
      );
      const res = await conn.execute<Row>(`SELECT * FROM ${this.t("consents")} WHERE id = :id`, { id });
      return mapConsent(res.rows![0]);
    }, true);
  }

  async listConsents(userId: string): Promise<ConsentRow[]> {
    return this.withConn(async (conn) => {
      const res = await conn.execute<Row>(
        `SELECT * FROM ${this.t("consents")} WHERE user_id = :userId ORDER BY granted_at DESC`,
        { userId }
      );
      return (res.rows ?? []).map(mapConsent);
    });
  }

  async hasActiveConsent(userId: string, consentType: ConsentType, scanId?: string | null): Promise<boolean> {
    return this.withConn(async (conn) => {
      const res = scanId
        ? await conn.execute<Row>(
            `SELECT id FROM ${this.t("consents")}
             WHERE user_id = :userId AND scan_id = :scanId AND consent_type = :consentType
               AND granted = 1 AND withdrawn_at IS NULL
             FETCH FIRST 1 ROWS ONLY`,
            { userId, scanId, consentType }
          )
        : await conn.execute<Row>(
            `SELECT id FROM ${this.t("consents")}
             WHERE user_id = :userId AND consent_type = :consentType
               AND granted = 1 AND withdrawn_at IS NULL
             FETCH FIRST 1 ROWS ONLY`,
            { userId, consentType }
          );
      return (res.rows?.length ?? 0) > 0;
    });
  }

  async withdrawConsent(userId: string, consentId: string): Promise<ConsentRow | null> {
    return this.withConn(async (conn) => {
      const res = await conn.execute<Row>(
        `SELECT * FROM ${this.t("consents")} WHERE id = :consentId AND user_id = :userId`,
        { consentId, userId }
      );
      const row = res.rows?.[0];
      if (!row) return null;
      await conn.execute(
        `UPDATE ${this.t("consents")} SET withdrawn_at = SYSTIMESTAMP WHERE id = :consentId AND user_id = :userId`,
        { consentId, userId }
      );
      if (row.SCAN_ID) {
        await conn.execute(
          `UPDATE ${this.t("scan_jobs")}
           SET status = 'cancelled', lease_token = NULL, updated_at = SYSTIMESTAMP
           WHERE scan_id = :scanId AND user_id = :userId AND status IN ('queued','running')`,
          { scanId: row.SCAN_ID, userId }
        );
        await conn.execute(
          `UPDATE ${this.t("scans")}
           SET status = 'cancelled', stage = 'cancelled', cancelled_at = SYSTIMESTAMP, updated_at = SYSTIMESTAMP
           WHERE id = :scanId AND user_id = :userId AND status IN ('pending','running')`,
          { scanId: row.SCAN_ID, userId }
        );
      }
      const updated = await conn.execute<Row>(`SELECT * FROM ${this.t("consents")} WHERE id = :consentId`, {
        consentId,
      });
      return mapConsent(updated.rows![0]);
    }, true);
  }

  // --- Scans & Jobs ---

  async createScanWithConsentAndJob(input: CreateScanInput): Promise<{ scan: ScanRow; job: ScanJobRow; consent: ConsentRow }> {
    const scanId = crypto.randomUUID();
    const consentId = crypto.randomUUID();
    const jobId = crypto.randomUUID();
    return this.withConn(async (conn) => {
      await conn.execute(
        `INSERT INTO ${this.t("scans")}
          (id, user_id, subject_name, handles, profile_links, context, authority_basis, status, stage, stage_detail)
         VALUES (:scanId, :userId, :subjectName, :handles, :profileLinks, :context, :authorityBasis, 'pending', 'queued', 'Queued for background worker')`,
        {
          scanId,
          userId: input.user_id,
          subjectName: input.subject_name,
          handles: JSON.stringify(input.handles),
          profileLinks: JSON.stringify(input.profile_links),
          context: input.context,
          authorityBasis: input.authority_basis,
        }
      );
      await conn.execute(
        `INSERT INTO ${this.t("consents")}
          (id, user_id, scan_id, consent_type, authority_basis, statement, granted)
         VALUES (:consentId, :userId, :scanId, 'identity_scan', :authorityBasis, :statement, 1)`,
        {
          consentId,
          userId: input.user_id,
          scanId,
          authorityBasis: input.authority_basis,
          statement: input.consent_statement,
        }
      );
      await conn.execute(
        `INSERT INTO ${this.t("scan_jobs")} (id, scan_id, user_id, status, attempt_count, max_attempts)
         VALUES (:jobId, :scanId, :userId, 'queued', 0, 3)`,
        { jobId, scanId, userId: input.user_id }
      );
      const [sRes, cRes, jRes] = await Promise.all([
        conn.execute<Row>(`SELECT * FROM ${this.t("scans")} WHERE id = :scanId`, { scanId }),
        conn.execute<Row>(`SELECT * FROM ${this.t("consents")} WHERE id = :consentId`, { consentId }),
        conn.execute<Row>(`SELECT * FROM ${this.t("scan_jobs")} WHERE id = :jobId`, { jobId }),
      ]);
      return {
        scan: mapScan(sRes.rows![0]),
        consent: mapConsent(cRes.rows![0]),
        job: mapJob(jRes.rows![0]),
      };
    }, true);
  }

  async listScans(userId: string, limit = 50): Promise<ScanRow[]> {
    return this.withConn(async (conn) => {
      const res = await conn.execute<Row>(
        `SELECT * FROM ${this.t("scans")} WHERE user_id = :userId ORDER BY created_at DESC FETCH FIRST :lim ROWS ONLY`,
        { userId, lim: Math.min(100, Math.max(1, limit)) }
      );
      return (res.rows ?? []).map(mapScan);
    });
  }

  async getScan(userId: string, scanId: string): Promise<{ scan: ScanRow; job: ScanJobRow | null; reportId: string | null } | null> {
    return this.withConn(async (conn) => {
      const sRes = await conn.execute<Row>(
        `SELECT * FROM ${this.t("scans")} WHERE id = :scanId AND user_id = :userId`,
        { scanId, userId }
      );
      if (!sRes.rows?.[0]) return null;
      const [jRes, rRes] = await Promise.all([
        conn.execute<Row>(`SELECT * FROM ${this.t("scan_jobs")} WHERE scan_id = :scanId AND user_id = :userId`, {
          scanId,
          userId,
        }),
        conn.execute<Row>(`SELECT id FROM ${this.t("reports")} WHERE scan_id = :scanId AND user_id = :userId`, {
          scanId,
          userId,
        }),
      ]);
      return {
        scan: mapScan(sRes.rows[0]),
        job: jRes.rows?.[0] ? mapJob(jRes.rows[0]) : null,
        reportId: rRes.rows?.[0] ? String(rRes.rows[0].ID) : null,
      };
    });
  }

  async deleteScan(userId: string, scanId: string): Promise<boolean> {
    return this.withConn(async (conn) => {
      await conn.execute(
        `UPDATE ${this.t("scan_jobs")} SET status = 'cancelled', lease_token = NULL
         WHERE scan_id = :scanId AND user_id = :userId AND status IN ('queued','running')`,
        { scanId, userId }
      );
      await conn.execute(
        `UPDATE ${this.t("documents")} SET scan_id = NULL WHERE scan_id = :scanId AND user_id = :userId`,
        { scanId, userId }
      );
      const res = await conn.execute(
        `DELETE FROM ${this.t("scans")} WHERE id = :scanId AND user_id = :userId`,
        { scanId, userId }
      );
      return (res.rowsAffected ?? 0) > 0;
    }, true);
  }

  async cancelScan(userId: string, scanId: string): Promise<{ scan: ScanRow; job: ScanJobRow | null } | null> {
    return this.withConn(async (conn) => {
      const existing = await conn.execute<Row>(
        `SELECT * FROM ${this.t("scans")} WHERE id = :scanId AND user_id = :userId`,
        { scanId, userId }
      );
      if (!existing.rows?.[0]) return null;
      await conn.execute(
        `UPDATE ${this.t("scan_jobs")}
         SET status = 'cancelled', lease_token = NULL, lease_expires_at = NULL, updated_at = SYSTIMESTAMP
         WHERE scan_id = :scanId AND user_id = :userId AND status IN ('queued','running')`,
        { scanId, userId }
      );
      await conn.execute(
        `UPDATE ${this.t("scans")}
         SET status = 'cancelled', stage = 'cancelled', stage_detail = 'Cancelled by user',
             cancelled_at = SYSTIMESTAMP, updated_at = SYSTIMESTAMP
         WHERE id = :scanId AND user_id = :userId AND status IN ('pending','running')`,
        { scanId, userId }
      );
      const [sRes, jRes] = await Promise.all([
        conn.execute<Row>(`SELECT * FROM ${this.t("scans")} WHERE id = :scanId AND user_id = :userId`, {
          scanId,
          userId,
        }),
        conn.execute<Row>(`SELECT * FROM ${this.t("scan_jobs")} WHERE scan_id = :scanId AND user_id = :userId`, {
          scanId,
          userId,
        }),
      ]);
      return {
        scan: mapScan(sRes.rows![0]),
        job: jRes.rows?.[0] ? mapJob(jRes.rows[0]) : null,
      };
    }, true);
  }

  async retryScan(userId: string, scanId: string): Promise<{ scan: ScanRow; job: ScanJobRow } | null> {
    return this.withConn(async (conn) => {
      const sRes = await conn.execute<Row>(
        `SELECT * FROM ${this.t("scans")} WHERE id = :scanId AND user_id = :userId FOR UPDATE`,
        { scanId, userId }
      );
      if (!sRes.rows?.[0]) return null;
      const scan = mapScan(sRes.rows[0]);

      const consentRes = await conn.execute<Row>(
        `SELECT id FROM ${this.t("consents")}
         WHERE scan_id = :scanId AND user_id = :userId AND consent_type = 'identity_scan'
           AND granted = 1 AND withdrawn_at IS NULL`,
        { scanId, userId }
      );
      if (!consentRes.rows?.length) {
        throw new Error("CONSENT_WITHDRAWN");
      }

      const stageOrder: ScanStage[] = ["collecting", "researching", "matching", "reporting"];
      const resumeStage: ScanStage = stageOrder.includes(scan.stage) ? scan.stage : "collecting";

      if (resumeStage === "collecting") {
        await conn.execute(`DELETE FROM ${this.t("source_evidence")} WHERE scan_id = :scanId AND user_id = :userId`, { scanId, userId });
        await conn.execute(`DELETE FROM ${this.t("search_log")} WHERE scan_id = :scanId AND user_id = :userId`, { scanId, userId });
      } else if (resumeStage === "researching") {
        await conn.execute(
          `DELETE FROM ${this.t("agent_findings")} WHERE scan_id = :scanId AND user_id = :userId AND agent = 'research'`,
          { scanId, userId }
        );
      } else if (resumeStage === "matching") {
        await conn.execute(
          `DELETE FROM ${this.t("agent_findings")} WHERE scan_id = :scanId AND user_id = :userId AND agent = 'match'`,
          { scanId, userId }
        );
        await conn.execute(
          `UPDATE ${this.t("source_evidence")}
           SET match_status = 'unreviewed', match_quotes = '[]', match_conflicting = '[]',
               match_notes = NULL, match_similarity = NULL, match_reviewed_by = NULL, match_reviewed_at = NULL
           WHERE scan_id = :scanId AND user_id = :userId AND (match_reviewed_by IS NULL OR match_reviewed_by != 'user')`,
          { scanId, userId }
        );
      } else {
        await conn.execute(`DELETE FROM ${this.t("reports")} WHERE scan_id = :scanId AND user_id = :userId`, { scanId, userId });
      }

      await conn.execute(
        `UPDATE ${this.t("scans")}
         SET status = 'pending', stage = :resumeStage, stage_detail = 'Re-queued for retry',
             error = NULL, cancelled_at = NULL, updated_at = SYSTIMESTAMP
         WHERE id = :scanId AND user_id = :userId`,
        { scanId, userId, resumeStage }
      );
      await conn.execute(
        `UPDATE ${this.t("scan_jobs")}
         SET status = 'queued', attempt_count = 0, available_at = SYSTIMESTAMP,
             lease_expires_at = NULL, lease_token = NULL, last_error = NULL, updated_at = SYSTIMESTAMP
         WHERE scan_id = :scanId AND user_id = :userId`,
        { scanId, userId }
      );
      const [newS, newJ] = await Promise.all([
        conn.execute<Row>(`SELECT * FROM ${this.t("scans")} WHERE id = :scanId`, { scanId }),
        conn.execute<Row>(`SELECT * FROM ${this.t("scan_jobs")} WHERE scan_id = :scanId`, { scanId }),
      ]);
      return { scan: mapScan(newS.rows![0]), job: mapJob(newJ.rows![0]) };
    }, true);
  }

  // --- Worker Queue (Fenced) ---

  async claimNextJob(workerId: string, leaseSeconds: number): Promise<ScanJobRow | null> {
    return this.withConn(async (conn) => {
      const res = await conn.execute<Row>(
        `SELECT j.*
         FROM ${this.t("scan_jobs")} j
         WHERE (
           (j.status = 'queued' AND j.available_at <= SYSTIMESTAMP)
           OR (j.status = 'running' AND j.lease_expires_at < SYSTIMESTAMP AND j.attempt_count < j.max_attempts)
         )
         ORDER BY j.available_at ASC
         FETCH FIRST 1 ROWS ONLY
         FOR UPDATE OF j.status SKIP LOCKED`
      );
      const row = res.rows?.[0];
      if (!row) return null;

      const jobId = String(row.ID);
      const scanId = String(row.SCAN_ID);
      const userId = String(row.USER_ID);

      // Verify user exists/not deleted and consent is still active.
      const guard = await conn.execute<Row>(
        `SELECT u.id
         FROM ${this.t("app_users")} u
         JOIN ${this.t("consents")} c ON c.user_id = u.id
         WHERE u.id = :userId AND u.deleted_at IS NULL
           AND c.scan_id = :scanId AND c.consent_type = 'identity_scan'
           AND c.granted = 1 AND c.withdrawn_at IS NULL`,
        { userId, scanId }
      );
      if (!guard.rows?.length) {
        await conn.execute(
          `UPDATE ${this.t("scan_jobs")}
           SET status = 'cancelled', lease_token = NULL, lease_expires_at = NULL,
               last_error = 'Consent withdrawn or user inactive', updated_at = SYSTIMESTAMP
           WHERE id = :jobId`,
          { jobId }
        );
        await conn.execute(
          `UPDATE ${this.t("scans")}
           SET status = 'cancelled', stage = 'cancelled', updated_at = SYSTIMESTAMP
           WHERE id = :scanId AND status IN ('pending','running')`,
          { scanId }
        );
        return null;
      }

      const leaseToken = crypto.randomUUID();
      await conn.execute(
        `UPDATE ${this.t("scan_jobs")}
         SET status = 'running',
             attempt_count = attempt_count + 1,
             lease_token = :leaseToken,
             lease_expires_at = SYSTIMESTAMP + NUMTODSINTERVAL(:leaseSec, 'SECOND'),
             heartbeat_at = SYSTIMESTAMP,
             worker_id = :workerId,
             updated_at = SYSTIMESTAMP
         WHERE id = :jobId`,
        { leaseToken, leaseSec: leaseSeconds, workerId, jobId }
      );
      await conn.execute(
        `UPDATE ${this.t("scans")}
         SET status = 'running', updated_at = SYSTIMESTAMP
         WHERE id = :scanId AND user_id = :userId AND status IN ('pending','running')`,
        { scanId, userId }
      );
      const updated = await conn.execute<Row>(`SELECT * FROM ${this.t("scan_jobs")} WHERE id = :jobId`, { jobId });
      return mapJob(updated.rows![0]);
    }, true);
  }

  async heartbeatJob(jobId: string, leaseToken: string, leaseSeconds: number): Promise<boolean> {
    return this.withConn(async (conn) => {
      const res = await conn.execute(
        `UPDATE ${this.t("scan_jobs")}
         SET lease_expires_at = SYSTIMESTAMP + NUMTODSINTERVAL(:leaseSec, 'SECOND'),
             heartbeat_at = SYSTIMESTAMP,
             updated_at = SYSTIMESTAMP
         WHERE id = :jobId AND status = 'running' AND lease_token = :leaseToken`,
        { leaseSec: leaseSeconds, jobId, leaseToken }
      );
      return (res.rowsAffected ?? 0) > 0;
    }, true);
  }

  async isJobFenced(jobId: string, leaseToken: string): Promise<boolean> {
    return this.withConn(async (conn) => {
      const res = await conn.execute<Row>(
        `SELECT j.id
         FROM ${this.t("scan_jobs")} j
         JOIN ${this.t("app_users")} u ON u.id = j.user_id
         JOIN ${this.t("consents")} c ON c.scan_id = j.scan_id AND c.user_id = j.user_id
         WHERE j.id = :jobId AND j.status = 'running' AND j.lease_token = :leaseToken
           AND u.deleted_at IS NULL AND c.consent_type = 'identity_scan'
           AND c.granted = 1 AND c.withdrawn_at IS NULL`,
        { jobId, leaseToken }
      );
      return (res.rows?.length ?? 0) === 0;
    });
  }

  private async verifyFenceInConn(conn: oracledb.Connection, jobId: string, leaseToken: string): Promise<boolean> {
    const res = await conn.execute<Row>(
      `SELECT j.id
       FROM ${this.t("scan_jobs")} j
       JOIN ${this.t("consents")} c ON c.scan_id = j.scan_id AND c.user_id = j.user_id
       WHERE j.id = :jobId AND j.status = 'running' AND j.lease_token = :leaseToken
         AND c.consent_type = 'identity_scan' AND c.granted = 1 AND c.withdrawn_at IS NULL`,
      { jobId, leaseToken }
    );
    return (res.rows?.length ?? 0) > 0;
  }

  async getScanForWorker(scanId: string, userId: string, jobId: string, leaseToken: string): Promise<ScanRow | null> {
    return this.withConn(async (conn) => {
      if (!(await this.verifyFenceInConn(conn, jobId, leaseToken))) return null;
      const res = await conn.execute<Row>(
        `SELECT * FROM ${this.t("scans")} WHERE id = :scanId AND user_id = :userId`,
        { scanId, userId }
      );
      return res.rows?.[0] ? mapScan(res.rows[0]) : null;
    });
  }

  async updateScanStageFenced(
    scanId: string,
    userId: string,
    jobId: string,
    leaseToken: string,
    patch: { status?: ScanStatus; stage?: ScanStage; stage_detail?: string | null }
  ): Promise<boolean> {
    return this.withConn(async (conn) => {
      if (!(await this.verifyFenceInConn(conn, jobId, leaseToken))) return false;
      const sets = ["updated_at = SYSTIMESTAMP"];
      const binds: Record<string, unknown> = { scanId, userId };
      if (patch.status !== undefined) {
        sets.push("status = :status");
        binds.status = patch.status;
      }
      if (patch.stage !== undefined) {
        sets.push("stage = :stage");
        binds.stage = patch.stage;
      }
      if (patch.stage_detail !== undefined) {
        sets.push("stage_detail = :stageDetail");
        binds.stageDetail = patch.stage_detail;
      }
      const res = await conn.execute(
        `UPDATE ${this.t("scans")} SET ${sets.join(", ")} WHERE id = :scanId AND user_id = :userId`,
        binds
      );
      return (res.rowsAffected ?? 0) > 0;
    }, true);
  }

  async saveEvidenceAndSearchLogFenced(
    scanId: string,
    userId: string,
    jobId: string,
    leaseToken: string,
    evidence: NewEvidenceInput[],
    searchLogs: NewSearchLogInput[]
  ): Promise<boolean> {
    return this.withConn(async (conn) => {
      if (!(await this.verifyFenceInConn(conn, jobId, leaseToken))) return false;
      // Idempotent collection: replace prior unreviewed collected rows on retry of collecting stage.
      await conn.execute(
        `DELETE FROM ${this.t("source_evidence")} WHERE scan_id = :scanId AND user_id = :userId`,
        { scanId, userId }
      );
      await conn.execute(
        `DELETE FROM ${this.t("search_log")} WHERE scan_id = :scanId AND user_id = :userId`,
        { scanId, userId }
      );
      for (const e of evidence) {
        await conn.execute(
          `INSERT INTO ${this.t("source_evidence")}
            (id, scan_id, user_id, url, title, excerpt, source_type, query, relevance, retrieved_at)
           VALUES (:id, :scanId, :userId, :url, :title, :excerpt, :sourceType, :query, :relevance, :retrievedAt)`,
          {
            id: crypto.randomUUID(),
            scanId,
            userId,
            url: e.url,
            title: e.title.slice(0, 300),
            excerpt: e.excerpt,
            sourceType: e.source_type,
            query: e.query,
            relevance: e.relevance,
            retrievedAt: new Date(e.retrieved_at),
          }
        );
      }
      for (const s of searchLogs) {
        await conn.execute(
          `INSERT INTO ${this.t("search_log")}
            (id, scan_id, user_id, source, query, result_count, outcome, duration_ms, detail)
           VALUES (:id, :scanId, :userId, :source, :query, :resultCount, :outcome, :durationMs, :detail)`,
          {
            id: crypto.randomUUID(),
            scanId,
            userId,
            source: s.source,
            query: s.query,
            resultCount: s.result_count,
            outcome: s.outcome,
            durationMs: s.duration_ms,
            detail: s.detail,
          }
        );
      }
      return true;
    }, true);
  }

  async getEvidenceForScan(userId: string, scanId: string): Promise<EvidenceRow[]> {
    return this.withConn(async (conn) => {
      const res = await conn.execute<Row>(
        `SELECT * FROM ${this.t("source_evidence")}
         WHERE scan_id = :scanId AND user_id = :userId
         ORDER BY relevance DESC NULLS LAST, created_at ASC`,
        { scanId, userId }
      );
      return (res.rows ?? []).map(mapEvidence);
    });
  }

  async saveFindingsFenced(
    scanId: string,
    userId: string,
    jobId: string,
    leaseToken: string,
    agent: AgentName,
    findings: NewFindingInput[]
  ): Promise<boolean> {
    return this.withConn(async (conn) => {
      if (!(await this.verifyFenceInConn(conn, jobId, leaseToken))) return false;
      await conn.execute(
        `DELETE FROM ${this.t("agent_findings")}
         WHERE scan_id = :scanId AND user_id = :userId AND agent = :agent`,
        { scanId, userId, agent }
      );
      for (const f of findings) {
        const findingId = crypto.randomUUID();
        await conn.execute(
          `INSERT INTO ${this.t("agent_findings")}
            (id, scan_id, user_id, agent, finding_type, title, description, severity, confidence, needs_review, data)
           VALUES (:id, :scanId, :userId, :agent, :findingType, :title, :description, :severity, :confidence, :needsReview, :data)`,
          {
            id: findingId,
            scanId,
            userId,
            agent,
            findingType: f.finding_type,
            title: f.title.slice(0, 300),
            description: f.description,
            severity: f.severity,
            confidence: f.confidence,
            needsReview: f.needs_review ? 1 : 0,
            data: JSON.stringify(f.data ?? {}),
          }
        );
        for (const evidenceId of [...new Set(f.evidence_ids)]) {
          await conn.execute(
            `INSERT INTO ${this.t("finding_evidence")} (finding_id, evidence_id, scan_id, user_id)
             VALUES (:findingId, :evidenceId, :scanId, :userId)`,
            { findingId, evidenceId, scanId, userId }
          );
        }
      }
      return true;
    }, true);
  }

  async applyMatchClassificationsFenced(
    scanId: string,
    userId: string,
    jobId: string,
    leaseToken: string,
    classifications: MatchClassificationPatch[]
  ): Promise<boolean> {
    return this.withConn(async (conn) => {
      if (!(await this.verifyFenceInConn(conn, jobId, leaseToken))) return false;
      for (const c of classifications) {
        await conn.execute(
          `UPDATE ${this.t("source_evidence")}
           SET match_status = :status,
               match_quotes = :quotes,
               match_conflicting = :conflicting,
               match_notes = :notes,
               match_similarity = :similarity,
               match_reviewed_by = 'agent',
               match_reviewed_at = SYSTIMESTAMP
           WHERE id = :evidenceId AND scan_id = :scanId AND user_id = :userId
             AND (match_reviewed_by IS NULL OR match_reviewed_by != 'user')`,
          {
            status: c.status,
            quotes: JSON.stringify(c.matching_quotes),
            conflicting: JSON.stringify(c.conflicting_quotes),
            notes: c.reasoning,
            similarity: c.similarity,
            evidenceId: c.evidence_id,
            scanId,
            userId,
          }
        );
      }
      return true;
    }, true);
  }

  private async getFindingsInConn(conn: oracledb.Connection, userId: string, scanId: string): Promise<FindingRow[]> {
    const [fRes, feRes] = await Promise.all([
      conn.execute<Row>(
        `SELECT * FROM ${this.t("agent_findings")}
         WHERE scan_id = :scanId AND user_id = :userId
         ORDER BY created_at ASC`,
        { scanId, userId }
      ),
      conn.execute<Row>(
        `SELECT finding_id, evidence_id FROM ${this.t("finding_evidence")}
         WHERE scan_id = :scanId AND user_id = :userId`,
        { scanId, userId }
      ),
    ]);
    const evMap = new Map<string, string[]>();
    for (const r of feRes.rows ?? []) {
      const fid = String(r.FINDING_ID);
      const list = evMap.get(fid) ?? [];
      list.push(String(r.EVIDENCE_ID));
      evMap.set(fid, list);
    }
    return (fRes.rows ?? []).map((r) => mapFinding(r, evMap.get(String(r.ID)) ?? []));
  }

  async getFindingsForScan(userId: string, scanId: string): Promise<FindingRow[]> {
    return this.withConn((conn) => this.getFindingsInConn(conn, userId, scanId));
  }

  async getDocumentsForScan(userId: string, scanId: string): Promise<DocumentRow[]> {
    return this.withConn(async (conn) => {
      const res = await conn.execute<Row>(
        `SELECT * FROM ${this.t("documents")}
         WHERE scan_id = :scanId AND user_id = :userId
         ORDER BY created_at DESC`,
        { scanId, userId }
      );
      return (res.rows ?? []).map(mapDocument);
    });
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
  ): Promise<boolean> {
    return this.withConn(async (conn) => {
      if (!(await this.verifyFenceInConn(conn, jobId, leaseToken))) return false;
      const existing = await conn.execute<Row>(
        `SELECT id FROM ${this.t("reports")} WHERE scan_id = :scanId AND user_id = :userId`,
        { scanId, userId }
      );
      if (existing.rows?.[0]) {
        await conn.execute(
          `UPDATE ${this.t("reports")}
           SET shadow_score = :score, score_breakdown = :breakdown, summary = :summary,
               narrative = :narrative, narrative_error = :narrativeError,
               recommended_actions = :actions, uncertainty_notes = :notes
           WHERE id = :reportId AND user_id = :userId`,
          {
            score: report.shadow_score,
            breakdown: JSON.stringify(report.score_breakdown),
            summary: report.summary,
            narrative: report.narrative,
            narrativeError: report.narrative_error,
            actions: JSON.stringify(report.recommended_actions),
            notes: report.uncertainty_notes,
            reportId: existing.rows[0].ID,
            userId,
          }
        );
      } else {
        await conn.execute(
          `INSERT INTO ${this.t("reports")}
            (id, scan_id, user_id, shadow_score, score_breakdown, summary, narrative, narrative_error, recommended_actions, uncertainty_notes)
           VALUES (:id, :scanId, :userId, :score, :breakdown, :summary, :narrative, :narrativeError, :actions, :notes)`,
          {
            id: crypto.randomUUID(),
            scanId,
            userId,
            score: report.shadow_score,
            breakdown: JSON.stringify(report.score_breakdown),
            summary: report.summary,
            narrative: report.narrative,
            narrativeError: report.narrative_error,
            actions: JSON.stringify(report.recommended_actions),
            notes: report.uncertainty_notes,
          }
        );
      }

      await conn.execute(
        `UPDATE ${this.t("scans")}
         SET status = 'completed', stage = 'done', stage_detail = NULL, error = NULL,
             shadow_score = :score, updated_at = SYSTIMESTAMP
         WHERE id = :scanId AND user_id = :userId`,
        { score: report.shadow_score, scanId, userId }
      );
      await conn.execute(
        `UPDATE ${this.t("scan_jobs")}
         SET status = 'completed', lease_token = NULL, lease_expires_at = NULL, updated_at = SYSTIMESTAMP
         WHERE id = :jobId AND lease_token = :leaseToken`,
        { jobId, leaseToken }
      );
      return true;
    }, true);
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
    await this.withConn(async (conn) => {
      const jobRes = await conn.execute<Row>(
        `SELECT attempt_count, max_attempts FROM ${this.t("scan_jobs")}
         WHERE id = :jobId AND status = 'running' AND lease_token = :leaseToken FOR UPDATE`,
        { jobId, leaseToken }
      );
      const jobRow = jobRes.rows?.[0];
      if (!jobRow) return;

      const attempts = Number(jobRow.ATTEMPT_COUNT ?? 1);
      const maxAttempts = Number(jobRow.MAX_ATTEMPTS ?? 3);
      const truncated = errorMessage.slice(0, 1000);

      if (attempts < maxAttempts && backoffSeconds > 0) {
        await conn.execute(
          `UPDATE ${this.t("scan_jobs")}
           SET status = 'queued', lease_token = NULL, lease_expires_at = NULL,
               available_at = SYSTIMESTAMP + NUMTODSINTERVAL(:backoff, 'SECOND'),
               last_error = :err, updated_at = SYSTIMESTAMP
           WHERE id = :jobId`,
          { backoff: backoffSeconds, err: truncated, jobId }
        );
        await conn.execute(
          `UPDATE ${this.t("scans")}
           SET status = 'pending', stage = :stage, stage_detail = :detail, updated_at = SYSTIMESTAMP
           WHERE id = :scanId AND user_id = :userId`,
          { stage, detail: `Retry ${attempts}/${maxAttempts} scheduled`, scanId, userId }
        );
      } else {
        await conn.execute(
          `UPDATE ${this.t("scan_jobs")}
           SET status = 'failed', lease_token = NULL, lease_expires_at = NULL,
               last_error = :err, updated_at = SYSTIMESTAMP
           WHERE id = :jobId`,
          { err: truncated, jobId }
        );
        await conn.execute(
          `UPDATE ${this.t("scans")}
           SET status = 'failed', stage = :stage, stage_detail = NULL,
               error = :err, updated_at = SYSTIMESTAMP
           WHERE id = :scanId AND user_id = :userId`,
          { stage, err: `Failed during ${stage}: ${truncated}`.slice(0, 1000), scanId, userId }
        );
      }
    }, true);
  }

  async getSearchLogsForScan(userId: string, scanId: string): Promise<SearchLogRow[]> {
    return this.withConn(async (conn) => {
      const res = await conn.execute<Row>(
        `SELECT * FROM ${this.t("search_log")} WHERE scan_id = :scanId AND user_id = :userId ORDER BY created_at ASC`,
        { scanId, userId }
      );
      return (res.rows ?? []).map(mapSearchLog);
    });
  }

  // --- Evidence Review & History ---

  async getEvidenceById(userId: string, evidenceId: string): Promise<EvidenceRow | null> {
    return this.withConn(async (conn) => {
      const res = await conn.execute<Row>(
        `SELECT * FROM ${this.t("source_evidence")} WHERE id = :evidenceId AND user_id = :userId`,
        { evidenceId, userId }
      );
      return res.rows?.[0] ? mapEvidence(res.rows[0]) : null;
    });
  }

  async updateEvidenceReview(
    userId: string,
    evidenceId: string,
    patch: { match_status?: MatchStatus; resolution_status?: ResolutionStatus; resolution_note?: string | null }
  ): Promise<{ evidence: EvidenceRow; shadow_score: number; breakdown: ScoreBreakdown } | null> {
    return this.withConn(async (conn) => {
      const cur = await conn.execute<Row>(
        `SELECT * FROM ${this.t("source_evidence")} WHERE id = :evidenceId AND user_id = :userId FOR UPDATE`,
        { evidenceId, userId }
      );
      if (!cur.rows?.[0]) return null;
      const scanId = String(cur.rows[0].SCAN_ID);

      const sets: string[] = [];
      const binds: Record<string, unknown> = { evidenceId, userId };
      if (patch.match_status !== undefined) {
        sets.push("match_status = :matchStatus", "match_reviewed_by = 'user'", "match_reviewed_at = SYSTIMESTAMP");
        binds.matchStatus = patch.match_status;
      }
      if (patch.resolution_status !== undefined) {
        sets.push("resolution_status = :resStatus");
        binds.resStatus = patch.resolution_status;
        if (patch.resolution_status === "resolved") {
          sets.push("resolved_at = SYSTIMESTAMP");
        } else {
          sets.push("resolved_at = NULL");
        }
      }
      if (patch.resolution_note !== undefined) {
        sets.push("resolution_note = :resNote");
        binds.resNote = patch.resolution_note;
      }
      if (sets.length > 0) {
        await conn.execute(
          `UPDATE ${this.t("source_evidence")} SET ${sets.join(", ")} WHERE id = :evidenceId AND user_id = :userId`,
          binds
        );
      }

      const [evRes, findings, docsRes] = await Promise.all([
        conn.execute<Row>(`SELECT * FROM ${this.t("source_evidence")} WHERE scan_id = :scanId AND user_id = :userId`, {
          scanId,
          userId,
        }),
        this.getFindingsInConn(conn, userId, scanId),
        conn.execute<Row>(`SELECT * FROM ${this.t("documents")} WHERE scan_id = :scanId AND user_id = :userId`, {
          scanId,
          userId,
        }),
      ]);

      const allEvidence = (evRes.rows ?? []).map(mapEvidence);
      const documents = (docsRes.rows ?? []).map(mapDocument);
      const { score, breakdown, uncertaintyNotes } = computeShadowScore(findings, documents, allEvidence);

      await conn.execute(
        `UPDATE ${this.t("reports")}
         SET shadow_score = :score, score_breakdown = :breakdown, uncertainty_notes = :notes
         WHERE scan_id = :scanId AND user_id = :userId`,
        { score, breakdown: JSON.stringify(breakdown), notes: uncertaintyNotes, scanId, userId }
      );
      await conn.execute(
        `UPDATE ${this.t("scans")} SET shadow_score = :score, updated_at = SYSTIMESTAMP
         WHERE id = :scanId AND user_id = :userId`,
        { score, scanId, userId }
      );
      const updatedEv = allEvidence.find((e) => e.id === evidenceId)!;
      return { evidence: updatedEv, shadow_score: score, breakdown };
    }, true);
  }

  async listAllUserEvidence(userId: string) {
    return this.withConn(async (conn) => {
      const res = await conn.execute<Row>(
        `SELECT e.*, s.subject_name AS S_SUBJECT_NAME, s.created_at AS S_CREATED_AT
         FROM ${this.t("source_evidence")} e
         JOIN ${this.t("scans")} s ON s.id = e.scan_id AND s.user_id = e.user_id
         WHERE e.user_id = :userId
         ORDER BY s.created_at DESC, e.retrieved_at DESC`,
        { userId }
      );
      return (res.rows ?? []).map((r) => ({
        ...mapEvidence(r),
        subject_name: String(r.S_SUBJECT_NAME),
        scan_created_at: iso(r.S_CREATED_AT),
      }));
    });
  }

  // --- Documents ---

  async listDocuments(userId: string, scanId?: string | null): Promise<DocumentRow[]> {
    return this.withConn(async (conn) => {
      const res = scanId
        ? await conn.execute<Row>(
            `SELECT * FROM ${this.t("documents")} WHERE user_id = :userId AND scan_id = :scanId ORDER BY created_at DESC`,
            { userId, scanId }
          )
        : await conn.execute<Row>(
            `SELECT * FROM ${this.t("documents")} WHERE user_id = :userId ORDER BY created_at DESC`,
            { userId }
          );
      return (res.rows ?? []).map(mapDocument);
    });
  }

  async getDocument(userId: string, docId: string): Promise<DocumentRow | null> {
    return this.withConn(async (conn) => {
      const res = await conn.execute<Row>(
        `SELECT * FROM ${this.t("documents")} WHERE id = :docId AND user_id = :userId`,
        { docId, userId }
      );
      return res.rows?.[0] ? mapDocument(res.rows[0]) : null;
    });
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
    return this.withConn(async (conn) => {
      await conn.execute(
        `INSERT INTO ${this.t("documents")}
          (id, user_id, scan_id, storage_path, sha256, original_filename, mime_type, file_size, status)
         VALUES (:id, :userId, :scanId, :storagePath, :sha256, :origName, :mimeType, :fileSize, 'pending')`,
        {
          id,
          userId,
          scanId: input.scan_id,
          storagePath: input.storage_path,
          sha256: input.sha256,
          origName: input.original_filename.slice(0, 200),
          mimeType: input.mime_type,
          fileSize: input.file_size,
        }
      );
      const res = await conn.execute<Row>(`SELECT * FROM ${this.t("documents")} WHERE id = :id`, { id });
      return mapDocument(res.rows![0]);
    }, true);
  }

  async updateDocument(
    userId: string,
    docId: string,
    patch: { status?: DocumentStatus; analysis?: DocumentAnalysis | null; error?: string | null }
  ): Promise<DocumentRow | null> {
    return this.withConn(async (conn) => {
      const sets: string[] = [];
      const binds: Record<string, unknown> = { docId, userId };
      if (patch.status !== undefined) {
        sets.push("status = :status");
        binds.status = patch.status;
      }
      if (patch.analysis !== undefined) {
        sets.push("analysis = :analysis");
        binds.analysis = patch.analysis ? JSON.stringify(patch.analysis) : null;
      }
      if (patch.error !== undefined) {
        sets.push("error = :err");
        binds.err = patch.error;
      }
      if (sets.length > 0) {
        await conn.execute(
          `UPDATE ${this.t("documents")} SET ${sets.join(", ")} WHERE id = :docId AND user_id = :userId`,
          binds
        );
      }
      const res = await conn.execute<Row>(
        `SELECT * FROM ${this.t("documents")} WHERE id = :docId AND user_id = :userId`,
        { docId, userId }
      );
      return res.rows?.[0] ? mapDocument(res.rows[0]) : null;
    }, true);
  }

  async deleteDocument(userId: string, docId: string): Promise<{ deleted: boolean; storage_path: string | null }> {
    return this.withConn(async (conn) => {
      const cur = await conn.execute<Row>(
        `SELECT storage_path FROM ${this.t("documents")} WHERE id = :docId AND user_id = :userId`,
        { docId, userId }
      );
      if (!cur.rows?.[0]) return { deleted: false, storage_path: null };
      const storagePath = String(cur.rows[0].STORAGE_PATH);
      const res = await conn.execute(
        `DELETE FROM ${this.t("documents")} WHERE id = :docId AND user_id = :userId`,
        { docId, userId }
      );
      return { deleted: (res.rowsAffected ?? 0) > 0, storage_path: storagePath };
    }, true);
  }

  // --- Reports ---

  async listReports(userId: string, scanId?: string | null): Promise<ReportListItem[]> {
    return this.withConn(async (conn) => {
      const res = scanId
        ? await conn.execute<Row>(
            `SELECT r.id, r.scan_id, r.shadow_score, r.summary, r.narrative_error, r.created_at, s.subject_name
             FROM ${this.t("reports")} r
             LEFT JOIN ${this.t("scans")} s ON s.id = r.scan_id AND s.user_id = r.user_id
             WHERE r.user_id = :userId AND r.scan_id = :scanId
             ORDER BY r.created_at DESC`,
            { userId, scanId }
          )
        : await conn.execute<Row>(
            `SELECT r.id, r.scan_id, r.shadow_score, r.summary, r.narrative_error, r.created_at, s.subject_name
             FROM ${this.t("reports")} r
             LEFT JOIN ${this.t("scans")} s ON s.id = r.scan_id AND s.user_id = r.user_id
             WHERE r.user_id = :userId
             ORDER BY r.created_at DESC FETCH FIRST 50 ROWS ONLY`,
            { userId }
          );
      return (res.rows ?? []).map((r) => ({
        id: String(r.ID),
        scan_id: String(r.SCAN_ID),
        shadow_score: Number(r.SHADOW_SCORE),
        summary: String(r.SUMMARY ?? ""),
        narrative_error: (r.NARRATIVE_ERROR as string | null) ?? null,
        created_at: iso(r.CREATED_AT),
        subject_name: (r.SUBJECT_NAME as string | null) ?? null,
      }));
    });
  }

  async getReportBundle(userId: string, reportId: string): Promise<ReportBundle | null> {
    return this.withConn(async (conn) => {
      const rRes = await conn.execute<Row>(
        `SELECT * FROM ${this.t("reports")} WHERE id = :reportId AND user_id = :userId`,
        { reportId, userId }
      );
      if (!rRes.rows?.[0]) return null;
      const report = mapReport(rRes.rows[0]);
      const scanId = report.scan_id;

      const [sRes, findings, eRes, dRes, cRes, slRes] = await Promise.all([
        conn.execute<Row>(`SELECT * FROM ${this.t("scans")} WHERE id = :scanId AND user_id = :userId`, { scanId, userId }),
        this.getFindingsInConn(conn, userId, scanId),
        conn.execute<Row>(
          `SELECT * FROM ${this.t("source_evidence")} WHERE scan_id = :scanId AND user_id = :userId ORDER BY relevance DESC NULLS LAST`,
          { scanId, userId }
        ),
        conn.execute<Row>(
          `SELECT * FROM ${this.t("documents")} WHERE scan_id = :scanId AND user_id = :userId ORDER BY created_at DESC`,
          { scanId, userId }
        ),
        conn.execute<Row>(
          `SELECT * FROM ${this.t("consents")} WHERE scan_id = :scanId AND user_id = :userId ORDER BY granted_at DESC FETCH FIRST 1 ROWS ONLY`,
          { scanId, userId }
        ),
        conn.execute<Row>(
          `SELECT * FROM ${this.t("search_log")} WHERE scan_id = :scanId AND user_id = :userId ORDER BY created_at ASC`,
          { scanId, userId }
        ),
      ]);

      return {
        report,
        scan: sRes.rows?.[0] ? mapScan(sRes.rows[0]) : null,
        findings,
        evidence: (eRes.rows ?? []).map(mapEvidence),
        documents: (dRes.rows ?? []).map(mapDocument),
        consent: cRes.rows?.[0] ? mapConsent(cRes.rows[0]) : null,
        searchLog: (slRes.rows ?? []).map(mapSearchLog),
      };
    });
  }

  async updateReportNarrative(
    userId: string,
    reportId: string,
    patch: { summary: string; narrative: string | null; narrative_error: string | null; recommended_actions: RecommendedAction[] }
  ): Promise<ReportRow | null> {
    return this.withConn(async (conn) => {
      const res = await conn.execute(
        `UPDATE ${this.t("reports")}
         SET summary = :summary, narrative = :narrative, narrative_error = :narrativeError, recommended_actions = :actions
         WHERE id = :reportId AND user_id = :userId`,
        {
          summary: patch.summary,
          narrative: patch.narrative,
          narrativeError: patch.narrative_error,
          actions: JSON.stringify(patch.recommended_actions),
          reportId,
          userId,
        }
      );
      if ((res.rowsAffected ?? 0) === 0) return null;
      const updated = await conn.execute<Row>(
        `SELECT * FROM ${this.t("reports")} WHERE id = :reportId AND user_id = :userId`,
        { reportId, userId }
      );
      return updated.rows?.[0] ? mapReport(updated.rows[0]) : null;
    }, true);
  }

  // --- Remediation Tasks ---

  async listRemediationTasks(userId: string): Promise<RemediationTaskRow[]> {
    return this.withConn(async (conn) => {
      const res = await conn.execute<Row>(
        `SELECT * FROM ${this.t("remediation_tasks")} WHERE user_id = :userId ORDER BY created_at DESC`,
        { userId }
      );
      return (res.rows ?? []).map(mapRemediation);
    });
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
    return this.withConn(async (conn) => {
      await conn.execute(
        `INSERT INTO ${this.t("remediation_tasks")}
          (id, user_id, scan_id, evidence_id, title, category, priority, status, template_key, notes)
         VALUES (:id, :userId, :scanId, :evidenceId, :title, :category, :priority, 'todo', :templateKey, :notes)`,
        {
          id,
          userId,
          scanId: input.scan_id ?? null,
          evidenceId: input.evidence_id ?? null,
          title: input.title.slice(0, 200),
          category: input.category ?? "privacy_hardening",
          priority: input.priority ?? "medium",
          templateKey: input.template_key ?? null,
          notes: input.notes ?? null,
        }
      );
      const res = await conn.execute<Row>(`SELECT * FROM ${this.t("remediation_tasks")} WHERE id = :id`, { id });
      return mapRemediation(res.rows![0]);
    }, true);
  }

  async updateRemediationTask(
    userId: string,
    taskId: string,
    patch: { status?: RemediationStatus; notes?: string | null; priority?: Severity; title?: string }
  ): Promise<RemediationTaskRow | null> {
    return this.withConn(async (conn) => {
      const sets = ["updated_at = SYSTIMESTAMP"];
      const binds: Record<string, unknown> = { taskId, userId };
      if (patch.status !== undefined) {
        sets.push("status = :status");
        binds.status = patch.status;
        if (patch.status === "done") sets.push("completed_at = SYSTIMESTAMP");
        else sets.push("completed_at = NULL");
      }
      if (patch.notes !== undefined) {
        sets.push("notes = :notes");
        binds.notes = patch.notes;
      }
      if (patch.priority !== undefined) {
        sets.push("priority = :priority");
        binds.priority = patch.priority;
      }
      if (patch.title !== undefined) {
        sets.push("title = :title");
        binds.title = patch.title.slice(0, 200);
      }
      const res = await conn.execute(
        `UPDATE ${this.t("remediation_tasks")} SET ${sets.join(", ")} WHERE id = :taskId AND user_id = :userId`,
        binds
      );
      if ((res.rowsAffected ?? 0) === 0) return null;
      const updated = await conn.execute<Row>(
        `SELECT * FROM ${this.t("remediation_tasks")} WHERE id = :taskId AND user_id = :userId`,
        { taskId, userId }
      );
      return updated.rows?.[0] ? mapRemediation(updated.rows[0]) : null;
    }, true);
  }

  async deleteRemediationTask(userId: string, taskId: string): Promise<boolean> {
    return this.withConn(async (conn) => {
      const res = await conn.execute(
        `DELETE FROM ${this.t("remediation_tasks")} WHERE id = :taskId AND user_id = :userId`,
        { taskId, userId }
      );
      return (res.rowsAffected ?? 0) > 0;
    }, true);
  }

  // --- Audit, Metrics & Export ---

  async recordAuditEvent(input: {
    user_id: string | null;
    event_type: string;
    resource_type?: string | null;
    resource_id?: string | null;
    outcome?: "ok" | "denied" | "failed";
    detail?: string | null;
  }): Promise<void> {
    await this.withConn(async (conn) => {
      await conn.execute(
        `INSERT INTO ${this.t("audit_events")} (id, user_id, event_type, resource_type, resource_id, outcome, detail)
         VALUES (:id, :userId, :eventType, :resType, :resId, :outcome, :detail)`,
        {
          id: crypto.randomUUID(),
          userId: input.user_id,
          eventType: input.event_type,
          resType: input.resource_type ?? null,
          resId: input.resource_id ?? null,
          outcome: input.outcome ?? "ok",
          detail: input.detail ?? null,
        }
      );
    }, true);
  }

  async listAuditEvents(userId: string, limit = 50): Promise<AuditEventRow[]> {
    return this.withConn(async (conn) => {
      const res = await conn.execute<Row>(
        `SELECT * FROM ${this.t("audit_events")} WHERE user_id = :userId ORDER BY created_at DESC FETCH FIRST :lim ROWS ONLY`,
        { userId, lim: Math.min(100, Math.max(1, limit)) }
      );
      return (res.rows ?? []).map(mapAudit);
    });
  }

  async getProviderMetricsSummary(userId: string): Promise<ProviderMetricsSummary> {
    return this.withConn(async (conn) => {
      const [scanStats, srcStats] = await Promise.all([
        conn.execute<Row>(
          `SELECT status, COUNT(*) AS CNT FROM ${this.t("scans")} WHERE user_id = :userId GROUP BY status`,
          { userId }
        ),
        conn.execute<Row>(
          `SELECT source,
                  COUNT(*) AS TOTAL,
                  SUM(CASE WHEN outcome = 'ok' THEN 1 ELSE 0 END) AS OK_CNT,
                  SUM(CASE WHEN outcome = 'empty' THEN 1 ELSE 0 END) AS EMPTY_CNT,
                  SUM(CASE WHEN outcome = 'failed' THEN 1 ELSE 0 END) AS FAIL_CNT,
                  AVG(duration_ms) AS AVG_MS
           FROM ${this.t("search_log")}
           WHERE user_id = :userId
           GROUP BY source
           ORDER BY TOTAL DESC`,
          { userId }
        ),
      ]);
      const counts = new Map<string, number>();
      let total = 0;
      for (const r of scanStats.rows ?? []) {
        const cnt = Number(r.CNT ?? 0);
        counts.set(String(r.STATUS), cnt);
        total += cnt;
      }
      return {
        total_scans: total,
        completed_scans: counts.get("completed") ?? 0,
        failed_scans: counts.get("failed") ?? 0,
        cancelled_scans: counts.get("cancelled") ?? 0,
        sources: (srcStats.rows ?? []).map((r) => ({
          source: String(r.SOURCE),
          total: Number(r.TOTAL ?? 0),
          ok: Number(r.OK_CNT ?? 0),
          empty: Number(r.EMPTY_CNT ?? 0),
          failed: Number(r.FAIL_CNT ?? 0),
          avg_duration_ms: r.AVG_MS === null || r.AVG_MS === undefined ? null : Math.round(Number(r.AVG_MS)),
        })),
      };
    });
  }

  async exportUserData(userId: string): Promise<UserExportBundle | null> {
    return this.withConn(async (conn) => {
      const uRes = await conn.execute<Row>(
        `SELECT * FROM ${this.t("app_users")} WHERE id = :userId AND deleted_at IS NULL`,
        { userId }
      );
      if (!uRes.rows?.[0]) return null;
      const fullUser = mapUser(uRes.rows[0]);
      const { password_hash: _omit, ...safeUser } = fullUser;
      void _omit;

      const [prefs, consents, scans, evidence, findings, reports, docs, tasks, audits] = await Promise.all([
        this.getPreferences(userId),
        conn.execute<Row>(`SELECT * FROM ${this.t("consents")} WHERE user_id = :userId`, { userId }),
        conn.execute<Row>(`SELECT * FROM ${this.t("scans")} WHERE user_id = :userId`, { userId }),
        conn.execute<Row>(`SELECT * FROM ${this.t("source_evidence")} WHERE user_id = :userId`, { userId }),
        conn.execute<Row>(`SELECT * FROM ${this.t("agent_findings")} WHERE user_id = :userId`, { userId }),
        conn.execute<Row>(`SELECT * FROM ${this.t("reports")} WHERE user_id = :userId`, { userId }),
        conn.execute<Row>(`SELECT * FROM ${this.t("documents")} WHERE user_id = :userId`, { userId }),
        conn.execute<Row>(`SELECT * FROM ${this.t("remediation_tasks")} WHERE user_id = :userId`, { userId }),
        conn.execute<Row>(`SELECT * FROM ${this.t("audit_events")} WHERE user_id = :userId ORDER BY created_at DESC`, {
          userId,
        }),
      ]);

      return {
        exported_at: new Date().toISOString(),
        user: safeUser,
        preferences: prefs,
        consents: (consents.rows ?? []).map(mapConsent),
        scans: (scans.rows ?? []).map(mapScan),
        evidence: (evidence.rows ?? []).map(mapEvidence),
        findings: (findings.rows ?? []).map((r) => mapFinding(r, [])),
        reports: (reports.rows ?? []).map(mapReport),
        documents: (docs.rows ?? []).map(mapDocument),
        remediation_tasks: (tasks.rows ?? []).map(mapRemediation),
        audit_events: (audits.rows ?? []).map(mapAudit),
      };
    });
  }
}
