# ShadowID 2.0 — Live Execution Checkpoints (`TASKS.md`)

**Branch:** `modernize/oracle-cloudflare`  
**Last Updated:** 2026-12-13  

| Phase | Task | Status | Evidence / Notes | Next Action |
| :--- | :--- | :--- | :--- | :--- |
| **A** | A.1–A.6 Audit, architecture, baseline, repo inventory | DONE | Commit `5c8366e` (`AUDIT.md`, `ARCHITECTURE.md`, `MIGRATION_PLAN.md`, `PERFORMANCE_REPORT.md`). | — |
| **B** | B.1 Versioned Oracle DDL migrations, provisioning & rollback SQL | DONE | `oracle/000_provision_shadowid.sql`, `oracle/migrations/001..003`, `oracle/rollback/001..002`, `scripts/migrate-oracle.mjs --dry-run` PASS. | — |
| **B** | B.2 `node-oracledb` thin-mode pool, mTLS wallet & typed repositories | DONE | `src/lib/db/oracle.ts`, `src/lib/db/interface.ts`, `src/types/oracledb.d.ts`. | — |
| **B** | B.3 Replace Supabase data calls across UI, API, agents, worker | DONE | All `@supabase/*` code & deps removed; `npm run build` & `tsc` PASS. | — |
| **B** | B.4 Apply DDL to live `atp1` as `ADMIN` | BLOCKED | `ADMIN` credential not on VPS; OCI DB list returns `403`. | Owner runs `oracle/000_provision_shadowid.sql` as `ADMIN` then `scripts/migrate-oracle.mjs --apply`. |
| **C** | C.1 Replace Supabase Auth (`scrypt`, Oracle sessions, verify/reset, CSRF, rate limit) | DONE | `src/lib/auth/*`, `/api/auth/*`, `tests/auth-and-session.test.ts` (4/4 PASS). | — |
| **C** | C.2 Replace Supabase Storage (OCI Object Storage + encrypted fallback, magic bytes) | DONE | `src/lib/storage/*`, `/api/documents*`, `tests/security-and-uploads.test.ts` PASS. | Enable OCI bucket IAM policy if OCI Object Storage is preferred over encrypted volume. |
| **C** | C.3 User export, account deletion, consent history/withdrawal, job fencing | DONE | `/api/account*`, `tests/isolation-and-consent.test.ts` (3/3 PASS). | — |
| **C** | C.4 Resumable Supabase -> Oracle migration tool (`--dry-run` default) | DONE | `scripts/migrate-from-supabase.mjs`; validated on synthetic fixture in Vitest. | Run against live Postgres only under approved cutover window. |
| **D** | D.1 Persistent Oracle `scan_jobs` worker (lease, heartbeat, fencing, backoff, recovery) | DONE | `src/worker/index.ts`, `src/lib/agents/pipeline.ts`, `tests/worker-and-pipeline.test.ts` PASS. | — |
| **D** | D.2 Provider hardening, prompt-injection fencing, quote verification, SSE/poll UI | DONE | `src/lib/providers/*`, `src/lib/agents/*`, `src/app/scan/[id]/page.tsx`. | — |
| **E** | E.1–E.3 ShadowID 2.0 responsive UI, offline `geist` fonts, 9 privacy features | DONE | Dashboard, Scan, History, Remediation, Documents (local-first), Status, Report export/print, Settings, Demo. | — |
| **F** | F.1–F.3 Security headers, CSP, SSRF IP/DNS guard, 13 Vitest gates, `SECURITY.md`, `THREAT_MODEL.md` | DONE | All 13 tests across 4 files PASS; `SECURITY.md` & `THREAT_MODEL.md` written. | — |
| **G** | G.1 Multi-stage `Dockerfile` (`web`+`worker`), `compose.yaml`, CI workflow, `cloudflare/` configs | DONE | CI runs `49101085234` & `49101089148` PASS; `DEPLOYMENT.md` & `ROLLBACK.md` written. | — |
| **G** | G.2 Deploy isolated `shadowid-staging` on `oracle-vps` (`127.0.0.1:3100`) & verify | DONE (private staging) | `shadowid-web` and `shadowid-worker` running; `/api/health` 200, `/api/ready` 503 (Oracle credentials/migrations pending); wallet readable by UID `10001`. | Provision Oracle schema and verify readiness. |\n| **G** | G.3 Cloudflare Tunnel ingress profile + readiness-gated deployment script | CODE READY / ACCOUNT BLOCKED | `shadowid-cloudflared` optional Compose profile, `CLOUDFLARE_TUNNEL_TOKEN` secret, `/api/ready` health gate, `scripts/deploy-cloudflare.sh`, updated `DEPLOYMENT.md`; CI validates Compose. | Attach an active Cloudflare DNS zone, create remote-managed tunnel and hostname route, store token only on VPS, run deploy script and verify public HTTPS. |
| **H** | H.1 Final checks, benchmarks & documentation update | DONE | Lint, typegen, tsc, 13 Vitest tests, offline build, worker build, migration dry-run, staging HTTP benchmarks recorded. | — |
| **H** | H.2 Push final docs commit & update Draft PR #1 (keep Draft until approval gate) | DONE | Commits pushed to `modernize/oracle-cloudflare`; Draft PR #1 updated; legacy prod untouched. | Owner runs `oracle/000_provision_shadowid.sql` as `ADMIN`, applies migrations, adds an active Cloudflare zone/domain and remote-managed tunnel, stores the tunnel token on the VPS, verifies public HTTPS end-to-end, disconnects Vercel production auto-deploy, and approves PR merge/cutover. |
