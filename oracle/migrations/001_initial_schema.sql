-- ShadowID 2.0 Migration 001: Core identity, scans, consents, evidence, findings, documents, reports, search_log
-- Execute as RM_SHADOWID_OWNER (never as ADMIN).

CREATE TABLE schema_migrations (
  version VARCHAR2(64 CHAR) PRIMARY KEY,
  name VARCHAR2(200 CHAR) NOT NULL,
  checksum VARCHAR2(64 CHAR) NOT NULL,
  applied_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL
);

CREATE TABLE app_users (
  id VARCHAR2(36 CHAR) PRIMARY KEY,
  auth_subject VARCHAR2(255 CHAR) NOT NULL UNIQUE,
  email VARCHAR2(320 CHAR) NOT NULL UNIQUE,
  full_name VARCHAR2(120 CHAR),
  password_hash VARCHAR2(255 CHAR),
  role VARCHAR2(20 CHAR) DEFAULT 'user' NOT NULL CHECK (role IN ('user','admin')),
  email_verified_at TIMESTAMP WITH TIME ZONE,
  requires_password_reset NUMBER(1) DEFAULT 0 NOT NULL CHECK (requires_password_reset IN (0,1)),
  migrated_from_supabase_at TIMESTAMP WITH TIME ZONE,
  deleted_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL
);
CREATE INDEX app_users_email_idx ON app_users(email);

CREATE TABLE scans (
  id VARCHAR2(36 CHAR) PRIMARY KEY,
  user_id VARCHAR2(36 CHAR) NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  subject_name VARCHAR2(120 CHAR) NOT NULL,
  handles CLOB DEFAULT '[]' NOT NULL CHECK (handles IS JSON),
  profile_links CLOB DEFAULT '[]' NOT NULL CHECK (profile_links IS JSON),
  context CLOB,
  authority_basis VARCHAR2(60 CHAR) DEFAULT 'self_identity' NOT NULL,
  status VARCHAR2(16 CHAR) DEFAULT 'pending' NOT NULL CHECK (status IN ('pending','running','completed','failed','cancelled')),
  stage VARCHAR2(20 CHAR) DEFAULT 'queued' NOT NULL CHECK (stage IN ('queued','collecting','researching','matching','reporting','scoring','done','failed','cancelled')),
  stage_detail CLOB,
  error CLOB,
  shadow_score NUMBER(3) CHECK (shadow_score BETWEEN 0 AND 100),
  cancelled_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL,
  CONSTRAINT scan_owner_uk UNIQUE (id, user_id)
);
CREATE INDEX scans_owner_idx ON scans(user_id, created_at DESC);

CREATE TABLE consents (
  id VARCHAR2(36 CHAR) PRIMARY KEY,
  user_id VARCHAR2(36 CHAR) NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  scan_id VARCHAR2(36 CHAR),
  consent_type VARCHAR2(40 CHAR) DEFAULT 'identity_scan' NOT NULL CHECK (consent_type IN ('identity_scan','document_processing','privacy_policy')),
  authority_basis VARCHAR2(60 CHAR) DEFAULT 'self_identity' NOT NULL,
  statement CLOB NOT NULL,
  granted NUMBER(1) DEFAULT 0 NOT NULL CHECK (granted IN (0,1)),
  granted_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL,
  withdrawn_at TIMESTAMP WITH TIME ZONE,
  FOREIGN KEY (scan_id, user_id) REFERENCES scans(id, user_id) ON DELETE CASCADE
);
CREATE INDEX consents_scan_idx ON consents(scan_id, user_id);
CREATE INDEX consents_user_idx ON consents(user_id, granted_at DESC);

CREATE TABLE source_evidence (
  id VARCHAR2(36 CHAR) PRIMARY KEY,
  scan_id VARCHAR2(36 CHAR) NOT NULL,
  user_id VARCHAR2(36 CHAR) NOT NULL,
  url CLOB NOT NULL,
  title VARCHAR2(300 CHAR) NOT NULL,
  excerpt CLOB,
  source_type VARCHAR2(50 CHAR) DEFAULT 'web' NOT NULL,
  query CLOB,
  relevance BINARY_DOUBLE,
  retrieved_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL,
  match_status VARCHAR2(20 CHAR) DEFAULT 'unreviewed' NOT NULL CHECK (match_status IN ('unreviewed','confirmed','possible','rejected')),
  match_quotes CLOB DEFAULT '[]' NOT NULL CHECK (match_quotes IS JSON),
  match_conflicting CLOB DEFAULT '[]' NOT NULL CHECK (match_conflicting IS JSON),
  match_notes CLOB,
  match_similarity BINARY_DOUBLE,
  match_reviewed_by VARCHAR2(10 CHAR) CHECK (match_reviewed_by IN ('agent','user')),
  match_reviewed_at TIMESTAMP WITH TIME ZONE,
  resolution_status VARCHAR2(20 CHAR) DEFAULT 'open' NOT NULL CHECK (resolution_status IN ('open','resolved','mitigated')),
  resolution_note CLOB,
  resolved_at TIMESTAMP WITH TIME ZONE,
  FOREIGN KEY (scan_id, user_id) REFERENCES scans(id, user_id) ON DELETE CASCADE,
  CONSTRAINT evidence_scope_uk UNIQUE (id, scan_id, user_id)
);
CREATE INDEX evidence_scan_idx ON source_evidence(scan_id, user_id);

CREATE TABLE agent_findings (
  id VARCHAR2(36 CHAR) PRIMARY KEY,
  scan_id VARCHAR2(36 CHAR) NOT NULL,
  user_id VARCHAR2(36 CHAR) NOT NULL,
  agent VARCHAR2(20 CHAR) NOT NULL CHECK (agent IN ('research','match','report')),
  finding_type VARCHAR2(128 CHAR) NOT NULL,
  title VARCHAR2(300 CHAR) NOT NULL,
  description CLOB,
  severity VARCHAR2(12 CHAR) DEFAULT 'low' NOT NULL CHECK (severity IN ('low','medium','high','critical')),
  confidence BINARY_DOUBLE DEFAULT 0.5 NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  needs_review NUMBER(1) DEFAULT 0 NOT NULL CHECK (needs_review IN (0,1)),
  data CLOB DEFAULT '{}' NOT NULL CHECK (data IS JSON),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL,
  FOREIGN KEY (scan_id, user_id) REFERENCES scans(id, user_id) ON DELETE CASCADE,
  CONSTRAINT finding_scope_uk UNIQUE (id, scan_id, user_id)
);
CREATE INDEX findings_scan_idx ON agent_findings(scan_id, user_id);

CREATE TABLE finding_evidence (
  finding_id VARCHAR2(36 CHAR) NOT NULL,
  evidence_id VARCHAR2(36 CHAR) NOT NULL,
  scan_id VARCHAR2(36 CHAR) NOT NULL,
  user_id VARCHAR2(36 CHAR) NOT NULL,
  PRIMARY KEY (finding_id, evidence_id),
  FOREIGN KEY (finding_id, scan_id, user_id) REFERENCES agent_findings(id, scan_id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (evidence_id, scan_id, user_id) REFERENCES source_evidence(id, scan_id, user_id) ON DELETE CASCADE
);
CREATE INDEX finding_evidence_source_idx ON finding_evidence(evidence_id, scan_id, user_id);

CREATE TABLE documents (
  id VARCHAR2(36 CHAR) PRIMARY KEY,
  user_id VARCHAR2(36 CHAR) NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  scan_id VARCHAR2(36 CHAR),
  storage_path VARCHAR2(1024 BYTE) NOT NULL,
  sha256 VARCHAR2(64 CHAR),
  original_filename VARCHAR2(200 CHAR) NOT NULL,
  mime_type VARCHAR2(100 CHAR) NOT NULL,
  file_size NUMBER(19) NOT NULL CHECK (file_size BETWEEN 0 AND 10485760),
  status VARCHAR2(16 CHAR) DEFAULT 'pending' NOT NULL CHECK (status IN ('pending','analyzed','failed')),
  analysis CLOB CHECK (analysis IS JSON),
  error CLOB,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL,
  FOREIGN KEY (scan_id, user_id) REFERENCES scans(id, user_id)
);
CREATE INDEX documents_scan_idx ON documents(scan_id, user_id);
CREATE INDEX documents_owner_idx ON documents(user_id, created_at DESC);

CREATE TABLE reports (
  id VARCHAR2(36 CHAR) PRIMARY KEY,
  scan_id VARCHAR2(36 CHAR) NOT NULL UNIQUE,
  user_id VARCHAR2(36 CHAR) NOT NULL,
  shadow_score NUMBER(3) NOT NULL CHECK (shadow_score BETWEEN 0 AND 100),
  score_breakdown CLOB DEFAULT '{}' NOT NULL CHECK (score_breakdown IS JSON),
  summary CLOB NOT NULL,
  narrative CLOB,
  narrative_error CLOB,
  recommended_actions CLOB DEFAULT '[]' NOT NULL CHECK (recommended_actions IS JSON),
  uncertainty_notes CLOB,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL,
  FOREIGN KEY (scan_id, user_id) REFERENCES scans(id, user_id) ON DELETE CASCADE
);
CREATE INDEX reports_owner_idx ON reports(user_id, created_at DESC);

CREATE TABLE search_log (
  id VARCHAR2(36 CHAR) PRIMARY KEY,
  scan_id VARCHAR2(36 CHAR) NOT NULL,
  user_id VARCHAR2(36 CHAR) NOT NULL,
  source VARCHAR2(64 CHAR) NOT NULL,
  query CLOB,
  result_count NUMBER(10) DEFAULT 0 NOT NULL CHECK (result_count >= 0),
  outcome VARCHAR2(10 CHAR) DEFAULT 'ok' NOT NULL CHECK (outcome IN ('ok','empty','failed')),
  duration_ms NUMBER(10),
  detail CLOB,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL,
  FOREIGN KEY (scan_id, user_id) REFERENCES scans(id, user_id) ON DELETE CASCADE
);
CREATE INDEX search_log_scan_idx ON search_log(scan_id, user_id);
