# ShadowID 2.0 — Cloudflare Workers Free Deployment Guide

## 1. Free-Tier Architecture Summary
- **Public URL:** `https://shadow-id.anshulbali.workers.dev` (Worker `shadow-id`, built with `vinext` + `@cloudflare/vite-plugin`, custom Worker entry `worker/index.ts`).
- **Database (`env.DB`):** Cloudflare D1 (`shadowid-db`, `b22a58cf-1f1c-47c1-9bb4-685729057324`, Free region WEUR), versioned SQLite migrations in `migrations/`.
- **Background Scans (`env.SCAN_QUEUE`):** Cloudflare Queues Free (`shadowid-scans` + `shadowid-scans-dlq`, `max_batch_size: 1`, `max_retries: 3`). Each message runs one stage (`collecting` -> `researching` -> `matching` -> `reporting`) with D1 lease/consent fencing.
- **Encrypted Storage:** Web Crypto AES-256-GCM to D1 `document_blobs` (up to `1.25 MB` plaintext per file without R2 billing onboarding; automatically uses `env.DOCUMENTS_BUCKET` up to `10 MB` if R2 is bound later).
- **Cost & Billing:** 100% Cloudflare Free plan ($0/month). No custom domain, no DNS zone, no paid Workers plan, no R2 dashboard activation.

---

## 2. Reproducible Setup & Deployment

1. **Authenticate Wrangler:**
   ```bash
   npx wrangler whoami
   ```
2. **Provision Free D1 database and Queues:**
   ```bash
   npx wrangler d1 create shadowid-db
   npx wrangler queues create shadowid-scans-dlq
   npx wrangler queues create shadowid-scans
   ```
   Set the created `database_id` inside `wrangler.jsonc`.
3. **Apply D1 Migrations (local & remote):**
   ```bash
   npx wrangler d1 migrations apply shadowid-db --local
   npx wrangler d1 migrations apply shadowid-db --remote
   ```
4. **Build the Worker & Assets Bundle:**
   ```bash
   npm run build:vinext
   ```
5. **Upload Required Production Secret:**
   ```bash
   npx wrangler secret put DOCUMENT_ENCRYPTION_KEY --config dist/server/wrangler.json
   ```
   Optional provider secrets (`RESEND_API_KEY`, `GOOGLE_AI_API_KEY`, `DEEPSEEK_API_KEY`, `OPENAI_API_KEY`, `TAVILY_API_KEY`) can also be attached via `npx wrangler secret put <NAME> --config dist/server/wrangler.json`.
6. **Deploy:**
   ```bash
   npx wrangler deploy --config dist/server/wrangler.json
   ```

---

## 3. Live Verification Checklist
- `GET https://shadow-id.anshulbali.workers.dev/api/health` -> `200` (`{"status":"ok","runtime":"cloudflare-workers-free"}`)
- `GET https://shadow-id.anshulbali.workers.dev/api/ready` -> `200` (D1 `database.ok: true`, storage `d1-encrypted-blobs`, `queue.configured: true`)
- `GET https://shadow-id.anshulbali.workers.dev/` and `/demo` -> `200`
- `GET https://shadow-id.anshulbali.workers.dev/dashboard` (unauth) -> `307` redirect to `/sign-in`
- `GET https://shadow-id.anshulbali.workers.dev/api/scans` (unauth) -> `401` with `Cache-Control: private, no-store, max-age=0, must-revalidate`
- Note: Legacy `oracle/` SQL, `compose.yaml`, and `oracle-vps` staging (`modernize/oracle-cloudflare`) remain untouched for reference.

---

## 4. Backup, Time Travel & Recovery

Cloudflare D1 Free includes **7-day Time Travel** (point-in-time bookmarks and restore) plus full SQL export:

1. **Create a manual logical backup (D1 SQL dump):**
   ```bash
   npx wrangler d1 export shadowid-db --remote --output=shadowid-d1-backup.sql
   ```
   *(Never commit database exports containing user data to Git.)*
2. **Inspect Time Travel restore point & rewind D1 after accidental data loss:**
   ```bash
   npx wrangler d1 time-travel info shadowid-db --timestamp="2026-12-13T12:00:00Z"
   npx wrangler d1 time-travel restore shadowid-db --timestamp="2026-12-13T12:00:00Z"
   ```
3. **Secret Recovery:** Rotate `DOCUMENT_ENCRYPTION_KEY` via `npx wrangler secret put DOCUMENT_ENCRYPTION_KEY --config dist/server/wrangler.json` (existing `document_blobs` encrypted with a prior key cannot be decrypted once overwritten without the old key).

---

## 5. Troubleshooting & Known Limitations (Cloudflare Free)

- **DNS `NXDOMAIN` right after changing `workers.dev` subdomain:** Cloudflare's `workers.dev` SOA minimum/negative cache TTL is **1800 seconds (30 minutes)**. If an ISP resolver or `1.1.1.1` cached `NXDOMAIN` prior to subdomain propagation, either flush local DNS (`ipconfig /flushdns` as Administrator), switch browser Secure DNS to `dns.google`, or wait ~30 minutes.
- **Unconfigured AI or Email Providers:**
  - If `RESEND_API_KEY` / `EMAIL_WEBHOOK_URL` is unset, `POST /api/auth/sign-up` returns `verification_delivery: "unconfigured"` and login stays securely blocked with `403 EMAIL_UNVERIFIED` until a mail provider is configured.
  - If no LLM keys (`GOOGLE_AI_API_KEY`, `DEEPSEEK_API_KEY`, `OPENAI_API_KEY`) are set, the stage-chunked Queue pipeline degrades gracefully to deterministic OSINT signals flagged `possible` (`needs_review: true`) rather than failing scans.
- **D1 Blob Upload Cap (`1.25 MB`):** Without R2 enabled, uploaded files go into D1 `document_blobs` and are capped at **`1.25 MB`** (`HTTP 413`) so encrypted ciphertext stays safely under D1's **2 MB max row** ceiling. Enabling Cloudflare R2 and binding `DOCUMENTS_BUCKET` automatically unlocks up to **10 MB** per file.
- **Workers Free Runtime Limits:** `10 ms` CPU time per invocation (native BoringSSL `PBKDF2-SHA256` at `100,000` iterations + direct `fetch()` calls stay compliant), `50` subrequests per invocation (one pipeline stage per Queue message prevents subrequest exhaustion), `50` D1 queries per invocation.

