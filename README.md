# ShadowID 2.0

Consent-gated, evidence-first personal privacy and identity-exposure review platform. ShadowID searches **public** web sources for an identity you own (or are authorized to represent), links every finding to saved evidence, tracks exposure changes across scans, and keeps uncertain matches flagged for human review.

**Legacy Production (fallback until cutover):** https://shadowid-xi.vercel.app  
**Modernization Branch:** `modernize/oracle-cloudflare`

> **Cloudflare rollout status:** The modernized app is running as private staging on the Oracle VPS. Public Cloudflare ingress is prepared in the optional `cloudflare` Compose profile, but is not live yet: an active Cloudflare DNS zone, a remotely-managed Tunnel token, and successful Oracle + storage readiness (`GET /api/ready` → `200`) are required. Do not treat the legacy Vercel URL as the ShadowID 2.0 deployment.

---

## Key Capabilities

1. **Verified Consent & Authority:** Email verification is required before live scans or document uploads. Every scan records explicit authority basis and persisted consent atomically with the queued job.
2. **Persistent Background Worker:** Scans run in a dedicated Oracle-backed worker (`src/worker/index.ts`) with atomic `FOR UPDATE SKIP LOCKED` claims, lease heartbeats, fencing tokens, cancellation, and checkpointed retries.
3. **Three Focused Agents + Deterministic Score:** Research, Match, and Report agents treat retrieved web pages as untrusted data (`<untrusted_evidence_json>`), verify verbatim matching quotes before confirming pages, and feed a deterministic server-side **Experimental Shadow Score** (`src/lib/score.ts`).
4. **Exposure History & Remediation Center:** Compare completed scans over time (`/history`) and track hardening tasks with editable manual removal templates (`/remediation`).
5. **Local-First Document Privacy Checker:** Inspect images and PDFs locally in-browser for EXIF markers and PII patterns before optional private encrypted storage and AI analysis (`/documents`).
6. **Full Privacy Lifecycle:** Revocable sessions, consent withdrawal (which cancels/fences active jobs), minimized or full JSON/printable report exports, and permanent account deletion (`/settings`).

---

## Stack

- **Web/API:** Next.js 16 (App Router, `output: "standalone"`), TypeScript, Tailwind CSS v4, local `geist` fonts
- **Worker:** Standalone Node.js worker (`dist-worker/worker/index.js`)
- **Database:** Oracle Autonomous AI Transaction Processing (`node-oracledb` thin mode + mTLS wallet, least-privilege `RM_SHADOWID_APP`)
- **Storage:** Private OCI Object Storage (or AES-256-GCM encrypted local volume fallback)
- **AI / Search:** Google AI (Gemini), DeepSeek, Groq/OpenAI-compatible fallback chain with circuit breakers, Tavily + SSRF-guarded OSINT (GitHub, Wikipedia, HN, OpenAlex)
- **Edge & Hosting:** Cloudflare Tunnel + WAF/Cache rules in front of isolated Docker containers on Oracle Cloud VPS (`127.0.0.1:3100`)

---

## Local Development & Testing

```bash
npm ci
cp .env.example .env.local   # fill in Oracle & provider credentials
npm test                     # Vitest unit, security, isolation & worker recovery tests
npm run lint
npx next typegen
npx tsc --noEmit
npm run build
npm run build:worker
```

Validate Oracle migrations (`--dry-run` default):
```bash
node scripts/migrate-oracle.mjs --dry-run
```

See [DEPLOYMENT.md](DEPLOYMENT.md), [ROLLBACK.md](ROLLBACK.md), [SECURITY.md](SECURITY.md), [ARCHITECTURE.md](ARCHITECTURE.md), and [TASKS.md](TASKS.md) for operations, security gates, and current status.

---

## Disclaimer

Experimental privacy review tool. Findings are evidence for human review, never confirmed accusations. Document checks describe observable consistency/metadata observations only — never whether a document is authentic or fraudulent.
