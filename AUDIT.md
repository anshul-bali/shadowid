# ShadowID 2.0 — Phase A Audit Report

## Current rollout status (2026-12-13)

This section supersedes any earlier deployment-status assumptions below; the remaining sections preserve the original Phase A baseline for comparison.

- **Modernized code:** Branch `modernize/oracle-cloudflare`; current work is in Draft PR #1. The PR now contains the Oracle repository/auth/storage migration, persistent worker, privacy features, security tests, Docker staging setup, and Cloudflare Tunnel deployment profile.
- **Latest CI:** GitHub Actions run `49106297784` passed on the latest modernization head. It completed secret scanning, lint, Next type generation, TypeScript, Vitest, Oracle migration dry-run, Next build, worker build, production dependency audit, both Docker builds, and Docker Compose validation including the optional Cloudflare ingress profile.
- **Oracle staging:** The Oracle wallet is mounted on `oracle-vps`, but the `ADMIN` credential is unavailable to the VPS automation and provisioning remains blocked. `GET /api/ready` returned `503`; do not expose the staging service publicly until provisioning/migrations and storage health make it return `200`.
- **Cloudflare:** The account audit showed Workers subdomain `anshul820319.workers.dev`, but `ZONES: []` and `TUNNELS: []`. The repository now includes an optional remotely-managed `cloudflared` Compose profile and a readiness-gated deployment script. A stable custom hostname cannot be published until a domain is added to Cloudflare and its zone is Active, then a tunnel and published hostname route are created.
- **Vercel:** The existing Vercel production URL remains the fallback and has not been cut over. Before merging a production change to `main`, disable/disconnect Vercel's automatic production deployment so it does not redeploy the Oracle-dependent app on Vercel.
- **Cutover gate:** Do not merge PR #1 or remove the legacy Vercel deployment until Oracle readiness, Cloudflare HTTPS routing, public end-to-end tests, backup/restore, and rollback have been verified and the owner approves.


**Audit Date:** 2026-12-13  
**Repository:** `anshul-bali/shadowid`  
**Branch:** `modernize/oracle-cloudflare` (HEAD `777c98f`, 14 commits ahead of `main`, Draft PR #1)  
**Legacy Production URL:** `https://shadowid-xi.vercel.app`

---

## 1. Authorized Access & Infrastructure Inventory

| System | Access Status | Verified Details |
| :--- | :--- | :--- |
| Git / GitHub (`gh`) | **Authorized** | Logged in as `anshul-bali` (`repo`, `workflow`, `gist`, `read:org`). PR #1 is Draft; CI `validate` workflow passing. |
| Local Node / npm | **Authorized** | Node `v24.19.0`, npm `12.2.0`. `npm ci` installed 387 packages cleanly. |
| Local Docker | **Unavailable (daemon stopped)** | Docker CLI `29.9.3` installed, daemon pipe not running locally. |
| Oracle VPS (`oracle-vps`) | **Authorized via SSH** | `129.225.103.133`, Ubuntu 22.04 `x86_64` (`VM.Standard.E2.1.Micro`), 2 vCPU, **956 MiB RAM + 2.0 GiB Swap** (~473 MB free RAM), **21.0 GB free disk**. Docker `29.10.1` running. Existing unrelated `rm-preview-api` container on `127.0.0.1:18080`. Port `3100` free. No passwordless `sudo`. |
| Oracle Autonomous DB (`atp1`) | **Partial / Blocked for DDL** | Wallet present on VPS at `/opt/infra/secrets/wallets/atp1` (`/opt/oracle/wallet` symlink, `tnsnames.ora` -> `db1_tp`, `adb.ap-hyderabad-1.oraclecloud.com`). `rm-infra` shows 1 existing project (`500/20480 MB` quota, `4/30` pool slots). `ADMIN` password is not stored on VPS and OCI Instance Principal returns `403 Forbidden` on `list_autonomous_databases`. |
| OCI Object Storage | **Blocked (IAM)** | `oci os ns get --auth instance_principal` succeeds (`axn2fkts6lsz`), but `oci os bucket list` returns `404 NamespaceNotFound / not authorized`. |
| Cloudflare (`wrangler`) | **Authorized (Account)** | Account `18e4ff0baa2e282a46765a2e478e9d8d`, Workers subdomain `anshul820319.workers.dev`. **0 DNS zones** (`ZONES: []`) and **0 Tunnels** configured. |
| Legacy Vercel / Supabase | **Read-only verified** | Vercel project `shadowid` exists with env vars (names inspected only: Supabase, Google AI, DeepSeek, OpenAI/Groq, Tavily). Production remains untouched. |

---

## 2. Current Codebase Inventory

### 2.1 Routes (`src/app/`)
- **Pages:** `/` (landing + judge guide), `/demo` (synthetic static fixture), `/sign-in`, `/sign-up`, `/dashboard`, `/scan/new`, `/scan/[id]`, `/reports`, `/reports/[id]`.
- **API Routes:**
  - `GET /api/health` — process liveness only (`{ status: "ok" }`, `Cache-Control: no-store`).
  - `POST /api/auth/sign-up` — uses `supabase.auth.admin.createUser` with `email_confirm: true` (auto-confirm).
  - `GET/POST /api/scans`, `GET/DELETE/POST /api/scans/[id]` — `POST /api/scans/[id]` synchronously runs one scan stage per HTTP request from the browser!
  - `PATCH /api/evidence/[id]` — updates `match_status` (`user`) and recomputes `computeShadowScore`.
  - `GET/POST /api/documents`, `DELETE /api/documents/[id]`, `POST /api/documents/[id]/analyze` — uploads to Supabase `documents` bucket and invokes Google AI vision.
  - `GET /api/reports`, `GET /api/reports/[id]`, `POST /api/reports/[id]/regenerate`.

### 2.2 Pipeline, Agents & Providers (`src/lib/`)
- `src/lib/agents/pipeline.ts`: 4-stage pipeline (`collecting` -> `researching` -> `matching` -> `reporting`). Driven by a client `for (let i = 0; i < 6; i++)` `POST /api/scans/[id]` loop in `src/app/scan/[id]/page.tsx`.
- `src/lib/agents/research.ts`: Google AI structured JSON extraction (`max 10` findings citing `evidence_ids`).
- `src/lib/agents/match.ts`: Google AI classification (`confirmed` / `possible` / `rejected` with verbatim quote checks) + `explainJson` for `cross_source_link` + `impersonation_candidate` (`needs_review: true`) + `conflict`.
- `src/lib/agents/report.ts`: `explainJson` (OpenAI-compatible/Groq -> Gemini fallback) generates narrative and recommended actions; score is strictly deterministic (`src/lib/score.ts`).
- `src/lib/providers/osint.ts`: SSRF-guarded (`ALLOWED_SOURCE_HOSTS` exact HTTPS allowlist, `redirect: "manual"`, 300 KB HTML read cap) collectors for profile links, GitHub, HN Algolia, Wikipedia, OpenAlex.
- `src/lib/providers/tavily.ts`: Tavily search (4 sequential queries in `pipeline.ts`, 30s timeout, 3 retries on 429/503).
- `src/lib/providers/google-ai.ts`, `deepseek.ts`, `openai.ts`: fallback chain Gemini -> DeepSeek -> Groq/OpenAI.

### 2.3 Baseline Build & Quality Checks
- `npm run lint`: **PASS** (exit 0)
- `npx next typegen`: **PASS** (exit 0)
- `npx tsc --noEmit`: **PASS** (exit 0)
- `npm run build` (with network): **PASS** (exit 0, Next.js 16.3.6 Turbopack, 14 static/dynamic routes).
- `npm run build` (offline/sandbox): **FAIL** due to `next/font/google` fetching `Geist` & `Geist Mono` from `fonts.googleapis.com` at build time.
- **Automated Tests:** **None** exist in the repository (`0` test files, no test runner configured).

---

## 3. Identified Security, Reliability & Architecture Gaps

### Critical / High Findings
1. **Browser-Driven Scan Execution (`src/app/scan/[id]/page.tsx` + `POST /api/scans/[id]`):** Closing the browser tab aborts the scan loop mid-pipeline. No atomic job claiming, lease/heartbeat, fencing token, cancellation, or crash recovery exists.
2. **Auto-Confirmed Public Registration (`src/app/api/auth/sign-up/route.ts`):** `email_confirm: true` allows unverified account creation without mailbox verification, rate limiting, or CSRF origin checks.
3. **Database & Auth Coupled to Supabase (`src/lib/supabase/*`, `src/proxy.ts`):** Every server component and API route calls Supabase directly and relies on Supabase RLS. Oracle migration requires explicit repository interfaces, `user_id` ownership scoping on every query, transactions, and a standalone auth/session layer.
4. **Sequential Tavily & Unbounded Provider Calls (`src/lib/agents/pipeline.ts`):** Queries run sequentially; no circuit breaker, no permanent-auth-error short-circuit in OpenAI/Groq/Google AI loops (retries/falls back needlessly or burns quota), and retrieved untrusted page text is embedded directly in JSON prompts without prompt-injection fencing.
5. **Upload Validation Gaps (`src/app/api/documents/route.ts`):** Validates only `file.type` (client-supplied MIME header) and `file.size`, without checking magic-byte file signatures, per-user storage quotas, separate document-processing consent, or authorized download route (`Content-Disposition: attachment`).
6. **Public Pages Forced Dynamic (`src/app/layout.tsx`):** `RootLayout` awaits `getSession()` (reading cookies on every request), forcing `/`, `/demo`, `/sign-in`, and `/sign-up` to `Cache-Control: private, no-cache, no-store` and preventing Cloudflare edge caching (`x-vercel-cache: MISS`, ~400ms p50 TTFB).
7. **Missing Privacy Controls:** No user data export, no account deletion / storage reconciliation, no consent history/withdrawal, no exposure history comparison, no remediation tracker, no local-first document PII/metadata pre-check, no printable/minimized report export, and no CSP/security headers in `next.config.ts`.
8. **Draft Oracle Schema Gaps (`oracle/001_schema_draft.sql`):** Missing auth/session/token tables, user preferences, remediation tasks, audit logs, job heartbeat/fencing columns, migration tracking table, and runtime `GRANT` statements for `RM_SHADOWID_APP`.
9. **VPS Memory Budget Risk:** Existing `Dockerfile` runs full `node_modules` without Next.js `output: "standalone"` and without Node `--max-old-space-size`, risking OOM on the 956 MiB RAM OCI Micro VPS.
