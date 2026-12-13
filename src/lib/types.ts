export type Severity = "low" | "medium" | "high" | "critical";
export type ScanStatus = "pending" | "running" | "completed" | "failed" | "cancelled";
export type ScanStage =
  | "queued"
  | "collecting"
  | "researching"
  | "matching"
  | "reporting"
  | "scoring"
  | "done"
  | "failed"
  | "cancelled";

export type AuthorityBasis = "self_identity" | "authorized_representative";
export type UserRole = "user" | "admin";
export type ConsentType = "identity_scan" | "document_processing" | "privacy_policy";

export interface AppUserRow {
  id: string;
  auth_subject: string;
  email: string;
  full_name: string | null;
  password_hash: string | null;
  role: UserRole;
  email_verified_at: string | null;
  requires_password_reset: boolean;
  migrated_from_supabase_at: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PublicUser {
  id: string;
  email: string;
  full_name: string | null;
  role: UserRole;
  email_verified: boolean;
  requires_password_reset: boolean;
  created_at: string;
}

export interface AuthSessionRow {
  id: string;
  user_id: string;
  token_hash: string;
  user_agent_label: string | null;
  ip_prefix: string | null;
  expires_at: string;
  revoked_at: string | null;
  last_seen_at: string;
  created_at: string;
}

export interface AuthTokenRow {
  id: string;
  user_id: string;
  purpose: "verify_email" | "password_reset";
  token_hash: string;
  expires_at: string;
  used_at: string | null;
  created_at: string;
}

export interface UserPreferencesRow {
  user_id: string;
  retention_days: number;
  minimize_exports: boolean;
  allow_document_ai: boolean;
  updated_at: string;
}

export interface ConsentRow {
  id: string;
  user_id: string;
  scan_id: string | null;
  consent_type: ConsentType;
  authority_basis: AuthorityBasis;
  statement: string;
  granted: boolean;
  granted_at: string;
  withdrawn_at: string | null;
}

export interface ScanRow {
  id: string;
  user_id: string;
  subject_name: string;
  handles: string[];
  profile_links: string[];
  context: string | null;
  authority_basis: AuthorityBasis;
  status: ScanStatus;
  stage: ScanStage;
  stage_detail: string | null;
  error: string | null;
  shadow_score: number | null;
  cancelled_at: string | null;
  created_at: string;
  updated_at: string;
}

export type ScanJobStatus = "queued" | "running" | "completed" | "failed" | "cancelled";

export interface ScanJobRow {
  id: string;
  scan_id: string;
  user_id: string;
  status: ScanJobStatus;
  attempt_count: number;
  max_attempts: number;
  available_at: string;
  lease_expires_at: string | null;
  lease_token: string | null;
  heartbeat_at: string | null;
  worker_id: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export type MatchStatus = "unreviewed" | "confirmed" | "possible" | "rejected";
export type ResolutionStatus = "open" | "resolved" | "mitigated";

export interface EvidenceRow {
  id: string;
  scan_id: string;
  user_id?: string;
  url: string;
  title: string;
  excerpt: string | null;
  source_type: string;
  query: string | null;
  relevance: number | null;
  retrieved_at: string;
  created_at?: string;
  match_status: MatchStatus;
  match_quotes: string[];
  match_conflicting: string[];
  match_notes: string | null;
  match_similarity: number | null;
  match_reviewed_by: "agent" | "user" | null;
  match_reviewed_at: string | null;
  resolution_status?: ResolutionStatus;
  resolution_note?: string | null;
  resolved_at?: string | null;
}

export type SearchOutcome = "ok" | "empty" | "failed";

export interface SearchLogRow {
  id: string;
  scan_id: string;
  user_id: string;
  source: string;
  query: string | null;
  result_count: number;
  outcome: SearchOutcome;
  duration_ms: number | null;
  detail: string | null;
  created_at: string;
}

export type AgentName = "research" | "match" | "report";

export interface FindingRow {
  id: string;
  scan_id: string;
  user_id?: string;
  agent: AgentName;
  finding_type: string;
  title: string;
  description: string | null;
  severity: Severity;
  confidence: number;
  needs_review: boolean;
  evidence_ids: string[];
  data: Record<string, unknown>;
  created_at: string;
}

export interface ScoreBreakdown {
  exposure: number;
  connections: number;
  impersonation: number;
  documents: number;
  weights: Record<string, number>;
  reviewed_evidence: number;
}

export interface RecommendedAction {
  title: string;
  detail: string;
  priority: Severity;
}

export interface ReportRow {
  id: string;
  scan_id: string;
  user_id: string;
  shadow_score: number;
  score_breakdown: ScoreBreakdown;
  summary: string;
  narrative: string | null;
  narrative_error: string | null;
  recommended_actions: RecommendedAction[];
  uncertainty_notes: string | null;
  created_at: string;
}

export interface ConsistencyCheck {
  field: string;
  observation: string;
  status: "consistent" | "inconsistent" | "unverifiable";
}

export interface DocumentAnomaly {
  kind: "ocr" | "consistency" | "metadata";
  observation: string;
  severity: Severity;
}

export interface DocumentAnalysis {
  ocr_text: string;
  fields: Record<string, string>;
  consistency: ConsistencyCheck[];
  anomalies: DocumentAnomaly[];
  notes: string;
}

export type DocumentStatus = "pending" | "analyzed" | "failed";

export interface DocumentRow {
  id: string;
  user_id: string;
  scan_id: string | null;
  storage_path: string;
  sha256: string | null;
  original_filename: string;
  mime_type: string;
  file_size: number;
  status: DocumentStatus;
  analysis: DocumentAnalysis | null;
  error: string | null;
  created_at: string;
}

export type RemediationStatus = "todo" | "in_progress" | "done" | "dismissed";

export interface RemediationTaskRow {
  id: string;
  user_id: string;
  scan_id: string | null;
  evidence_id: string | null;
  title: string;
  category: string;
  priority: Severity;
  status: RemediationStatus;
  template_key: string | null;
  notes: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuditEventRow {
  id: string;
  user_id: string | null;
  event_type: string;
  resource_type: string | null;
  resource_id: string | null;
  outcome: "ok" | "denied" | "failed";
  detail: string | null;
  created_at: string;
}

export interface ScanInput {
  subject_name: string;
  handles: string[];
  profile_links: string[];
  context: string | null;
  authority_basis: AuthorityBasis;
  consent_statement: string;
}
