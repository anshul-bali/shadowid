# ShadowID — Performance & Resource Baseline Report

## 1. Environment & Methodology

- **Baseline Date:** 2026-12-13
- **Legacy Production Target:** `https://shadowid-xi.vercel.app` (Vercel + Supabase, tested from Windows client over HTTPS, `n = 5` requests per route).
- **Local Build Baseline:** `D:\shadow\shadowid` on Windows 11, Node `v24.19.0`, npm `12.2.0`.
- **Target Staging Host (`oracle-vps`):** `129.225.103.133`, OCI `VM.Standard.E2.1.Micro`, Ubuntu 22.04 `x86_64`, 2 vCPU, **956 MiB RAM + 2.0 GiB Swap**, 44.96 GB disk.

---

## 2. Baseline Measurements (Before Modernization)

### 2.1 Legacy Public Route Latency (`https://shadowid-xi.vercel.app`, `n = 5`)

| Route | HTTP Status | Payload (bytes) | p50 (ms) | p95 (ms) | Cache-Control | `x-vercel-cache` |
| :--- | :---: | :---: | :---: | :---: | :--- | :--- |
| `/` | 200 | 19,333 | 398.5 | 1,650.6 | `private, no-cache, no-store, max-age=0, must-revalidate` | `MISS` |
| `/demo` | 200 | 39,205 | 416.1 | 450.3 | `private, no-cache, no-store, max-age=0, must-revalidate` | `MISS` |
| `/sign-in` | 200 | 11,759 | 388.9 | 1,217.7 | `private, no-cache, no-store, max-age=0, must-revalidate` | `MISS` |
| `/api/health` | 404 | 11,008 | 370.9 | 386.1 | `private, no-cache, no-store, max-age=0, must-revalidate` | `MISS` |

**Key Observation:** Because `src/app/layout.tsx` calls `getSession()` (which accesses request cookies) on every page, even public pages `/` and `/demo` bypass edge/CDN caching (`x-vercel-cache: MISS`), resulting in ~400ms p50 and up to 1.65s p95 TTFB.

### 2.2 Local Build & Static Validation (`modernize/oracle-cloudflare` @ `777c98f`)

| Check | Outcome | Duration | Notes |
| :--- | :---: | :---: | :--- |
| `npm run lint` | PASS | ~3s | 0 errors |
| `npx next typegen` | PASS | ~2s | Types generated |
| `npx tsc --noEmit` | PASS | ~3s | 0 errors |
| `npm run build` (online) | PASS | 11s | Turbopack compile 3.8s, TS 2.9s, 14 pages |
| `npm run build` (offline/sandbox) | FAIL | — | Blocked fetching `Geist` / `Geist Mono` from `fonts.googleapis.com` |
| Automated unit/integration tests | NOT MEASURED | — | No test suite existed at baseline |

### 2.3 Target VPS Resource Baseline (`oracle-vps`)

| Metric | Baseline Value | Threshold Policy |
| :--- | :--- | :--- |
| Host Total / Available RAM | 956 MiB / ~473 MiB | `<70%` OK / `>=85%` HIGH / `>=95%` BLOCK |
| Host Swap | 2.0 GiB total / 1.7 GiB free | Emergency cushion only |
| Root Disk (`/`) | 44.96 GB total / 21.00 GB free (53.3% used) | `<70%` OK |
| Existing Containers | 1 (`rm-preview-api` on `127.0.0.1:18080`) | Do not disturb |
| `atp1` Quota / Pool Slots | `500 / 20,480 MB` (`2.4%`) · `4 / 30` sessions | Target <= 24/30 sessions, >= 25% storage headroom |

### 2.4 Unavailable Baselines (Honest Disclosure)
- **Authenticated API/DB Latency, Scan Stage Duration, & Provider Failure Rates on Legacy Vercel/Supabase:** Not measured because legacy production Supabase credentials/test accounts were not exercised against live user data or billable AI quotas during Phase A.
- **LCP (Lighthouse/Browser):** Not measured at baseline; will be measured against local/staging ShadowID 2.0 build in Phase H where headless browser or timing probes are available.

---

## 3. Target Staging Measurements (After Modernization)
*(To be populated in Phase H after staging deployment and verification.)*
