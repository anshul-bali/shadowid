# ShadowID 2.0 — Target Architecture

## 1. System Topology

```text
Browser / Client
   │ HTTPS (TLS 1.3 · Cloudflare Edge · WAF · Rate Limiting)
   │   ├── Public static/cacheable routes (/, /demo) -> Edge Cache
   │   └── Private/API routes (/api/*, /dashboard, /scan, /reports, /history,
   │       /remediation, /documents, /settings) -> Cache-Control: private, no-store
   ▼
Cloudflare Zero Trust Tunnel (cloudflared on oracle-vps)
   │ Encrypted outbound tunnel (NO public app/DB ports open on VPS)
   ▼
OCI VPS (129.225.103.133 · Ubuntu 22.04 x86_64 · 2 vCPU · 956 MiB RAM + 2 GiB Swap)
   ├── Isolated Docker network: net_shadowid (bridge)
   ├── shadowid-web (127.0.0.1:3100 -> 3000 · UID 10001 · read_only · 192M cap)
   │     ├── Next.js 16 standalone App Router + API routes
   │     ├── Auth/Session manager (scrypt + revocable HttpOnly sessions)
   │     ├── CSRF / Rate-limit / Security headers / SSRF guard
   │     └── Enqueues jobs & streams bounded persisted scan progress
   └── shadowid-worker (no inbound port · UID 10001 · read_only · 128M cap)
         ├── Polls scan_jobs via Oracle FOR UPDATE SKIP LOCKED
         ├── Lease heartbeat + fencing token enforcement
         ├── Bounded concurrency OSINT + Tavily + AI fallback chain
         └── Idempotent stage commits & crash/restart recovery
   │
   ├──────▶ Oracle Autonomous AI Database (atp1, Always Free 20 GB / 30 sessions)
   │          mTLS wallet (/opt/oracle/wallet:ro), thin-mode node-oracledb,
   │          bounded pool (max 2 web + max 2 worker = 4 sessions),
   │          RM_SHADOWID_OWNER (DDL) vs RM_SHADOWID_APP (least-privilege DML)
   │
   ├──────▶ Private Object Storage (OCI Object Storage via Instance Principal / API key,
   │          fallback to AES-256-GCM encrypted local volume in isolated staging when
   │          OCI bucket IAM is not yet enabled)
   │
   └──────▶ Approved External Providers (Server-side only)
              Tavily · Google AI (Gemini) · DeepSeek · Groq/OpenAI · GitHub/HN/Wiki/OpenAlex
```

## 2. Key Architectural Decisions & Tradeoffs

| Decision | Choice | Rationale & Constraints |
| :--- | :--- | :--- |
| App & Worker Hosting | Next.js 16 `output: "standalone"` + separate Node worker on `oracle-vps` | Matches 956 MiB RAM constraint (~192M web + ~128M worker = 320M cap, within 473 MB free RAM + 2 GB swap). Eliminates Vercel timeout limits and browser-loop fragility. |
| Edge Tier | Cloudflare Tunnel + WAF/Cache rules (no OpenNext worker for DB calls) | `node-oracledb` requires standard Node TCP/TLS/mTLS wallet handling; keeping web+API on `oracle-vps` behind Cloudflare avoids edge driver incompatibility and keeps DB wallets off the edge. |
| Current Staging Exposure | Loopback `127.0.0.1:3100` (tunnel-ready config supplied) | Verified Cloudflare account has `0` DNS zones (`ZONES: []`) and `0` tunnels. Temporary quick tunnels are excluded for sensitive user data; staging binds strictly to loopback until a Cloudflare hostname is attached. |
| Database Driver | `node-oracledb` in **pure-JS Thin Mode** | Supports mTLS wallets (`walletLocation`, `configDir`, `walletPassword`) without bundling 100+ MB Oracle Instant Client inside Docker images. |
| Schema Isolation | `RM_SHADOWID_OWNER` (DDL) + `RM_SHADOWID_APP` (DML only, `0M` quota) | Enforces least privilege alongside application-layer `WHERE user_id = :userId` checks on every query and composite `(id, scan_id, user_id)` foreign keys. |
| Authentication | Self-contained `scrypt` + Oracle `auth_sessions` + `auth_tokens` | Replaces Supabase Auth with zero external paid IdP cost, revocable sessions, email verification tokens, password recovery, and safe legacy user migration (`requires_password_reset`). |
| Fonts & Build Determinism | Local CSS / `@fontsource` or system-safe font stack (no build-time `fonts.googleapis.com` fetch) | Ensures reproducible offline, sandbox, and Docker builds without external font-registry failures. |
| Testing Isolation | Typed `DataStore` & `StorageAdapter` interfaces with strict test-only memory/temp implementations | Enables deterministic CI and two-account security/worker-recovery tests without substituting a non-Oracle database in runtime environments. |

## 3. Data Isolation & Ownership Model

1. **Application Authorization:** Every repository method requires `userId` (except internal auth lookup by email/token hash and worker job execution scoped to the claimed job's `user_id`) and validates ownership before returning or mutating rows.
2. **Database Integrity:** Composite unique constraints `scan_owner_uk(id, user_id)`, `evidence_scope_uk(id, scan_id, user_id)`, and `finding_scope_uk(id, scan_id, user_id)` enforce same-user, same-scan referential integrity at the database layer.
3. **Transactions & Fencing:** Consent creation + scan creation + job enqueue execute atomically in one transaction. Worker stage updates require `WHERE id = :jobId AND status = 'running' AND lease_token = :leaseToken` and re-check active consent and non-deleted user state before committing.
