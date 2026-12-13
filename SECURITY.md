# ShadowID 2.0 — Security Policy & Controls

## 1. Authentication, Sessions & Access Control
- **Password Hashing (`src/lib/auth/password.ts`):** Web Crypto `PBKDF2-SHA256` (`100,000` iterations, 16-byte random salt, 32-byte key) backed by `workerd`'s native BoringSSL implementation, compared in constant time (`timingSafeEqualBytes`), with legacy `scrypt$` verification fallback. Migrated accounts enforce `requires_password_reset = 1`.
- **Email Verification:** Public registration (`/api/auth/sign-up`) creates unverified accounts (`email_verified_at = NULL`) and requires single-use SHA-256 hashed verification tokens (`auth_tokens`). When no mail provider secret is configured, registration reports `verification_delivery: "unconfigured"` and login stays strictly blocked (`403 EMAIL_UNVERIFIED`) without ever logging secrets or auto-confirming users.
- **Session Management:** Opaque 32-byte tokens (`shw_...`) stored only as SHA-256 hashes in D1 `auth_sessions`, delivered in `HttpOnly; SameSite=Lax; Path=/; Secure` cookies. Password changes and resets revoke all prior sessions.
- **Tenant Isolation (IDOR/BOLA Defense):** Every repository method in `src/lib/db/d1.ts` requires `userId` and enforces `AND user_id = ?` alongside D1 composite unique/foreign keys `(id, user_id)` and `(id, scan_id, user_id)`.
- **CSRF & Distributed Rate Limiting:** Mutating routes enforce same-origin `Origin`/`Referer`/`Sec-Fetch-Site` (`verifySameOrigin()`) and D1-backed sliding-window rate limits (`checkRateLimitAsync()` backed by `rate_limits` table) shared across Worker isolates.

## 2. Consent, Authority & Data Lifecycle
- **Dual Attestation for Scans:** Creating a scan requires both authority basis confirmation (`self_identity` or `authorized_representative`) and explicit consent persisted atomically in a D1 batch with the scan and job.
- **Separate Document Consent:** Document uploads require separate `document_processing` consent, and sending document bytes to Google AI vision requires an explicit `allow_document_ai` opt-in.
- **Withdrawal & Deletion:** Withdrawing consent immediately cancels queued/running jobs and fences active Queue stage deliveries (`isJobFenced`). Account deletion cascades across all D1 tables (including `document_blobs`) and deletes any R2 objects.

## 3. Network, SSRF & AI Safety
- **SSRF Defense:** Outbound OSINT fetches (`src/lib/providers/osint.ts`) require `https://`, port `443`, no embedded credentials, membership in `ALLOWED_SOURCE_HOSTS`, DNS resolution verification (`node:dns/promises` via `nodejs_compat`) rejecting private/loopback/link-local/metadata/ULA IPv4 & IPv6 ranges (`isDisallowedIp`), manual redirect re-validation, and bounded reads (`300 KB` HTML, `512 KB` JSON).
- **Prompt Injection Defense:** Retrieved third-party text is wrapped in `<untrusted_evidence_json>` delimiters. `verifyQuotesInText` strips fabricated quotes not verbatim present in saved evidence, downgrading unsupported `confirmed` claims to `possible`.
- **Upload Security:** `validateUploadedDocument` checks magic-byte signatures (PNG, JPEG, WebP, PDF), MIME consistency, and 50 MB per-user quota. Objects are encrypted at rest with Web Crypto AES-256-GCM (`DOCUMENT_ENCRYPTION_KEY` stored only via `wrangler secret put`) and served with `Content-Disposition: attachment` + `X-Content-Type-Options: nosniff`.

## 4. Caching, Headers & Secrets
- **Private Cache Isolation:** All authenticated pages and API routes emit `Cache-Control: private, no-store, max-age=0, must-revalidate`. Only static assets and public `/` + `/demo` are cacheable.
- **Security Headers (`next.config.ts`):** `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`.
- **Zero Repo Secrets:** Secrets live exclusively in Cloudflare Worker Secrets (`wrangler secret put`), never in `wrangler.jsonc`, `.dev.vars`, or Git. Logs and errors pass through `redactSensitive()`.
