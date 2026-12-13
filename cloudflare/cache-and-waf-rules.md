# Cloudflare Free Tier — Cache & WAF Rules for ShadowID 2.0

## 1. Cache Rules (Prevent Private Data Leakage)
1. **Bypass Cache on Private Routes & Cookies (Priority 1):**
   - Expression: `(http.request.uri.path matches "^/(api|dashboard|scan|reports|history|remediation|documents|settings|status|verify-email|reset-password)") or (http.cookie contains "shadowid_session")`
   - Cache eligibility: **Bypass cache**
2. **Cache Public Static Assets & Static Pages (Priority 2):**
   - Expression: `(http.request.uri.path in {"/" "/demo"} or starts_with(http.request.uri.path, "/_next/static/")) and not (http.cookie contains "shadowid_session")`
   - Cache eligibility: **Eligible for cache** (respect origin `Cache-Control` / Edge TTL 1 hour for `_next/static`).

## 2. WAF Custom Rules (Free Tier: up to 5 rules)
1. **Auth & Scan Rate Limiting (Free Tier Rate Limiting Rule):**
   - Path: `/api/auth/` or `/api/scans` (`POST`) -> 10 requests / 10 seconds per IP -> **Block / Managed Challenge**.
2. **Block Trace/Track & Suspicious Scanner Probes:**
   - Expression: `http.request.method in {"TRACE" "TRACK"}` -> **Block**.
3. **Optional Cloudflare Access (Recommended for Staging):**
   - Gate `staging-shadowid.<domain>` behind Cloudflare Zero Trust Access (email OTP allowlist) before opening to testers.
