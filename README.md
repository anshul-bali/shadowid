# ShadowID 2.0

**Consent-gated, evidence-first identity-exposure review and personal privacy hardening platform** — running 100% on **Cloudflare Workers Free**.

[![Live on Cloudflare Workers](https://img.shields.io/badge/Cloudflare%20Workers-Free%20Tier-F38020?logo=cloudflare&logoColor=white)](https://shadow-id.anshulbali.workers.dev)
[![Database](https://img.shields.io/badge/Database-Cloudflare%20D1-0051C3?logo=cloudflare&logoColor=white)](./migrations)
[![Queues](https://img.shields.io/badge/Queues-Cloudflare%20Queues-F38020?logo=cloudflare&logoColor=white)](./worker/index.ts)
[![CI](https://github.com/anshul-bali/shadow-id/actions/workflows/ci.yml/badge.svg)](https://github.com/anshul-bali/shadow-id/actions/workflows/ci.yml)

- **Live Application:** https://shadow-id.anshulbali.workers.dev
- **Interactive Demo:** https://shadow-id.anshulbali.workers.dev/demo *(static synthetic fixture, no sign-in required)*
- **Repository:** https://github.com/anshul-bali/shadow-id

> ShadowID searches **public** web sources strictly for identities that verified users own (or are legally authorized to represent), backs every claim with saved URLs and verbatim quotes, quarantines uncertain impersonation hits for human review, and computes a deterministic, server-side **Experimental Shadow Score**.

---

## Table of Contents
1. [Architecture Overview](#architecture-overview)
2. [Cloudflare Free Stack](#cloudflare-free-stack)
3. [Key Features](#key-features)
4. [Application Pages & API Routes](#application-pages--api-routes)
5. [Multi-Agent Queue Pipeline](#multi-agent-queue-pipeline)
6. [Security & Privacy Controls](#security--privacy-controls)
7. [Local Development & Testing](#local-development--testing)
8. [Cloudflare Provisioning & Deployment](#cloudflare-provisioning--deployment)
9. [Backup, Time Travel & Recovery](#backup-time-travel--recovery)
10. [Troubleshooting & Known Limitations](#troubleshooting--known-limitations)
11. [Project Documentation Map](#project-documentation-map)

---

## Architecture Overview

ShadowID 2.0 eliminates long-running VPS containers, local filesystems, and external TCP database pools by composing Cloudflare's edge primitives through `vinext` and a custom unified Worker entrypoint (`worker/index.ts`):

```text
Browser / Client
   │ HTTPS (TLS 1.3 · anshulbali.workers.dev)
   │   ├── Static assets (_next/static/*) ──▶ Workers Assets Edge Cache
   │   ├── Public pages (/, /demo, /sign-in, /sign-up) ──▶ vinext SSR
   │   └── Private/API routes ──▶ Cache-Control: private, no-store, max-age=0
   ▼
Cloudflare Worker ("shadow-id" · worker/index.ts · Free 10 ms CPU / 50 subrequests)
   ├── fetch(request, env, ctx) ──▶ AsyncLocalStorage env bridge ──▶ vinext/server/fetch-handler
   │     ├── Web Crypto PBKDF2-SHA256 (100k BoringSSL) + revocable D1 auth_sessions
   │     ├── CSRF Origin/Referer + D1-backed multi-isolate rate limits (rate_limits)
   │     ├── Web Crypto AES-256-GCM document encryption (R2 or D1 document_blobs)
   │     └── Atomic D1 batch(): creates scan + consent + scan_job -> enqueues stage 1
   │
   └── queue(batch, env) ──▶ Cloudflare Queue ("shadowid-scans", max_batch_size: 1)
         ├── Stage 1: collecting  (SSRF-guarded OSINT + Tavily) ──▶ enqueues researching
         ├── Stage 2: researching (LLM / deterministic signal extraction) ──▶ enqueues matching
         ├── Stage 3: matching    (verbatim quote check / possible gating) ──▶ enqueues reporting
         └── Stage 4: reporting   (deterministic Shadow Score + summary) ──▶ marks completed
         └── Dead-letter queue ("shadowid-scans-dlq") on exhausted retries
   │
   └── Cloudflare D1 ("shadowid-db", SQLite, WEUR)
         app_users · auth_sessions · auth_tokens · user_preferences · consents ·
         scans · scan_jobs · source_evidence · agent_findings · finding_evidence ·
         documents · document_blobs · reports · search_log · remediation_tasks ·
         audit_events · rate_limits
```

---

## Cloudflare Free Stack

| Layer | Implementation | Free-Tier Design Choice |
| :--- | :--- | :--- |
| **Runtime & SSR** | `vinext` (`@cloudflare/vite-plugin`) + `worker/index.ts` | Single 1.6 MiB (`459 KiB` gzip) Worker handling HTTP `fetch` and `queue` consumers within Free `10 ms` CPU / invocation. |
| **Primary Database** | Cloudflare D1 (`shadowid-db`) via `D1DataStore` (`src/lib/db/d1.ts`) | SQLite over Worker bindings (`env.DB`), atomic `db.batch()`, strict `AND user_id = ?` tenant scoping, `7-day` Time Travel. |
| **Async Workers** | Cloudflare Queues (`shadowid-scans` + `shadowid-scans-dlq`) | One scan stage per Queue message with D1 lease tokens & consent fencing (`isJobFenced`), avoiding subrequest/CPU limits. |
| **Password KDF** | Web Crypto `PBKDF2-SHA256` (`100,000` iterations) | Executed natively in `workerd` BoringSSL instead of CPU-heavy `scrypt` (while still verifying legacy `scrypt$` hashes if present in Node). |
| **Encrypted Uploads** | Web Crypto AES-256-GCM to D1 `document_blobs` (or R2 `DOCUMENTS_BUCKET`) | Works at `$0` without R2 billing onboarding (`1.25 MB` max plaintext under D1's `2 MB` row ceiling; scales automatically to `10 MB` when R2 is bound). |
| **UI Progress** | Single-snapshot SSE (`/api/scans/[id]/stream`) + bounded client polling | Prevents long-lived server loops from hitting D1's 50-queries/invocation limit. |
| **AI & OSINT** | Direct `fetch()` clients for Google AI, DeepSeek, Groq/OpenAI, Tavily + SSRF-guarded OSINT | Zero `openai` SDK bundle bloat; works with live API keys or degrades cleanly to conservative deterministic OSINT findings when keys are absent. |

---

## Key Features

1. **Consent & Authority Attestation:** Registration requires email verification (never auto-confirmed). Creating any scan requires explicit `self_identity` or `authorized_representative` attestation plus persisted consent written atomically with the scan and queue job.
2. **Evidence-First Findings & Confirmation Gating:** Retrieved evidence starts unreviewed or `possible`. Matches are only promoted toward the **Shadow Score** when supported by verbatim quotes verified inside saved evidence (`verifyQuotesInText`) or manually confirmed by the user.
3. **Resilient Background Scans:** Scans can be monitored, cancelled mid-flight, fenced automatically upon consent withdrawal, or retried from checkpoints cleanly.
4. **Exposure History (`/history`):** Compare exposure score trends, confirmed vs possible sources, and delta changes across scans over time.
5. **Remediation Center (`/remediation`):** Track actionable hardening checklists linked to scans alongside editable data-removal / outreach request templates.
6. **Local-First Document Privacy Checker (`/documents`):** Scans uploaded PDFs/images **client-side in the browser** for EXIF headers and PII patterns before the user chooses to grant separate `document_processing` consent for AES-256-GCM encrypted server storage and optional AI review.
7. **Full Data Lifecycle (`/settings`):** View/revoke active sessions individually or globally, review/withdraw consents, export full or minimized JSON & printable reports, and permanently cascade-delete the account and encrypted blobs.
8. **Pipeline & Provider Status (`/status`):** Live D1 latency checks, storage adapter health, Queue binding readiness (`SCAN_QUEUE`), and recorded source-retrieval telemetry.

---

## Application Pages & API Routes

<details>
<summary>Expand full list of 17 App Router pages and 27 API endpoints</summary>

### Frontend Pages (`src/app/`)
- `/` — Landing overview & safety architecture
- `/demo` — Synthetic interactive exposure report preview
- `/sign-in`, `/sign-up`, `/verify-email`, `/forgot-password`, `/reset-password` — Auth lifecycle UI
- `/dashboard` — Account overview, recent scans & quick actions
- `/scan/new`, `/scan/[id]` — Authority-attested scan launcher & live Queue stage tracker
- `/reports`, `/reports/[id]` — Saved reports list & printable/evidence-linked report viewer
- `/history` — Scan-over-scan exposure history diffing
- `/remediation` — Persistent privacy hardening task tracker & templates
- `/documents` — Client-side PII/EXIF checker + encrypted upload manager
- `/status` — D1, Storage, Queue, and OSINT retrieval metrics
- `/settings` — Sessions, consents, preferences, JSON export, password change & account deletion

### API Routes (`src/app/api/`)
- **Health:** `GET /api/health`, `GET /api/ready`
- **Auth:** `POST /api/auth/sign-up`, `sign-in`, `sign-out`, `verify-email`, `resend-verification`, `forgot-password`, `reset-password`, `GET /api/auth/session`
- **Account & Privacy:** `GET/PATCH/DELETE /api/account`, `GET /api/account/export`, `DELETE /api/account/sessions/[id]`, `POST /api/account/consents/[id]/withdraw`
- **Scans & Evidence:** `GET/POST /api/scans`, `GET/POST/DELETE /api/scans/[id]`, `GET /api/scans/[id]/stream`, `PATCH /api/evidence/[id]`
- **Reports & Remediation:** `GET /api/reports`, `GET /api/reports/[id]`, `POST /api/reports/[id]/regenerate`, `GET/POST /api/remediation`, `PATCH/DELETE /api/remediation/[id]`
- **Documents & Telemetry:** `GET/POST /api/documents`, `GET/DELETE /api/documents/[id]`, `POST /api/documents/[id]/analyze`, `GET /api/status`

</details>

---

## Multi-Agent Queue Pipeline

1. **Collector (`collecting`):** Fetches submitted allowlisted profile URLs plus GitHub, Wikipedia, Hacker News Algolia, OpenAlex, and optional Tavily queries inside SSRF-guarded HTTP wrappers. Saves deduplicated rows to `source_evidence` and query latency logs to `search_log`.
2. **Research Agent (`researching`):** Wraps retrieved evidence in `<untrusted_evidence_json>` delimiters, extracts at most 10 exposure/identity signals citing saved `evidence_ids`, or creates conservative `needs_review: true` OSINT signals if external LLM secrets are not configured.
3. **Match Agent (`matching`):** Verifies verbatim matching quotes (`verifyQuotesInText`), strips hallucinated citations, flags `impersonation_candidate` / `conflict` items, and downgrades unsupported confirmations to `possible`.
4. **Report Agent & Score (`reporting`):** Computes the deterministic **Experimental Shadow Score** (`src/lib/score.ts`: `0.35 * exposure + 0.20 * connections + 0.30 * impersonation + 0.15 * documents`, counting only confirmed evidence), generates narrative/recommended actions (with rule-based fallback if LLM keys are unconfigured), writes to `reports`, and marks `scans` + `scan_jobs` completed.

---

## Security & Privacy Controls

- **Tenant Isolation (IDOR/BOLA Prevention):** Every repository query enforces `user_id = ?` alongside composite SQLite/D1 foreign keys `(id, user_id)` and `(id, scan_id, user_id)`.
- **SSRF Defense (`src/lib/providers/osint.ts`):** Requires `https://`, port `443`, no embedded credentials, strict membership in `ALLOWED_SOURCE_HOSTS`, pre-fetch DNS resolution blocking private/loopback/link-local/CGNAT/ULA IPv4 & IPv6 ranges (`isDisallowedIp`), manual redirect re-validation, and bounded reads (`300 KB` HTML, `512 KB` JSON).
- **XSS / CSP / Cache Hardening (`next.config.ts`, `src/proxy.ts`):** `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Content-Disposition: attachment` on document downloads, and `Cache-Control: private, no-store` on all private & API routes.
- **Upload Magic-Byte Validation (`src/lib/storage/validate.ts`):** Validates binary headers (PNG, JPEG, WebP, PDF) + per-user `50 MB` quota before encrypting bytes at rest with `DOCUMENT_ENCRYPTION_KEY`.
- **Anti-Injection & Quote Verification:** Untrusted web text is isolated in XML delimiters and server code validates every claimed quote literally against saved evidence text.

---

## Local Development & Testing

```bash
# 1. Install dependencies
npm ci

# 2. Configure local environment template if running Next tooling locally
cp .env.example .env.local

# 3. Apply D1 migrations locally
npx wrangler d1 migrations apply shadowid-db --local

# 4. Run full type, lint, and automated test suite
npx next typegen
npx tsc --noEmit
npm run lint
npm test                # 17 Vitest tests (Auth, Isolation/Consent, Security/SSRF/Uploads, Pipeline, SQLite D1 & Queue)

# 5. Build and run the Cloudflare Worker bundle locally (workerd)
npm run build:vinext
npm run start:vinext
```

---

## Cloudflare Provisioning & Deployment

1. **Authenticate Wrangler:**
   ```bash
   npx wrangler whoami
   ```
2. **Create Free D1 & Queues resources:**
   ```bash
   npx wrangler d1 create shadowid-db
   npx wrangler queues create shadowid-scans-dlq
   npx wrangler queues create shadowid-scans
   ```
   Ensure `database_id` in `wrangler.jsonc` matches your created D1 database ID.
3. **Apply remote migrations:**
   ```bash
   npx wrangler d1 migrations apply shadowid-db --remote
   ```
4. **Build Worker + upload required secret:**
   ```bash
   npm run build:vinext
   npx wrangler secret put DOCUMENT_ENCRYPTION_KEY --config dist/server/wrangler.json
   ```
5. **Attach optional external service secrets whenever needed:**
   ```bash
   npx wrangler secret put RESEND_API_KEY --config dist/server/wrangler.json
   npx wrangler secret put GOOGLE_AI_API_KEY --config dist/server/wrangler.json
   npx wrangler secret put DEEPSEEK_API_KEY --config dist/server/wrangler.json
   npx wrangler secret put OPENAI_API_KEY --config dist/server/wrangler.json
   npx wrangler secret put TAVILY_API_KEY --config dist/server/wrangler.json
   ```
6. **Deploy:**
   ```bash
   npx wrangler deploy --config dist/server/wrangler.json
   ```

---

## Backup, Time Travel & Recovery

- **Logical SQL Export:**
  ```bash
  npx wrangler d1 export shadowid-db --remote --output=shadowid-d1-backup.sql
  ```
- **D1 Time Travel (7-day Free retention):**
  ```bash
  npx wrangler d1 time-travel info shadowid-db --timestamp="2026-12-13T12:00:00Z"
  npx wrangler d1 time-travel restore shadowid-db --timestamp="2026-12-13T12:00:00Z"
  ```
- Never commit `.sql` backups, `.dev.vars`, `.env.local`, or secret keys to Git.

---

## Troubleshooting & Known Limitations

- **`1.25 MB` Upload Limit on D1 Fallback:** When R2 (`DOCUMENTS_BUCKET`) is not activated/bound, encrypted documents are stored inside D1 `document_blobs` and capped at `1.25 MB` (`HTTP 413`) to stay below D1's `2 MB` row size limit. Binding an R2 bucket automatically raises the limit to `10 MB`.
- **Email & LLM Keys Optional by Default:** Without `RESEND_API_KEY`, registration reports `verification_delivery: "unconfigured"` and blocks unverified logins (`403 EMAIL_UNVERIFIED`). Without external LLM keys, scans still complete using deterministic OSINT signals flagged `possible` (`needs_review: true`).
- **Cloudflare `workers.dev` DNS Subdomain Cache:** Renaming an account `workers.dev` subdomain carries an `1800s` (30-minute) negative cache SOA TTL on resolvers; flush local DNS or use Secure DNS if an old `NXDOMAIN` is cached briefly after renaming.
- **Free Tier Quotas:** Tuned for Cloudflare Free limits (`100k req/day`, `10 ms` CPU / invocation, `50` subrequests / invocation, `50` D1 queries / invocation, `10k Queue ops/day`).

---

## Project Documentation Map

- [ARCHITECTURE.md](./ARCHITECTURE.md) — System topology, bindings, Queue stage architecture, and tradeoffs
- [DEPLOYMENT.md](./DEPLOYMENT.md) — Step-by-step Cloudflare provisioning, secrets, backup/recovery, and troubleshooting
- [SECURITY.md](./SECURITY.md) — Cryptographic primitives, access control, SSRF, CSP, and prompt-injection defenses
- [THREAT_MODEL.md](./THREAT_MODEL.md) — Threats, mitigations, and residual risks
- [CLOUDFLARE_FREE_AUDIT.md](./CLOUDFLARE_FREE_AUDIT.md) — Account compatibility checks, KDF benchmarks, and live verification matrix
- [CHANGELOG.md](./CHANGELOG.md) — Versioned changes across Cloudflare Free and historical Oracle work
- [TASKS.md](./TASKS.md) — Execution checkpoints
- *(Historical/portability reference only: `oracle/` DDL & `src/lib/db/oracle.ts` remain isolated for portability and are excluded from the Worker bundle.)*

---

## Disclaimer

Experimental privacy review tool. Findings and scores summarize public evidence for human review, never accusations. Uploaded document consistency checks describe observable metadata/text patterns only and never certify whether a document is authentic or fraudulent.
