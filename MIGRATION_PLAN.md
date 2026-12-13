# ShadowID 2.0 — Modernization & Migration Plan

## Current Verified State (2026-12-13)
- **Legacy Production (Intact):** Vercel (`https://shadowid-xi.vercel.app`) + Supabase Auth/PostgreSQL/Storage. Untouched until owner approves cutover.
- **Target Infrastructure (`oracle-vps` + `atp1` + Cloudflare):**
  - `oracle-vps` (`129.225.103.133`, Ubuntu 22.04 `x86_64`): Docker `29.10.1`, `/opt/infra/bin/rm-infra`, mTLS wallet at `/opt/infra/secrets/wallets/atp1` (`db1_tp`).
  - `atp1` capacity: `14,860 MB` usable remaining, `20` pool slots free (`4/30` allocated).
  - **Active Blocker for Live `atp1` Provisioning:** `ADMIN` password is not stored on VPS and OCI Instance Principal returns `403` for DB listing / `404` for Object Storage buckets. Provisioning SQL (`oracle/000_provision_shadowid.sql`) must be applied by the owner as `ADMIN` (or with `ORACLE_ADMIN_PASSWORD`), and a Cloudflare DNS zone/hostname is needed to attach the public Tunnel.

---

## Phased Execution Plan

### Phase A — Access, Audit & Baseline (DONE)
- Cloned `anshul-bali/shadowid` (`modernize/oracle-cloudflare`), verified PR #1 and CI.
- Audited all routes, agents, providers, schema, Dockerfile, Compose, and legacy Vercel performance.
- Recorded baselines in `AUDIT.md`, `ARCHITECTURE.md`, `PERFORMANCE_REPORT.md`.

### Phase B — Target Architecture & Oracle Database
1. Refine `oracle/001_schema_draft.sql` into versioned, repeatable migrations (`oracle/migrations/001_initial_schema.sql` .. `003_privacy_features.sql`) plus `oracle/000_provision_shadowid.sql` (least-privilege `RM_SHADOWID_OWNER` + `RM_SHADOWID_APP`) and rollback scripts (`oracle/rollback/`).
2. Add `schema_migrations` tracking table and CLI runner (`scripts/migrate-oracle.mjs`) supporting `--dry-run`, forward apply, status, and checksum validation.
3. Implement `node-oracledb` thin-mode connection pool (`ORACLE_POOL_MAX=2` web, `2` worker, mTLS wallet, CLOB/JSON helpers, timeouts, graceful shutdown) and typed repositories (`src/lib/db/`) enforcing `user_id` ownership and transactions.
4. Replace all Supabase data calls across pages, API routes, agents, and worker.

### Phase C — Authentication, Private Storage & Migration Tooling
1. Implement Oracle-backed Auth (`src/lib/auth/`): `scrypt` password hashing, revocable SHA-256 hashed sessions in `auth_sessions`, `HttpOnly; SameSite=Lax` cookies, email verification tokens (`auth_tokens`), password reset, CSRF protection, and rate limiting. Remove public auto-confirm.
2. Implement `StorageAdapter` (`src/lib/storage/`): OCI Object Storage (Instance Principal / API key) + AES-256-GCM encrypted private volume fallback, magic-byte file signature checks, separate `document_processing` consent, authorized download endpoint, and user-controlled data export + full account deletion.
3. Build resumable Supabase -> Oracle migration tool (`scripts/migrate-from-supabase.mjs`) with `--dry-run` default, environment validation, encrypted export option, row-count & ownership verification, object SHA-256 checksum checks, migration journal, and rollback instructions.

### Phase D — Persistent Background Jobs & Provider Hardening
1. Implement `src/worker/index.ts` with atomic Oracle `FOR UPDATE SKIP LOCKED` job claim, 120s leases, 30s heartbeats, fencing tokens, exponential backoff + jitter, cancellation, and crash recovery.
2. Refactor `src/lib/agents/pipeline.ts` with bounded concurrency (`2`) for OSINT/Tavily, prompt-injection fencing (`<untrusted_evidence>`), strict citation validation, configurable provider fallback (`GOOGLE_AI` -> `DEEPSEEK` -> `OPENAI/GROQ`), no retry on permanent `401/403`, and bounded timeouts.
3. Update `/scan/[id]` UI to enqueue once, poll bounded persisted state (with SSE/polling), support Cancel and Retry, and preserve user evidence corrections.

### Phase E — ShadowID 2.0 Frontend & Privacy Features
1. Responsive dark cybersecurity shell (`Header` mobile drawer, keyboard focus, reduced motion, offline-safe font stack, static-cacheable `/` and `/demo`).
2. Implement `/dashboard`, `/scan/new`, `/scan/[id]`, `/history` (cross-scan exposure diff), `/remediation` (checklist + editable removal templates + task tracker), `/status` (recorded source outcomes & redacted metrics), `/documents` (local-first client PII/EXIF pre-scan + private upload), `/reports/[id]` (printable/PDF + minimized JSON/MD export), `/settings` (sessions, preferences, consent withdrawal, export, delete), and isolated `/demo`.

### Phase F — Security & Privacy Acceptance Gates
1. Harden CSP, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Cache-Control: private, no-store`, SSRF DNS/IP private-range checks + host allowlist, log redaction, and input validation.
2. Write automated security & isolation tests (`tests/`): two-account IDOR/BOLA tests across every resource, consent bypass/withdrawal, duplicate/concurrent job claims, worker lease recovery, SSRF private IP/redirect blocking, prompt injection, MIME/magic-byte mismatch, session revocation, and account deletion.
3. Document `SECURITY.md` and `THREAT_MODEL.md`.

### Phase G — Deployment, CI/CD & Staging Operations
1. Update `Dockerfile` (multi-stage Next.js standalone + worker target, non-root `10001:10001`, `x86_64`/`arm64`), `compose.yaml` (`shadowid-web` + `shadowid-worker`, loopback `127.0.0.1:3100`, `read_only: true`, `/tmp` tmpfs, memory limits `192M`/`128M`, `/opt/oracle/wallet:ro`), and `cloudflare/` Tunnel + WAF/cache config.
2. Update `.github/workflows/ci.yml` (lint, typegen, tsc, unit/integration/security tests, migration SQL check, container build, secret/audit scan — zero prod secrets on PRs).
3. Deploy `shadowid-staging` on `oracle-vps` (`127.0.0.1:3100`), run smoke/isolation/worker-recovery tests, create `DEPLOYMENT.md`, `ROLLBACK.md`, and backup/restore runbook.

### Phase H — Final Verification, Benchmarks & PR Update
1. Run full verification suite and benchmark TTFB, p50/p95 API latency, bundle size, worker scan throughput, and VPS RAM/CPU against Phase A baseline.
2. Update all documentation (`README.md`, `CHANGELOG.md`, `.env.example`, `PERFORMANCE_REPORT.md`, `TASKS.md`), push coherent commits to `modernize/oracle-cloudflare`, and update Draft PR #1 with evidence and remaining owner approval gates.
