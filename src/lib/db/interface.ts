import type {
  AgentName,
  AppUserRow,
  AuditEventRow,
  AuthSessionRow,
  AuthTokenRow,
  AuthorityBasis,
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
  SearchOutcome,
  Severity,
  UserPreferencesRow,
  UserRole,
} from "@/lib/types";

export interface CreateUserInput {
  id?: string;
  auth_subject?: string;
  email: string;
  full_name: string | null;
  password_hash: string | null;
  role?: UserRole;
  email_verified_at?: string | null;
  requires_password_reset?: boolean;
  migrated_from_supabase_at?: string | null;
}

export interface CreateSessionInput {
  id: string;
  user_id: string;
  token_hash: string;
  user_agent_label: string | null;
  ip_prefix: string | null;
  expires_at: string;
}

export interface CreateTokenInput {
  id: string;
  user_id: string;
  purpose: "verify_email" | "password_reset";
  token_hash: string;
  expires_at: string;
}

export interface CreateScanInput {
  user_id: string;
  subject_name: string;
  handles: string[];
  profile_links: string[];
  context: string | null;
  authority_basis: AuthorityBasis;
  consent_statement: string;
}

export interface NewEvidenceInput {
  url: string;
  title: string;
  excerpt: string | null;
  source_type: string;
  query: string | null;
  relevance: number | null;
  retrieved_at: string;
}

export interface NewSearchLogInput {
  source: string;
  query: string | null;
  result_count: number;
  outcome: SearchOutcome;
  duration_ms: number | null;
  detail: string | null;
}

export interface NewFindingInput {
  finding_type: string;
  title: string;
  description: string | null;
  severity: Severity;
  confidence: number;
  needs_review: boolean;
  evidence_ids: string[];
  data: Record<string, unknown>;
}

export interface MatchClassificationPatch {
  evidence_id: string;
  status: MatchStatus;
  matching_quotes: string[];
  conflicting_quotes: string[];
  reasoning: string | null;
  similarity: number;
}

export interface ReportBundle {
  report: ReportRow;
  scan: ScanRow | null;
  findings: FindingRow[];
  evidence: EvidenceRow[];
  documents: DocumentRow[];
  consent: ConsentRow | null;
  searchLog: SearchLogRow[];
}

export interface ReportListItem {
  id: string;
  scan_id: string;
  shadow_score: number;
  summary: string;
  narrative_error: string | null;
  created_at: string;
  subject_name: string | null;
}

export interface ProviderMetricsSummary {
  total_scans: number;
  completed_scans: number;
  failed_scans: number;
  cancelled_scans: number;
  sources: {
    source: string;
    total: number;
    ok: number;
    empty: number;
    failed: number;
    avg_duration_ms: number | null;
  }[];
}

export interface UserExportBundle {
  exported_at: string;
  user: Omit<AppUserRow, "password_hash">;
  preferences: UserPreferencesRow;
  consents: ConsentRow[];
  scans: ScanRow[];
  evidence: EvidenceRow[];
  findings: FindingRow[];
  reports: ReportRow[];
  documents: DocumentRow[];
  remediation_tasks: RemediationTaskRow[];
  audit_events: AuditEventRow[];
}

export interface DataStore {
  readonly backendName: "oracle" | "d1" | "memory-test";
  ping(): Promise<{ ok: boolean; backend: "oracle" | "d1" | "memory-test"; latencyMs: number; error?: string }>;
  close(): Promise<void>;

  // Users & Auth
  createUser(input: CreateUserInput): Promise<AppUserRow>;
  getUserById(userId: string): Promise<AppUserRow | null>;
  getUserByEmail(email: string): Promise<AppUserRow | null>;
  getUserByAuthSubject(subject: string): Promise<AppUserRow | null>;
  updateUser(
    userId: string,
    patch: Partial<Pick<AppUserRow, "full_name" | "password_hash" | "email_verified_at" | "requires_password_reset">>
  ): Promise<AppUserRow | null>;
  deleteAccountCascade(userId: string): Promise<{ deleted: boolean; storagePaths: string[] }>;

  // Sessions & Tokens
  createSession(input: CreateSessionInput): Promise<AuthSessionRow>;
  getActiveSessionByTokenHash(tokenHash: string): Promise<{ session: AuthSessionRow; user: AppUserRow } | null>;
  touchSession(sessionId: string): Promise<void>;
  listUserSessions(userId: string): Promise<AuthSessionRow[]>;
  revokeSession(userId: string, sessionId: string): Promise<boolean>;
  revokeAllUserSessions(userId: string, exceptSessionId?: string): Promise<number>;
  createAuthToken(input: CreateTokenInput): Promise<AuthTokenRow>;
  consumeAuthToken(tokenHash: string, purpose: "verify_email" | "password_reset"): Promise<AuthTokenRow | null>;

  // Preferences & Consents
  getPreferences(userId: string): Promise<UserPreferencesRow>;
  upsertPreferences(
    userId: string,
    patch: Partial<Pick<UserPreferencesRow, "retention_days" | "minimize_exports" | "allow_document_ai">>
  ): Promise<UserPreferencesRow>;
  recordConsent(input: {
    user_id: string;
    scan_id?: string | null;
    consent_type: ConsentType;
    authority_basis: AuthorityBasis;
    statement: string;
    granted: boolean;
  }): Promise<ConsentRow>;
  listConsents(userId: string): Promise<ConsentRow[]>;
  hasActiveConsent(userId: string, consentType: ConsentType, scanId?: string | null): Promise<boolean>;
  withdrawConsent(userId: string, consentId: string): Promise<ConsentRow | null>;

  // Scans & Jobs (User-scoped)
  createScanWithConsentAndJob(input: CreateScanInput): Promise<{ scan: ScanRow; job: ScanJobRow; consent: ConsentRow }>;
  listScans(userId: string, limit?: number): Promise<ScanRow[]>;
  getScan(userId: string, scanId: string): Promise<{ scan: ScanRow; job: ScanJobRow | null; reportId: string | null } | null>;
  deleteScan(userId: string, scanId: string): Promise<boolean>;
  cancelScan(userId: string, scanId: string): Promise<{ scan: ScanRow; job: ScanJobRow | null } | null>;
  retryScan(userId: string, scanId: string): Promise<{ scan: ScanRow; job: ScanJobRow } | null>;

  // Worker Queue & Fenced Stage Commits
  claimNextJob(workerId: string, leaseSeconds: number): Promise<ScanJobRow | null>;
  heartbeatJob(jobId: string, leaseToken: string, leaseSeconds: number): Promise<boolean>;
  isJobFenced(jobId: string, leaseToken: string): Promise<boolean>;
  getScanForWorker(scanId: string, userId: string, jobId: string, leaseToken: string): Promise<ScanRow | null>;
  updateScanStageFenced(
    scanId: string,
    userId: string,
    jobId: string,
    leaseToken: string,
    patch: { status?: ScanStatus; stage?: ScanStage; stage_detail?: string | null }
  ): Promise<boolean>;
  saveEvidenceAndSearchLogFenced(
    scanId: string,
    userId: string,
    jobId: string,
    leaseToken: string,
    evidence: NewEvidenceInput[],
    searchLogs: NewSearchLogInput[]
  ): Promise<boolean>;
  getEvidenceForScan(userId: string, scanId: string): Promise<EvidenceRow[]>;
  saveFindingsFenced(
    scanId: string,
    userId: string,
    jobId: string,
    leaseToken: string,
    agent: AgentName,
    findings: NewFindingInput[]
  ): Promise<boolean>;
  applyMatchClassificationsFenced(
    scanId: string,
    userId: string,
    jobId: string,
    leaseToken: string,
    classifications: MatchClassificationPatch[]
  ): Promise<boolean>;
  getFindingsForScan(userId: string, scanId: string): Promise<FindingRow[]>;
  getDocumentsForScan(userId: string, scanId: string): Promise<DocumentRow[]>;
  upsertReportAndCompleteScanFenced(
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
  ): Promise<boolean>;
  failOrRequeueJobFenced(
    jobId: string,
    scanId: string,
    userId: string,
    leaseToken: string,
    stage: ScanStage,
    errorMessage: string,
    backoffSeconds: number
  ): Promise<void>;
  getSearchLogsForScan(userId: string, scanId: string): Promise<SearchLogRow[]>;

  // Evidence Review & History
  getEvidenceById(userId: string, evidenceId: string): Promise<EvidenceRow | null>;
  updateEvidenceReview(
    userId: string,
    evidenceId: string,
    patch: {
      match_status?: MatchStatus;
      resolution_status?: ResolutionStatus;
      resolution_note?: string | null;
    }
  ): Promise<{ evidence: EvidenceRow; shadow_score: number; breakdown: ScoreBreakdown } | null>;
  listAllUserEvidence(userId: string): Promise<(EvidenceRow & { subject_name?: string; scan_created_at?: string })[]>;

  // Documents
  listDocuments(userId: string, scanId?: string | null): Promise<DocumentRow[]>;
  getDocument(userId: string, docId: string): Promise<DocumentRow | null>;
  createDocument(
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
  ): Promise<DocumentRow>;
  updateDocument(
    userId: string,
    docId: string,
    patch: { status?: DocumentStatus; analysis?: DocumentAnalysis | null; error?: string | null }
  ): Promise<DocumentRow | null>;
  deleteDocument(userId: string, docId: string): Promise<{ deleted: boolean; storage_path: string | null }>;

  // Reports
  listReports(userId: string, scanId?: string | null): Promise<ReportListItem[]>;
  getReportBundle(userId: string, reportId: string): Promise<ReportBundle | null>;
  updateReportNarrative(
    userId: string,
    reportId: string,
    patch: { summary: string; narrative: string | null; narrative_error: string | null; recommended_actions: RecommendedAction[] }
  ): Promise<ReportRow | null>;

  // Remediation Tasks
  listRemediationTasks(userId: string): Promise<RemediationTaskRow[]>;
  createRemediationTask(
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
  ): Promise<RemediationTaskRow>;
  updateRemediationTask(
    userId: string,
    taskId: string,
    patch: { status?: RemediationStatus; notes?: string | null; priority?: Severity; title?: string }
  ): Promise<RemediationTaskRow | null>;
  deleteRemediationTask(userId: string, taskId: string): Promise<boolean>;

  // Audit, Metrics & Export
  recordAuditEvent(input: {
    user_id: string | null;
    event_type: string;
    resource_type?: string | null;
    resource_id?: string | null;
    outcome?: "ok" | "denied" | "failed";
    detail?: string | null;
  }): Promise<void>;
  listAuditEvents(userId: string, limit?: number): Promise<AuditEventRow[]>;
  getProviderMetricsSummary(userId: string): Promise<ProviderMetricsSummary>;
  exportUserData(userId: string): Promise<UserExportBundle | null>;
}
