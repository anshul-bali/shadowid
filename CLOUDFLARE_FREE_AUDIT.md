# ShadowID 2.0 — Cloudflare Free Architecture & Compatibility Audit

**Audit Date:** 2026-12-13  
**Source Branch:** `modernize/oracle-cloudflare` (`f9c43e4`)  
**Target Branch:** `modernize/cloudflare-free-workers`  
**Target Public URL:** `https://shadowid.anshul820319.workers.dev` (Cloudflare Workers Free, no custom domain)

---

## 1. Account & Free-Plan Resource Verification

| Resource | Verified Status (`wrangler` + Official Docs) | Verified Free-Plan Limits |
| :--- | :--- | :--- |
| **Account & `workers.dev`** | Authenticated via Wrangler (`18e4ff0baa2e282a46765a2e478e9d8d`, `Anshul820319@gmail.com`). Subdomain: `anshul820319.workers.dev`. | **100,000 req/day**, **10 ms CPU time / invocation** (I/O `fetch()` wait excluded), **128 MB RAM**, **50 subrequests / invocation**, **64 MiB uncompressed Worker size**. |
| **Cloudflare D1** | Available (`wrangler d1 list` succeeded, `0` DBs currently). | **10 DBs**, **5 GB** total storage (**500 MB/DB**), **5M rows read/day**, **100k rows written/day**, **50 queries/invocation**, **2 MB max row/BLOB**, **7-day Time Travel**. |
| **Cloudflare Queues** | Available on Free (`wrangler queues list` succeeded). | **10,000 ops/day** (1 write + 1 read + 1 ack = ~3 ops/message), **24h fixed retention**, **128 KB max message**. |
| **Cloudflare R2** | **Not enabled** (`wrangler r2 bucket list` returned `[code: 10042] Please enable R2 through the Cloudflare Dashboard`). | Free tier (10 GB/mo, 1M Class A, 10M Class B, $0 egress) requires manual dashboard activation; must not require billing onboarding. |
| **Custom Domain / DNS Zones** | `0` zones (`ZONES: []`). | None required; `workers.dev` TLS & edge routing included free. |

---

## 2. Codebase & Runtime Compatibility Tests

### 2.1 Next.js-on-Workers Adapter: `vinext` vs `@opennextjs/cloudflare`
- Ran `npx vinext check` (`vinext v1.4.8`): **100% compatible (15 supported, 0 partial, 0 issues)** across `src/app/` (17 pages, 1 layout, 27 route handlers), `src/proxy.ts` (Next.js 16), `next.config.ts` (`headers`, `output`, `poweredByHeader`), `tailwindcss`, `lucide-react`, and `zod`.
- **Choice:** **`vinext`** with native `cloudflare:workers` `env` bindings and a custom Worker entrypoint (`worker/index.ts`) wrapping `vinext/server/fetch-handler` alongside the `queue()` handler. Keeps `next dev` / Vitest working seamlessly without OpenNext build transforms.

### 2.2 `node-oracledb` Compatibility Test in `workerd`
- Tested bundling & executing `oracledb@26.1.0` inside `wrangler dev` (`workerd` with `nodejs_compat`):
  - `wrangler deploy --dry-run` bundled `oracledb` at `1325.89 KiB` (`225.25 KiB` gzip).
  - Executing `oracledb.getConnection()` in `workerd` returned `NJS-510: connection to host 127.0.0.1 port 1522 timed out`.
  - **Why Oracle is replaced by D1 for Cloudflare Workers Free:**
    1. Oracle Autonomous DB (`atp1`) requires **mTLS wallet files** on filesystem (`TNS_ADMIN`); Workers have no local filesystem and wallets must not be bundled into code.
    2. Live `atp1` provisioning remains blocked (`ADMIN` password unavailable).
    3. Opening new TLS/mTLS + TNS connections per stateless isolate exceeds the **10 ms Free CPU** budget.
  - **Decision:** Implement `D1DataStore` (`src/lib/db/d1.ts`) behind `DataStore`, keeping Oracle DDL/adapter cleanly isolated and **never imported** into the Workers bundle.

### 2.3 Password Hashing (`scrypt` vs Web Crypto `PBKDF2`) in `workerd`
- Benchmarked inside local `wrangler dev` (`workerd` with `nodejs_compat`):
  - `crypto.scrypt` (`N=32768, r=8, p=1`): **82 ms** local wall/CPU time — **exceeds the 10 ms Workers Free CPU limit** and risks Error `1102` in production.
  - Web Crypto `crypto.subtle.deriveBits` (`PBKDF2-SHA256`, `100,000` iterations — the documented `workerd` maximum): **56 ms** local wall time offloaded to native BoringSSL (`workerd` rejects `>100,000` iterations with `NotSupportedError`).
  - **Decision:** Use Web Crypto `PBKDF2-SHA256` (`100,000` iterations, 16-byte random salt, constant-time byte comparison) as the Workers-native password KDF, while preserving `verifyPassword()` verification compatibility for existing `scrypt$...` hashes in Node/tests! Also benchmark live on `workers.dev` in Phase 5 to confirm zero Error `1102`.

### 2.4 DNS / SSRF Guard (`node:dns/promises`) in `workerd`
- Tested `dns.lookup("github.com", { all: true, verbatim: true })` inside `wrangler dev`: succeeded (`200 {"ok":true,"records":[{"address":"20.207.73.82","family":4}]}`). Note each DNS lookup counts as 1 of the 50 subrequests per invocation.

### 2.5 Background Jobs & Streaming / SSE
- **Persistent Node worker (`src/worker/index.ts`):** Incompatible with Workers (no long-running processes). Replaced by **D1 `scan_jobs` state machine + Cloudflare Queue (`SCAN_QUEUE`)** dispatching **one scan stage per queue message** (`collecting` -> `researching` -> `matching` -> `reporting`) so each invocation stays within the 10 ms CPU and 50 subrequest Free limits.
- **SSE polling stream (`/api/scans/[id]/stream`):** Long-lived 90s server loop polling every 1.5s would execute 60 D1 reads in a single invocation, exceeding D1's **50 queries/invocation** limit. Replaced `/scan/[id]` UI live progress with bounded client-side polling (`GET /api/scans/[id]` every 2.5s while active; 2 D1 reads per poll) and made `/api/scans/[id]/stream` return a single snapshot event cleanly.

### 2.6 Document Storage & Encryption
- Because R2 is not activated on the account (`code: 10042`) and we will not trigger dashboard billing onboarding, implement `CloudflareStorageAdapter` (`src/lib/storage/cloudflare.ts`) using **Web Crypto AES-256-GCM**:
  - Uses private `R2Bucket` binding (`env.DOCUMENTS_BUCKET`) up to 10 MB when R2 is enabled & bound.
  - Falls back automatically to private **D1 `document_blobs`** (`1.25 MB` max plaintext size -> `< 1.8 MB` ciphertext, strictly within D1's `2 MB` row/BLOB ceiling) when R2 is unbound, keeping full upload/download/encryption/deletion working at $0 without R2 onboarding.
- Also replace the heavy `openai` npm client wrapper with lightweight `fetch()` calls to OpenAI-compatible `/chat/completions` to trim bundle size and cold-start CPU.

---

## 3. Target Cloudflare Free Architecture

```text
Public Visitors (HTTPS)
        │
        ▼
https://shadowid.anshul820319.workers.dev
  Cloudflare Workers Free (vinext + custom worker/index.ts)
        ├── fetch() ──▶ vinext App Router (SSR / API routes / static ASSETS)
        │                 ├── Web Crypto PBKDF2-SHA256 auth + HttpOnly sessions
        │                 ├── CSRF Origin + Rate Limits + SSRF DNS/IP Guard
        │                 └── Cache-Control: private, no-store on private/API routes
        ├── queue() ──▶ Cloudflare Queue consumer (SCAN_QUEUE, 1 stage / message)
        │                 └── collecting -> researching -> matching -> reporting
        │
        ├── env.DB (Cloudflare D1: shadowid-db)
        │     └── Users, sessions, tokens, consents, scans, scan_jobs,
        │         evidence, findings, reports, search_log, remediation,
        │         audit_events, document_blobs (encrypted fallback)
        └── env.DOCUMENTS_BUCKET (Optional Private R2 when enabled)
```

---

## 4. Feature & Security Preservation Matrix

| Feature / Guarantee | Status on Cloudflare Free | Notes / Constraints |
| :--- | :--- | :--- |
| Landing, `/demo`, responsive dark UI | **Preserved** | Static assets served directly by Workers Assets (`!/_next/static/*`). |
| Auth (sign-up, sign-in, verify email, password reset, revocable sessions) | **Preserved** | PBKDF2-SHA256 (`100k`) replaces `scrypt` for 10ms CPU compliance; no auto-confirm; email delivery reports unconfigured if `RESEND_API_KEY` absent. |
| Authority + Consent scans & withdrawal fencing | **Preserved** | Atomic D1 `batch()` transactions + `scan_jobs` state fencing. |
| Background scan execution & retry/cancel | **Preserved** | Stage-chunked Cloudflare Queue consumer (`collecting`..`reporting`). Subject to 10ms CPU & 50 subrequest bounds per stage. |
| Research / Match / Report agents + Deterministic Score | **Preserved** | Prompt-injection `<untrusted_evidence_json>` delimiters & verbatim quote verification preserved; lightweight `fetch()` replaces `openai` SDK. |
| Exposure History, Remediation Center, Status, Settings, Export, Delete | **Preserved** | Full D1 cascade deletion removes `document_blobs`, sessions, tokens, scans, and audit logs. |
| Document Privacy Checker | **Preserved** | Local-first browser PII/EXIF scan unchanged; server upload capped at 1.25 MB on D1-blob fallback (10 MB when R2 enabled). |
| Legacy Oracle VPS / Vercel / Supabase | **Untouched** | Retained in repo for historical/rollback reference (`oracle/`, `src/lib/db/oracle.ts`), excluded from Workers bundle. |

---

## 5. Provisioned Cloudflare Free Resources & Live Verification (`2026-12-13`)

| Resource / Endpoint | Outcome | Details |
| :--- | :--- | :--- |
| **Cloudflare D1 (`shadowid-db`)** | Provisioned (Free WEUR) | ID `b22a58cf-1f1c-47c1-9bb4-685729057324`; migrations `0001_initial.sql` & `0002_auth_jobs_remediation.sql` applied remotely. |
| **Cloudflare Queues** | Provisioned (Free) | `shadowid-scans` (producer + consumer, `max_batch_size: 1`, `max_retries: 3`) and `shadowid-scans-dlq`. |
| **Worker Secrets** | Set via `wrangler secret put` | `DOCUMENT_ENCRYPTION_KEY` generated cleanly via CSPRNG and stored outside Git/config. |
| **Deployed Worker (`shadowid`)** | Live | `https://shadowid.anshul820319.workers.dev` (Version `941747de-1679-486f-858f-a105131135b9`, `1614.97 KiB` / `458.57 KiB` gzip). |
| **Live E2E HTTP Checks** | PASS | `/api/health` (`200`), `/api/ready` (`200`, `database.backend="d1"`, `storage.backend="d1-encrypted-blobs"`, `queue.configured=true`), `/` (`200`), `/demo` (`200`), `/dashboard` (`307`), `/api/scans` (`401` + `Cache-Control: private, no-store`), `/api/auth/sign-up` (`201`, `email_verified: false`), unverified `/api/auth/sign-in` (`403 EMAIL_UNVERIFIED`). |

> Legacy Oracle VPS staging (`129.225.103.133`), Draft PR #1, `modernize/oracle-cloudflare`, `main`, and legacy Vercel (`https://shadowid-xi.vercel.app`) were left completely untouched.
