# ShadowID 2.0 (Cloudflare Workers Free Edition)

Consent-gated, evidence-first personal privacy and identity-exposure review platform. ShadowID searches **public** web sources for an identity you own (or are authorized to represent), links every finding to saved evidence, tracks exposure changes across scans, and keeps uncertain matches flagged for human review.

- **Cloudflare Workers Free Live URL:** https://shadow-id.anshul820319.workers.dev
- **Cloudflare Workers Free Branch:** `modernize/cloudflare-free-workers`
- **Oracle/VPS Modernization Branch (untouched):** `modernize/oracle-cloudflare`
- **Legacy Vercel URL (untouched):** https://shadowid-xi.vercel.app

---

## Key Capabilities

1. **Verified Consent & Authority:** Email verification is required before live scans or document uploads. Every scan records explicit authority basis and persisted consent atomically with the queued job.
2. **Stage-Chunked Cloudflare Queues Pipeline:** Background scans (`collecting` -> `researching` -> `matching` -> `reporting`) run stage-by-stage on Cloudflare Queues (`shadowid-scans` + `shadowid-scans-dlq`) within Cloudflare Free 10 ms CPU / 50-subrequest Worker budgets, with D1 lease tokens, consent fencing, cancellation, and retries.
3. **Three Focused Agents + Deterministic Score:** Research, Match, and Report agents treat retrieved web pages as untrusted data (`<untrusted_evidence_json>`), verify verbatim matching quotes before confirming pages, and feed a deterministic server-side **Experimental Shadow Score** (`src/lib/score.ts`).
4. **Cloudflare-Native Data & Encrypted Storage:** Cloudflare D1 (`shadowid-db`) stores all application tables, shared multi-isolate sliding-window rate limits (`rate_limits`), and Web Crypto AES-GCM encrypted document blobs (`document_blobs`, up to 1.25 MB/file on Free without R2; seamlessly upgrades to R2 if `DOCUMENTS_BUCKET` is bound).
5. **Web Crypto PBKDF2 Auth & Privacy Lifecycle:** `PBKDF2-SHA256` (`100,000` iterations via native BoringSSL in `workerd`), revocable sessions, consent withdrawal (cancelling/fencing active jobs), JSON/printable report exports, and cascade account deletion.

---

## Stack (100% Cloudflare Free)

- **Web/API & Worker Entrypoint:** Next.js App Router built with `vinext` (`@cloudflare/vite-plugin`), unified `worker/index.ts` (`fetch` + `queue` handlers), Tailwind CSS v4, local `geist` fonts
- **Database:** Cloudflare D1 (`shadowid-db`, SQLite, versioned `migrations/0001_initial.sql` & `0002_auth_jobs_remediation.sql`) via `D1DataStore` (`src/lib/db/d1.ts`)
- **Queue:** Cloudflare Queues (`shadowid-scans` + `shadowid-scans-dlq`) executing single-stage messages (`runSingleQueueStage`)
- **Encrypted Uploads:** Web Crypto AES-256-GCM to D1 `document_blobs` (max 1.25 MB plaintext without R2; R2-ready adapter included)
- **AI / Search:** Lightweight `fetch()` clients for Google AI (Gemini), DeepSeek, Groq/OpenAI-compatible fallback chain, Tavily, and SSRF-guarded OSINT (GitHub, Wikipedia, HN, OpenAlex)

---

## Local Development, Testing & Deployment

```bash
npm ci
npx tsc --noEmit
npm test                              # 17 Vitest tests (including SQLite/D1 & Queue stage tests)
npm run lint
npx wrangler d1 migrations apply shadowid-db --local
npm run build:vinext                  # Builds dist/client and dist/server Worker bundle
npm run start:vinext                  # Runs local workerd Worker via Wrangler
```

Deploy to Cloudflare Workers Free:
```bash
npx wrangler d1 migrations apply shadowid-db --remote
npx wrangler secret put DOCUMENT_ENCRYPTION_KEY --config dist/server/wrangler.json
npx wrangler deploy --config dist/server/wrangler.json
```

See [DEPLOYMENT.md](DEPLOYMENT.md), [ARCHITECTURE.md](ARCHITECTURE.md), [SECURITY.md](SECURITY.md), [CLOUDFLARE_FREE_AUDIT.md](CLOUDFLARE_FREE_AUDIT.md), and [TASKS.md](TASKS.md).

---

## Disclaimer

Experimental privacy review tool. Findings are evidence for human review, never confirmed accusations. Document checks describe observable consistency/metadata observations only — never whether a document is authentic or fraudulent.
