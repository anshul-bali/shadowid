-- ShadowID 2.0 Migration 002: Auth sessions, verification/reset tokens, preferences, persistent job queue, remediation, audit logs
-- Execute as RM_SHADOWID_OWNER.

CREATE TABLE auth_sessions (
  id VARCHAR2(36 CHAR) PRIMARY KEY,
  user_id VARCHAR2(36 CHAR) NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  token_hash VARCHAR2(64 CHAR) NOT NULL UNIQUE,
  user_agent_label VARCHAR2(200 CHAR),
  ip_prefix VARCHAR2(64 CHAR),
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
  revoked_at TIMESTAMP WITH TIME ZONE,
  last_seen_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL
);
CREATE INDEX auth_sessions_user_idx ON auth_sessions(user_id, created_at DESC);

CREATE TABLE auth_tokens (
  id VARCHAR2(36 CHAR) PRIMARY KEY,
  user_id VARCHAR2(36 CHAR) NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  purpose VARCHAR2(32 CHAR) NOT NULL CHECK (purpose IN ('verify_email','password_reset')),
  token_hash VARCHAR2(64 CHAR) NOT NULL UNIQUE,
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
  used_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL
);
CREATE INDEX auth_tokens_user_idx ON auth_tokens(user_id, purpose, created_at DESC);

CREATE TABLE user_preferences (
  user_id VARCHAR2(36 CHAR) PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  retention_days NUMBER(5) DEFAULT 90 NOT NULL CHECK (retention_days BETWEEN 7 AND 365),
  minimize_exports NUMBER(1) DEFAULT 1 NOT NULL CHECK (minimize_exports IN (0,1)),
  allow_document_ai NUMBER(1) DEFAULT 0 NOT NULL CHECK (allow_document_ai IN (0,1)),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL
);

CREATE TABLE scan_jobs (
  id VARCHAR2(36 CHAR) PRIMARY KEY,
  scan_id VARCHAR2(36 CHAR) NOT NULL UNIQUE,
  user_id VARCHAR2(36 CHAR) NOT NULL,
  status VARCHAR2(16 CHAR) DEFAULT 'queued' NOT NULL CHECK (status IN ('queued','running','completed','failed','cancelled')),
  attempt_count NUMBER(10) DEFAULT 0 NOT NULL CHECK (attempt_count >= 0),
  max_attempts NUMBER(10) DEFAULT 3 NOT NULL CHECK (max_attempts BETWEEN 1 AND 10),
  available_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL,
  lease_expires_at TIMESTAMP WITH TIME ZONE,
  lease_token VARCHAR2(36 CHAR),
  heartbeat_at TIMESTAMP WITH TIME ZONE,
  worker_id VARCHAR2(120 CHAR),
  last_error CLOB,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL,
  FOREIGN KEY (scan_id, user_id) REFERENCES scans(id, user_id) ON DELETE CASCADE
);
CREATE INDEX scan_jobs_claim_idx ON scan_jobs(status, available_at);
CREATE INDEX scan_jobs_owner_idx ON scan_jobs(user_id, created_at DESC);

CREATE TABLE remediation_tasks (
  id VARCHAR2(36 CHAR) PRIMARY KEY,
  user_id VARCHAR2(36 CHAR) NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  scan_id VARCHAR2(36 CHAR),
  evidence_id VARCHAR2(36 CHAR),
  title VARCHAR2(200 CHAR) NOT NULL,
  category VARCHAR2(40 CHAR) DEFAULT 'privacy_hardening' NOT NULL,
  priority VARCHAR2(12 CHAR) DEFAULT 'medium' NOT NULL CHECK (priority IN ('low','medium','high','critical')),
  status VARCHAR2(20 CHAR) DEFAULT 'todo' NOT NULL CHECK (status IN ('todo','in_progress','done','dismissed')),
  template_key VARCHAR2(64 CHAR),
  notes CLOB,
  completed_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL,
  FOREIGN KEY (scan_id, user_id) REFERENCES scans(id, user_id) ON DELETE CASCADE
);
CREATE INDEX remediation_user_idx ON remediation_tasks(user_id, status, created_at DESC);

CREATE TABLE audit_events (
  id VARCHAR2(36 CHAR) PRIMARY KEY,
  user_id VARCHAR2(36 CHAR) REFERENCES app_users(id) ON DELETE SET NULL,
  event_type VARCHAR2(64 CHAR) NOT NULL,
  resource_type VARCHAR2(64 CHAR),
  resource_id VARCHAR2(64 CHAR),
  outcome VARCHAR2(16 CHAR) DEFAULT 'ok' NOT NULL CHECK (outcome IN ('ok','denied','failed')),
  detail CLOB,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL
);
CREATE INDEX audit_events_user_idx ON audit_events(user_id, created_at DESC);
