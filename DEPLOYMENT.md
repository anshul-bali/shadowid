# ShadowID 2.0 — Cloudflare Workers Free Deployment Guide

## 1. Free-Tier Architecture Summary
- **Public URL:** `https://shadow-id.anshul820319.workers.dev` (Worker `shadow-id`, built with `vinext` + `@cloudflare/vite-plugin`, custom Worker entry `worker/index.ts`).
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
- `GET https://shadow-id.anshul820319.workers.dev/api/health` -> `200` (`{"status":"ok","runtime":"cloudflare-workers-free"}`)
- `GET https://shadow-id.anshul820319.workers.dev/api/ready` -> `200` (D1 `database.ok: true`, storage `d1-encrypted-blobs`, `queue.configured: true`)
- `GET https://shadow-id.anshul820319.workers.dev/` and `/demo` -> `200`
- `GET https://shadow-id.anshul820319.workers.dev/dashboard` (unauth) -> `307` redirect to `/sign-in`
- `GET https://shadow-id.anshul820319.workers.dev/api/scans` (unauth) -> `401` with `Cache-Control: private, no-store, max-age=0, must-revalidate`
- Note: Legacy `oracle/` SQL, `compose.yaml`, and `oracle-vps` staging (`modernize/oracle-cloudflare`) remain untouched for reference.
