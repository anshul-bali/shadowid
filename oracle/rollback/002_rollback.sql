-- Rollback 002 (drops tables added in 002_auth_jobs_remediation.sql).
DROP TABLE audit_events CASCADE CONSTRAINTS;
DROP TABLE remediation_tasks CASCADE CONSTRAINTS;
DROP TABLE scan_jobs CASCADE CONSTRAINTS;
DROP TABLE user_preferences CASCADE CONSTRAINTS;
DROP TABLE auth_tokens CASCADE CONSTRAINTS;
DROP TABLE auth_sessions CASCADE CONSTRAINTS;
DELETE FROM schema_migrations WHERE version IN ('002_auth_jobs_remediation', '003_runtime_grants');
