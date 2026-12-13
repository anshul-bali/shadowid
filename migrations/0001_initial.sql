-- ShadowID 2.0 D1 Migration 001: Core identity, scans, consents, evidence, findings, documents, reports, search_log

CREATE TABLE IF NOT EXISTS app_users (
  id TEXT PRIMARY KEY,
  auth_subject TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT,
  password_hash TEXT,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  email_verified_at TEXT,
  requires_password_reset INTEGER NOT NULL DEFAULT 0 CHECK (requires_password_reset IN (0, 1)),
  migrated_from_supabase_at TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS app_users_email_idx ON app_users(email);

CREATE TABLE IF NOT EXISTS scans (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  subject_name TEXT NOT NULL,
  handles TEXT NOT NULL DEFAULT '[]',
  profile_links TEXT NOT NULL DEFAULT '[]',
  context TEXT,
  authority_basis TEXT NOT NULL DEFAULT 'self_identity',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'completed', 'failed', 'cancelled')),
  stage TEXT NOT NULL DEFAULT 'queued' CHECK (stage IN ('queued', 'collecting', 'researching', 'matching', 'reporting', 'scoring', 'done', 'failed', 'cancelled')),
  stage_detail TEXT,
  error TEXT,
  shadow_score INTEGER CHECK (shadow_score IS NULL OR (shadow_score >= 0 AND shadow_score <= 100)),
  cancelled_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (id, user_id)
);
CREATE INDEX IF NOT EXISTS scans_owner_idx ON scans(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS consents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  scan_id TEXT,
  consent_type TEXT NOT NULL DEFAULT 'identity_scan' CHECK (consent_type IN ('identity_scan', 'document_processing', 'privacy_policy')),
  authority_basis TEXT NOT NULL DEFAULT 'self_identity',
  statement TEXT NOT NULL,
  granted INTEGER NOT NULL DEFAULT 0 CHECK (granted IN (0, 1)),
  granted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  withdrawn_at TEXT,
  FOREIGN KEY (scan_id, user_id) REFERENCES scans(id, user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS consents_scan_idx ON consents(scan_id, user_id);
CREATE INDEX IF NOT EXISTS consents_user_idx ON consents(user_id, granted_at DESC);

CREATE TABLE IF NOT EXISTS source_evidence (
  id TEXT PRIMARY KEY,
  scan_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  excerpt TEXT,
  source_type TEXT NOT NULL DEFAULT 'web',
  query TEXT,
  relevance REAL,
  retrieved_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  match_status TEXT NOT NULL DEFAULT 'unreviewed' CHECK (match_status IN ('unreviewed', 'confirmed', 'possible', 'rejected')),
  match_quotes TEXT NOT NULL DEFAULT '[]',
  match_conflicting TEXT NOT NULL DEFAULT '[]',
  match_notes TEXT,
  match_similarity REAL,
  match_reviewed_by TEXT CHECK (match_reviewed_by IS NULL OR match_reviewed_by IN ('agent', 'user')),
  match_reviewed_at TEXT,
  resolution_status TEXT NOT NULL DEFAULT 'open' CHECK (resolution_status IN ('open', 'resolved', 'mitigated')),
  resolution_note TEXT,
  resolved_at TEXT,
  FOREIGN KEY (scan_id, user_id) REFERENCES scans(id, user_id) ON DELETE CASCADE,
  UNIQUE (id, scan_id, user_id)
);
CREATE INDEX IF NOT EXISTS evidence_scan_idx ON source_evidence(scan_id, user_id);
CREATE INDEX IF NOT EXISTS evidence_user_idx ON source_evidence(user_id, retrieved_at DESC);

CREATE TABLE IF NOT EXISTS agent_findings (
  id TEXT PRIMARY KEY,
  scan_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  agent TEXT NOT NULL CHECK (agent IN ('research', 'match', 'report')),
  finding_type TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  severity TEXT NOT NULL DEFAULT 'low' CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  confidence REAL NOT NULL DEFAULT 0.5 CHECK (confidence >= 0 AND confidence <= 1),
  needs_review INTEGER NOT NULL DEFAULT 0 CHECK (needs_review IN (0, 1)),
  data TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (scan_id, user_id) REFERENCES scans(id, user_id) ON DELETE CASCADE,
  UNIQUE (id, scan_id, user_id)
);
CREATE INDEX IF NOT EXISTS findings_scan_idx ON agent_findings(scan_id, user_id);

CREATE TABLE IF NOT EXISTS finding_evidence (
  finding_id TEXT NOT NULL,
  evidence_id TEXT NOT NULL,
  scan_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  PRIMARY KEY (finding_id, evidence_id),
  FOREIGN KEY (finding_id, scan_id, user_id) REFERENCES agent_findings(id, scan_id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (evidence_id, scan_id, user_id) REFERENCES source_evidence(id, scan_id, user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS finding_evidence_source_idx ON finding_evidence(evidence_id, scan_id, user_id);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  scan_id TEXT,
  storage_path TEXT NOT NULL,
  sha256 TEXT,
  original_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size INTEGER NOT NULL CHECK (file_size >= 0 AND file_size <= 10485760),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'analyzed', 'failed')),
  analysis TEXT,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (scan_id, user_id) REFERENCES scans(id, user_id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS documents_scan_idx ON documents(scan_id, user_id);
CREATE INDEX IF NOT EXISTS documents_owner_idx ON documents(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  scan_id TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  shadow_score INTEGER NOT NULL CHECK (shadow_score >= 0 AND shadow_score <= 100),
  score_breakdown TEXT NOT NULL DEFAULT '{}',
  summary TEXT NOT NULL,
  narrative TEXT,
  narrative_error TEXT,
  recommended_actions TEXT NOT NULL DEFAULT '[]',
  uncertainty_notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (scan_id, user_id) REFERENCES scans(id, user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS reports_owner_idx ON reports(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS search_log (
  id TEXT PRIMARY KEY,
  scan_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  source TEXT NOT NULL,
  query TEXT,
  result_count INTEGER NOT NULL DEFAULT 0 CHECK (result_count >= 0),
  outcome TEXT NOT NULL DEFAULT 'ok' CHECK (outcome IN ('ok', 'empty', 'failed')),
  duration_ms INTEGER,
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (scan_id, user_id) REFERENCES scans(id, user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS search_log_scan_idx ON search_log(scan_id, user_id);
