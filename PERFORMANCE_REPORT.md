# ShadowID — Performance & Resource Baseline vs. Staging Report

## 1. Environment & Methodology

- **Baseline Target:** Legacy production `https://shadowid-xi.vercel.app` (Vercel + Supabase, measured over HTTPS from Windows client, `n = 5` requests per route).
- **Modernized Staging Target:** `http://127.0.0.1:3100` (`shadowid-web` + `shadowid-worker` Docker containers on `oracle-vps`, `129.225.103.133`, OCI `VM.Standard.E2.1.Micro`, 2 vCPU, 956 MiB RAM + 2.0 GiB Swap, measured over loopback on the VPS, `n = 10` requests per route).
- **Important Caveat:** Legacy measurements include public WAN/TLS roundtrip latency (`~350ms` baseline network/SSR), whereas staging measurements were taken over VPS loopback (`127.0.0.1:3100`) because no Cloudflare DNS zone is attached yet. Both sets are reported honestly with their exact test conditions.

---

## 2. Baseline Measurements (Phase A — Before Modernization)

### 2.1 Legacy Public Route Latency (`https://shadowid-xi.vercel.app`, `n = 5`)

| Route | HTTP Status | Payload (bytes) | p50 (ms) | p95 (ms) | Cache-Control | `x-vercel-cache` |
| :--- | :---: | :---: | :---: | :---: | :--- | :--- |
| `/` | 200 | 19,333 | 398.5 | 1,650.6 | `private, no-cache, no-store, max-age=0, must-revalidate` | `MISS` |
| `/demo` | 200 | 39,205 | 416.1 | 450.3 | `private, no-cache, no-store, max-age=0, must-revalidate` | `MISS` |
| `/sign-in` | 200 | 11,759 | 388.9 | 1,217.7 | `private, no-cache, no-store, max-age=0, must-revalidate` | `MISS` |
| `/api/health` | 404 | 11,008 | 370.9 | 386.1 | `private, no-cache, no-store, max-age=0, must-revalidate` | `MISS` |

---

## 3. Modernized Staging Measurements (Phase H — After Modernization)

### 3.1 Staging Loopback Latency (`http://127.0.0.1:3100` on `oracle-vps`, `n = 10`)

| Route | HTTP Status | Payload (bytes) | p50 (ms) | p95 (ms) | Cache / Prerender Status |
| :--- | :---: | :---: | :---: | :---: | :--- |
| `/` | 200 | 18,474 | 17.5 | 64.9 | `x-nextjs-cache: HIT`, `x-nextjs-prerender: 1`, `s-maxage=31536000` |
| `/demo` | 200 | 38,461 | 4.0 | 64.6 | `○ (Static)` prerendered |
| `/sign-in` | 200 | 10,703 | 6.1 | 69.0 | `○ (Static)` prerendered |
| `/api/health` | 200 | 15 | 4.6 | 62.3 | `Cache-Control: no-store` |
| `/api/scans` (unauth) | 401 | 29 | 4.0 | 58.8 | `Cache-Control: private, no-store, max-age=0, must-revalidate` |

**Key Structural Improvement:** Removing `getSession()` from `RootLayout` converted `/`, `/demo`, `/sign-in`, `/sign-up`, `/scan/new`, `/verify-email`, `/forgot-password`, and `/reset-password` into statically prerendered routes (`x-nextjs-prerender: 1`), eliminating per-request DB session lookups on public pages and enabling Cloudflare CDN edge caching when a domain is attached.

### 3.2 Client Bundle & Build Metrics (`next build`, Turbopack)
- **Static client assets (`.next/static`):** 29 files, **876.5 KB total** (largest chunk: `223.8 KB`).
- **Build reliability:** Offline/sandbox `next build` now succeeds (`0` external Google Fonts network calls; uses bundled `geist` font package).

### 3.3 VPS Container Footprint (`oracle-vps`, `docker stats --no-stream`)

| Container | Status | Memory Used / Limit | % of Limit | CPU % |
| :--- | :--- | :--- | :---: | :---: |
| `shadowid-web` | Up (healthy) | **60.01 MiB** / 192 MiB | 31.26% | 0.00% |
| `shadowid-worker` | Up | **91.55 MiB** / 128 MiB | 71.52% | 0.00% |
| `rm-preview-api` (unrelated) | Up 4 days | 3.07 MiB / 956.4 MiB | 0.32% | 0.01% |

- **Host Available RAM:** 387 MB available out of 956 MiB (+ 1,743 MB free swap) with both ShadowID containers running.

---

## 4. Unmeasured Items (Honest Disclosure)
- **Live Oracle ATP Query Latency, End-to-End Live Scan Stage Duration, & External AI/Tavily Provider Latency in Staging:** Not measured against `atp1` because `RM_SHADOWID_OWNER` / `RM_SHADOWID_APP` provisioning requires the `ADMIN` password (or OCI IAM policy), and live billable provider keys were not placed on staging.
- **Authenticated TTFB / LCP over Cloudflare Edge:** Not measured over public HTTPS because `ZONES: []` (no Cloudflare DNS zone is registered on the account yet).
