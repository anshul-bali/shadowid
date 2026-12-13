# ShadowID 2.0 — Live Execution Checkpoints (`TASKS.md`)

**Active Branch:** `modernize/cloudflare-free-workers`  
**Live Cloudflare Free URL:** `https://shadow-id.anshul820319.workers.dev`  
**Last Updated:** 2026-12-13

| Phase | Task | Status | Evidence / Notes |
| :--- | :--- | :--- | :--- |
| **0** | Preflight Wrangler auth, Free account limits, `vinext check`, `oracledb` & `scrypt` benchmarks | DONE | `CLOUDFLARE_FREE_AUDIT.md`, `npx vinext check` 100% compatible (15/15); verified D1 & Queues Free availability. |
| **1–2** | `vinext` init, `wrangler.jsonc`, `worker/index.ts`, `src/lib/cf-env.ts`, D1 schema migrations (`0001`, `0002`) | DONE | `worker/index.ts` handles both HTTP `fetch` and Cloudflare Queue `queue` batches. |
| **2–3** | Implement `D1DataStore`, decouple `oracledb`, switch `openai.ts` to `fetch()` | DONE | Zero `oracledb` or `openai` runtime dependencies in `dist/server/`; full `user_id` isolation preserved. |
| **3** | Web Crypto `PBKDF2-SHA256` (`100k`), AES-GCM R2/D1-blob storage, D1 multi-isolate rate limiter | DONE | Tested against real SQLite (`node:sqlite`); 1.25 MB D1 blob ceiling enforced gracefully (HTTP 413). |
| **3** | Stage-chunked Cloudflare Queue runner + single-snapshot SSE + bounded scan progress polling | DONE | `collecting -> researching -> matching -> reporting` executes stage-by-stage via `SCAN_QUEUE`. |
| **4** | TypeScript, ESLint, 17 Vitest tests (`cloudflare-free.test.ts` + 4 suites), Vite build, local `wrangler dev` smoke | DONE | `tsc --noEmit` 0 errors; `npm test` 17/17 pass; `npm run build:vinext` 0 errors; local `workerd` ready 200. |
| **5** | Provision `shadowid-db`, `shadowid-scans`, `shadowid-scans-dlq`, remote migrations, `DOCUMENT_ENCRYPTION_KEY`, live deploy & HTTP E2E | DONE | Deployed to `https://shadow-id.anshul820319.workers.dev`; `/api/health`, `/api/ready`, `/`, `/demo`, auth/verify gating, and 401/307 guards verified live. |
| **6–7** | Update docs, `.env.example`, GitHub CI workflow, push `modernize/cloudflare-free-workers` & open Draft PR | DONE | Draft PR opened for Cloudflare Free Workers deployment (`https://shadow-id.anshul820319.workers.dev`); `main`, `modernize/oracle-cloudflare`, Draft PR #1, Oracle VPS, and legacy Vercel untouched. |
