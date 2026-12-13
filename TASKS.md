# ShadowID 2.0 — Live Execution Checkpoints (`TASKS.md`)

**Branch:** `modernize/oracle-cloudflare`  
**Last Updated:** 2026-12-13  

| Phase | Task | Status | Evidence / Notes | Next Action |
| :--- | :--- | :--- | :--- | :--- |
| **A** | A.1 Clone repo, verify `modernize/oracle-cloudflare`, inspect PR #1 & CI | DONE | Cloned to `D:\shadow\shadowid`; HEAD `777c98f`; PR #1 Draft open; CI `validate` green. | — |
| **A** | A.2 Inventory codebase, routes, SQL, agents, providers | DONE | Documented in `AUDIT.md`. | — |
| **A** | A.3 Verify authorized access (GitHub, Oracle VPS, Oracle DB, Cloudflare, Vercel) | DONE | `gh`, `ssh oracle-vps`, `wrangler`, `vercel` verified. Live `atp1` DDL (`ADMIN` pw) & OCI bucket IAM (`404`) & Cloudflare DNS zone (`0` zones) absent/restricted. | Continue all local/VPS tasks; mark live `atp1` DDL gated for owner. |
| **A** | A.4 Inspect `oracle-vps` specs, disk, RAM, ports, `/opt/infra` | DONE | `x86_64`, 2 vCPU, 956Mi RAM + 2Gi swap (~473MB free), 21GB disk free, `atp1` wallet at `/opt/infra/secrets/wallets/atp1`. | — |
| **A** | A.5 Baseline lint, typecheck, build, legacy public HTTP benchmark | DONE | Lint/typegen/tsc/build pass online; offline build fails on `next/font/google`; legacy TTFB p50 ~398ms recorded in `PERFORMANCE_REPORT.md`. | Fix offline font build in Phase E. |
| **A** | A.6 Produce `AUDIT.md`, `ARCHITECTURE.md`, `MIGRATION_PLAN.md`, `PERFORMANCE_REPORT.md`, `TASKS.md` | DONE | All 5 files written. | Commit Phase A and begin Phase B. |
| **B** | B.1 Versioned Oracle DDL migrations + provisioning + rollback SQL | NOT_STARTED | — | Create `oracle/000_provision_shadowid.sql`, `oracle/migrations/*.sql`, `oracle/rollback/*.sql`, `scripts/migrate-oracle.mjs`. |
| **B** | B.2 `node-oracledb` thin-mode pool, mTLS wallet config & typed repositories | NOT_STARTED | — | Implement `src/lib/db/` with `OracleDataStore`, ownership checks, transactions. |
| **B** | B.3 Replace Supabase data calls across pages, API routes, agents | NOT_STARTED | — | Wire `src/lib/db` everywhere. |
| **B** | B.4 Apply DDL to live `atp1` as `ADMIN` | BLOCKED | `ADMIN` credential not on VPS; OCI DB list returns `403`. | Run `oracle/000_provision_shadowid.sql` as `ADMIN` + `scripts/migrate-oracle.mjs` once owner provides credentials/run. |
| **C** | C.1 Replace Supabase Auth (`scrypt`, Oracle sessions, email verify/reset, CSRF, rate limit) | NOT_STARTED | — | Build `src/lib/auth/` and `/api/auth/*` routes + UI flows. |
| **C** | C.2 Replace Supabase Storage (OCI Object Storage + encrypted fallback, magic-byte validation, download auth) | NOT_STARTED | — | Build `src/lib/storage/` and update `/api/documents*`. |
| **C** | C.3 User export, account deletion, consent history/withdrawal, job fencing | NOT_STARTED | — | Build `/api/account/*` and privacy lifecycle handlers. |
| **C** | C.4 Resumable Supabase -> Oracle migration tool (`--dry-run` default, checksums, journal) | NOT_STARTED | — | Build & test `scripts/migrate-from-supabase.mjs` on synthetic fixture. |
| **D** | D.1 Persistent Oracle `scan_jobs` worker (lease, heartbeat, fencing, backoff, recovery) | NOT_STARTED | — | Build `src/worker/index.ts` and refactor `/api/scans/[id]`. |
| **D** | D.2 Provider hardening (bounded concurrency, circuit breaker, prompt injection guard, auth error fast-fail) | NOT_STARTED | — | Update `src/lib/providers/*`, `src/lib/agents/*`, `src/app/scan/[id]/page.tsx`. |
| **E** | E.1 Responsive accessible dark UI, offline-safe fonts, static `/` & `/demo` | NOT_STARTED | — | Update `layout.tsx`, `globals.css`, `page.tsx`, `demo/page.tsx`. |
| **E** | E.2 Dashboard, Scan workflow, Exposure history, Remediation center, Status | NOT_STARTED | — | Implement `/history`, `/remediation`, `/status`, upgrade `/dashboard` & `/scan/*`. |
| **E** | E.3 Document privacy checker (local-first), Report center (print/export), Settings | NOT_STARTED | — | Implement `/documents`, `/settings`, upgrade `/reports/[id]`. |
| **F** | F.1 Security headers, CSP, strict SSRF IP/DNS guard, log redaction | NOT_STARTED | — | Harden `next.config.ts`, `src/proxy.ts`, `src/lib/security/*`. |
| **F** | F.2 Comprehensive automated test suite (auth, IDOR, worker recovery, SSRF, injection, uploads) | NOT_STARTED | — | Add `vitest` + full test suite under `tests/`. |
| **F** | F.3 `SECURITY.md` and `THREAT_MODEL.md` | NOT_STARTED | — | Write security and threat model docs. |
| **G** | G.1 Multi-stage standalone Dockerfile + Compose (`web` + `worker`) + Cloudflare Tunnel/WAF config | NOT_STARTED | — | Update `Dockerfile`, `compose.yaml`, `cloudflare/`, `.github/workflows/ci.yml`. |
| **G** | G.2 Deploy isolated `shadowid-staging` on `oracle-vps` (`127.0.0.1:3100`) & verify | NOT_STARTED | — | Build & test staging containers via SSH loopback. |
| **G** | G.3 `DEPLOYMENT.md`, `ROLLBACK.md`, backup/restore runbook & cost report | NOT_STARTED | — | Write operations runbooks. |
| **H** | H.1 Full test suite, container build, security scan, performance benchmarks | NOT_STARTED | — | Run all checks and update `PERFORMANCE_REPORT.md`. |
| **H** | H.2 Update `README.md`, `CHANGELOG.md`, `.env.example`, push branch & update Draft PR #1 | NOT_STARTED | — | Commit, push, verify CI, update PR #1. |
