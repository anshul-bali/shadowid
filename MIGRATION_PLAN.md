# ShadowID modernization — staging only

## Scope and status

- Existing production: Vercel + Supabase. Do not disconnect or delete either.
- Target: Next.js on a dedicated service on the existing Oracle VPS, Cloudflare edge, Oracle Database, private object storage, maintained identity provider and persistent worker.
- This branch includes a container, local-only Compose service, liveness endpoint, CI, preliminary security and reliability changes, and a draft Oracle schema. The application still uses Supabase and the browser-driven scan pipeline.
- The Oracle schema is NOT applied or integration-tested; its composite foreign keys are integrity controls, not a replacement for row-level authorization.
- Outbound direct profile fetches now use a restricted HTTPS host allowlist; unsupported profiles are not retrieved directly. Provider search results must remain uncertainty-labeled. Additional network egress restrictions are required before exposing the service publicly.

## Staging runbook

1. Inspect VPS CPU/RAM/disk, architecture, Docker and free ports without stopping other projects.
2. Obtain isolated staging Supabase credentials (not production). Copy .env.example to .env.staging and restrict its permissions. Configure public values before build; keep secrets runtime-only.
3. Run `docker compose --env-file .env.staging -p shadowid-staging up -d --build`. Default origin: 127.0.0.1:3100.
4. Verify `curl --fail http://127.0.0.1:3100/api/health` and all authenticated flows. Health is process liveness, not database readiness.
5. For restricted staging access, configure an existing Cloudflare Tunnel to the loopback origin with an appropriate staging hostname and access policy. If no domain is available, use local testing; quick tunnels are temporary and not for private production data. Never publicly cache authenticated pages, APIs, evidence or reports.
6. Roll back the isolated service with `docker compose --env-file .env.staging -p shadowid-staging down`. Do not touch other services or volumes.

## Oracle migration gates

1. Verify OCI capacity and actual database version, obtain an isolated schema and dedicated app account. Use TLS/mTLS with the supported Node Oracle driver; store wallets outside the repository.
2. Review and test oracle/001_schema_draft.sql in a disposable schema. Confirm JSON, foreign keys, indexes and delete semantics on the actual version. Use separate DDL and runtime privileges.
3. Implement a typed data access layer using bind variables, pooled connections and ownership predicates for EVERY operation, with cross-account tests and database-side defense in depth.
4. Replace Supabase Auth with a maintained identity provider or library; map existing UUIDs to verified identity subjects. Plan secure account recovery/migration, revoke old sessions and never expose passwords or hashes.
5. Replace storage with private OCI storage; authorize retrieval/deletion and validate contents. Plan object reconciliation and retention.
6. Implement persistent, bounded jobs with leases/fencing, cancellation, idempotent stage commits and authorization/consent checks. Do not add identity collection beyond the existing authorized use.
7. Back up source data using authorized access, migrate into isolated staging, validate counts, ownership, references and object checksums. Avoid production data in CI or demo.
8. Compare actual performance and test auth, access isolation, provider failures, scan recovery, reports and deletion. Do not claim improvement without measurements.
9. Cut over only after owner approval, with an explicit write freeze and reconciliation plan, rollback window and backup restore test. Keep old production available until verified.

## References

- https://nextjs.org/docs/app/guides/self-hosting
- https://developers.cloudflare.com/tunnel/get-started/
- https://node-oracledb.readthedocs.io/en/latest/user_guide/connection_handling.html
