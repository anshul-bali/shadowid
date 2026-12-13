# ShadowID 2.0 — Security Policy & Controls

## 1. Authentication, Sessions & Access Control
- **Password Hashing:** `node:crypto` `scrypt` (`N=32768, r=8, p=1`, 64-byte key, 16-byte per-user salt) verified with `crypto.timingSafeEqual`. Legacy migrated Supabase users are imported with `password_hash = NULL` and `requires_password_reset = 1`, forcing secure recovery without ever exposing or copying hashes.
- **Email Verification:** Public registration (`/api/auth/sign-up`) creates unverified accounts (`email_verified_at = NULL`) and requires single-use SHA-256 hashed verification tokens (`auth_tokens`). Legacy auto-confirm behavior is removed.
- **Session Management:** Opaque 32-byte tokens (`shw_...`) stored only as SHA-256 hashes in Oracle `auth_sessions`, delivered in `HttpOnly; SameSite=Lax; Path=/` cookies (`Secure` on HTTPS origins). Users can inspect, individually revoke, or bulk-revoke sessions; password changes and resets revoke all prior sessions.
- **Tenant Isolation (IDOR/BOLA Defense):** Every repository method in `src/lib/db/` requires `userId` and enforces `WHERE user_id = :userId` alongside Oracle composite unique/foreign keys `(id, user_id)` and `(id, scan_id, user_id)`.
- **CSRF & Rate Limiting:** Mutating routes check `Origin`/`Referer`/`Sec-Fetch-Site` via `verifySameOrigin()` and apply sliding-window rate limits (`checkRateLimit()`).

## 2. Consent, Authority & Data Lifecycle
- **Dual Attestation for Scans:** Creating a scan requires both authority basis confirmation (`self_identity` or `authorized_representative` attestation) and explicit consent persisted atomically with the scan and job.
- **Separate Document Consent:** Document uploads require separate `document_processing` consent, and sending document bytes to Google AI vision requires an explicit `allow_document_ai` opt-in.
- **Withdrawal & Deletion:** Withdrawing consent immediately cancels queued/running jobs and fences active workers. Account deletion cancels jobs, cascades DB deletes, and purges stored document files.

## 3. Network, SSRF & AI Safety
- **SSRF Defense:** Outbound OSINT fetches (`src/lib/providers/osint.ts`) require `https://`, port `443`, no embedded credentials, membership in `ALLOWED_SOURCE_HOSTS`, DNS resolution verification rejecting all private/loopback/link-local/metadata/ULA IPv4 & IPv6 ranges (`isDisallowedIp`), manual redirect re-validation, and bounded response reads (`300 KB` HTML, `512 KB` JSON).
- **Prompt Injection Defense:** Retrieved third-party text is wrapped in `<untrusted_evidence_json>` delimiters with explicit data-only instructions. `verifyQuotesInText` strips fabricated quotes not verbatim present in the saved evidence, downgrading unsupported `confirmed` claims to `possible`.
- **Upload Security:** `validateUploadedDocument` checks magic-byte signatures (PNG, JPEG, WebP, PDF), MIME consistency, 10 MB per-file limit, and 50 MB per-user quota. Files are encrypted with AES-256-GCM at rest when local volume storage is used, and served only via authorized `Content-Disposition: attachment` + `X-Content-Type-Options: nosniff`.

## 4. Caching, Headers & Secrets
- **Private Cache Isolation:** All authenticated pages and API routes emit `Cache-Control: private, no-store, max-age=0, must-revalidate`. Only static assets and public `/` + `/demo` are cacheable.
- **Security Headers (`next.config.ts`):** `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`.
- **Least-Privilege DB & Secrets:** `RM_SHADOWID_APP` holds DML-only grants (`0M` tablespace quota). Wallets and `.env*` files are excluded from Git and Docker build contexts. Logs and errors pass through `redactSensitive()`.
