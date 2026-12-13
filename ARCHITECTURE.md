# ShadowID 2.0 — Cloudflare Workers Free Architecture

## 1. System Topology

```text
Browser / Client
   │ HTTPS (TLS 1.3 · anshul820319.workers.dev)
   │   ├── Static assets (_next/static/*) -> Cloudflare Workers Assets CDN
   │   ├── Public routes (/, /demo, /sign-in, /sign-up) -> SSR via vinext
   │   └── Private/API routes (/api/*, /dashboard, /scan/*, /reports/*,
   │       /history, /remediation, /documents, /settings) -> Cache-Control: private, no-store
   ▼
Cloudflare Worker ("shadow-id" · worker/index.ts · 10ms CPU Free tier)
   ├── fetch(request, env, ctx) -> AsyncLocalStorage env bridge -> vinext/server/fetch-handler
   │     ├── Web Crypto PBKDF2-SHA256 auth + revocable D1 auth_sessions
   │     ├── CSRF Origin/Referer + D1-backed multi-isolate sliding-window rate limits
   │     ├── Web Crypto AES-256-GCM document encryption (R2 or D1 document_blobs <= 1.25 MB)
   │     └── Atomically creates scan + consent + scan_job and enqueues stage "collecting"
   │
   └── queue(batch, env) -> Cloudflare Queue ("shadowid-scans", max_batch_size: 1)
         ├── Stage 1: collecting  (OSINT + Tavily + SSRF DNS/IP guard) -> enqueues researching
         ├── Stage 2: researching (LLM / deterministic extraction)       -> enqueues matching
         ├── Stage 3: matching    (verbatim quote verification)          -> enqueues reporting
         └── Stage 4: reporting   (deterministic Shadow Score + summary) -> marks completed
         └── Dead-letter queue ("shadowid-scans-dlq") on exhausted retries
   │
   ├──────▶ Cloudflare D1 ("shadowid-db", SQLite, Free WEUR)
   │          app_users, auth_sessions, auth_tokens, user_preferences, consents,
   │          scans, scan_jobs, source_evidence, agent_findings, finding_evidence,
   │          documents, document_blobs, reports, search_log, remediation_tasks,
   │          audit_events, rate_limits
   │
   └──────▶ External HTTPS APIs (via SSRF-guarded fetch / circuit breakers)
              Tavily · Google AI (Gemini) · DeepSeek · Groq/OpenAI · GitHub/HN/Wiki/OpenAlex
```

## 2. Key Architectural Decisions & Free-Plan Guardrails

| Component | Decision | Rationale & Free-Plan Guardrail |
| :--- | :--- | :--- |
| Framework Adapter | `vinext` (`@cloudflare/vite-plugin`) | Native Web Fetch Worker output (1.6 MiB upload / 459 KiB gzip), zero Oracle driver leak, instant Wrangler deploy. |
| Password KDF | Web Crypto `PBKDF2-SHA256` (`100,000` iterations) | Offloaded to native BoringSSL in `workerd`; avoids Error 1102 triggered by `scrypt` (`82 ms`) against 10 ms Free CPU limit. Legacy `scrypt$` hashes remain verifiable in Node. |
| Database | Cloudflare D1 (`D1DataStore`) | Eliminates mTLS filesystem wallets & stateful TCP pools; uses parameterized bindings, D1 batch transactions, and composite `user_id` ownership constraints. |
| Async Jobs | Stage-chunked Cloudflare Queue (`SCAN_QUEUE`) | Splits 4 pipeline stages across 4 separate Queue deliveries so each invocation stays well below 10 ms CPU and 50 subrequests. |
| Live Progress UI | Bounded client polling (`/api/scans/[id]`) + 1-shot SSE snapshot | Avoids 90s SSE polling loops that would breach D1's 50-queries/invocation limit. |
| Document Storage | R2 when bound, otherwise D1 `document_blobs` (AES-256-GCM) | Delivers encrypted storage & cascade account deletion at $0 without forcing R2 billing onboarding (`MAX_D1_BLOB_BYTES = 1.25 MB`). |
