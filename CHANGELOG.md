# Changelog

## [2.0.0-rc.1] — Unreleased (`modernize/oracle-cloudflare`)

### Added
- **Oracle Database Layer (`src/lib/db/`, `oracle/`):**
  - Versioned Oracle migrations (`001_initial_schema.sql`, `002_auth_jobs_remediation.sql`, `003_runtime_grants.sql`) and rollback scripts (`oracle/rollback/`).
  - Least-privilege provisioning script (`oracle/000_provision_shadowid.sql`) separating `RM_SHADOWID_OWNER` (DDL) from `RM_SHADOWID_APP` (DML-only, `0M` quota).
  - Resumable `scripts/migrate-oracle.mjs` runner (`--dry-run`, `--apply`, `--status`, `--rollback`) and `scripts/migrate-from-supabase.mjs` (`--dry-run` default, checksum/ownership validation, encrypted backup).
  - Pure-JS `node-oracledb` thin-mode mTLS repository (`OracleDataStore`) with explicit `user_id` ownership scoping and transactions.
- **Standalone Authentication (`src/lib/auth/`):**
  - `scrypt` password hashing, SHA-256 hashed revocable sessions (`auth_sessions`), `HttpOnly; SameSite=Lax` cookies, email verification tokens (`auth_tokens`), password recovery, CSRF `Origin`/`Referer` checks, and sliding-window rate limits. Removed public registration auto-confirm.
- **Private Encrypted Storage (`src/lib/storage/`):**
  - OCI Object Storage REST signer + AES-256-GCM encrypted local volume fallback, magic-byte file signature checks, separate `document_processing` consent, per-user 50 MB quota, and authorized `Content-Disposition: attachment` downloads.
- **Persistent Fenced Background Worker (`src/worker/index.ts`, `src/lib/agents/pipeline.ts`):**
  - Atomic `FOR UPDATE SKIP LOCKED` job claiming, 120s leases, 25s heartbeats, fencing tokens, exponential backoff + jitter, cancellation, retry from checkpoint, and SSE/polling UI (`/scan/[id]`).
- **ShadowID 2.0 Privacy Features:**
  - Upgraded Privacy Dashboard (`/dashboard`), Authority + Consent Scan Workflow (`/scan/new`), Exposure History diffing (`/history`), Remediation Center with manual copyable templates & persistent tasks (`/remediation`), Local-First Document Privacy Checker (`/documents`), Provider & Pipeline Status (`/status`), Printable/Minimized Report Export (`/reports/[id]`), and Settings with session/consent/export/deletion controls (`/settings`).
- **Security & Testing (`tests/`):**
  - Automated Vitest suite covering auth/session security, two-account IDOR/BOLA isolation, consent withdrawal fencing, worker lease recovery, anti-hallucination quote verification, SSRF IP/DNS blocking, magic-byte upload checks, and migration dry-run validation.
  - Added `SECURITY.md`, `THREAT_MODEL.md`, `AUDIT.md`, `ARCHITECTURE.md`, `DEPLOYMENT.md`, `ROLLBACK.md`, `PERFORMANCE_REPORT.md`, and `TASKS.md`.
- **Operations (`Dockerfile`, `compose.yaml`, `cloudflare/`):**
  - Multi-stage Next.js standalone (`shadowid-web`) + worker (`shadowid-worker`) containers running non-root (`10001:10001`), `read_only: true`, memory-capped (`192M` + `128M`), bound strictly to `127.0.0.1:3100`.
  - Cloudflare Tunnel ingress template and Cache Bypass / WAF rules.\n  - Optional remotely-managed `cloudflared` Compose profile, secret-only tunnel token, readiness-gated connector startup, and `scripts/deploy-cloudflare.sh` staging deployment helper.
