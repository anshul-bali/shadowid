-- Provision isolated ShadowID schema & least-privilege accounts on Oracle Autonomous DB (atp1).
-- Execute ONLY as ADMIN on an isolated ATP database. Never commit real passwords.
-- Replace placeholders or run via scripts/provision-oracle-user.mjs using ORACLE_ADMIN_PASSWORD.
-- Aligned with /opt/infra/sql/01_provision_project_schema.sql.tmpl:
--   Schema owner (DDL only): RM_SHADOWID_OWNER (500M dynamic quota on DATA)
--   Runtime app (DML only):  RM_SHADOWID_APP   (0M quota, CREATE SESSION only)

CREATE ROLE RM_SHADOWID_MIGRATOR_ROLE;
GRANT CREATE SESSION, CREATE TABLE, CREATE VIEW, CREATE SEQUENCE, CREATE PROCEDURE, CREATE TRIGGER TO RM_SHADOWID_MIGRATOR_ROLE;

CREATE ROLE RM_SHADOWID_RUNTIME_ROLE;
GRANT CREATE SESSION TO RM_SHADOWID_RUNTIME_ROLE;

CREATE USER RM_SHADOWID_OWNER IDENTIFIED BY "{{MIGRATOR_PASSWORD}}"
  DEFAULT TABLESPACE DATA
  TEMPORARY TABLESPACE TEMP
  QUOTA 500M ON DATA;
GRANT RM_SHADOWID_MIGRATOR_ROLE TO RM_SHADOWID_OWNER;

CREATE USER RM_SHADOWID_APP IDENTIFIED BY "{{RUNTIME_PASSWORD}}"
  DEFAULT TABLESPACE DATA
  TEMPORARY TABLESPACE TEMP
  QUOTA 0M ON DATA;
GRANT RM_SHADOWID_RUNTIME_ROLE TO RM_SHADOWID_APP;

-- Note: After RM_SHADOWID_OWNER applies oracle/migrations/*.sql, run the DML grants
-- at the bottom of each migration (or scripts/migrate-oracle.mjs --grant-runtime).
