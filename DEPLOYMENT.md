# ShadowID 2.0 — Deployment, Operations & Cost Guide

## 1. Architecture Summary
- **Web (`shadowid-web`):** Next.js 16 standalone (`127.0.0.1:3100 -> 3000`), UID `10001`, `read_only: true`, `192 MiB` RAM cap.
- **Worker (`shadowid-worker`):** Persistent scan queue worker, UID `10001`, `read_only: true`, `128 MiB` RAM cap.
- **Database:** Oracle Autonomous AI Transaction Processing (`atp1`) over mTLS (`/opt/infra/secrets/wallets/atp1`).
- **Storage:** Private OCI Object Storage bucket (`shadowid-documents`) or AES-256-GCM encrypted Docker volume (`shadowid_private_storage`).
- **Edge:** Cloudflare Zero Trust Tunnel + WAF/Cache rules (no public app/DB ports open on `oracle-vps`).

---

## 2. One-Time Oracle Autonomous DB Provisioning (Requires `ADMIN`)

1. Copy `.env.example` to `.env.staging` (`chmod 600 .env.staging`) and generate strong distinct passwords for `ORACLE_MIGRATOR_PASSWORD`, `ORACLE_RUNTIME_PASSWORD`, and `DOCUMENT_ENCRYPTION_KEY`.
2. Execute `oracle/000_provision_shadowid.sql` (substituting `{{MIGRATOR_PASSWORD}}` and `{{RUNTIME_PASSWORD}}`) as `ADMIN` via `/opt/infra/scripts/oracle-sql.py` on `oracle-vps`:
   ```bash
   ORACLE_CONNECT_STRING=db1_tp ORACLE_USER=ADMIN /opt/infra/scripts/oracle-sql.py /tmp/000_provision_shadowid.sql
   ```
3. Apply versioned migrations as `RM_SHADOWID_OWNER`:
   ```bash
   node scripts/migrate-oracle.mjs --dry-run
   node scripts/migrate-oracle.mjs --apply
   node scripts/migrate-oracle.mjs --status
   ```

---

## 3. Isolated Staging Deployment on `oracle-vps`

```bash
# On oracle-vps in /opt/shadowid-staging
cp .env.example .env.staging   # configure real staging values; never commit this file
chmod 600 .env.staging
docker compose --env-file .env.staging -p shadowid-staging up -d --build
docker compose --env-file .env.staging -p shadowid-staging ps
curl --fail http://127.0.0.1:3100/api/health
curl -i http://127.0.0.1:3100/api/ready  # must return 200 before public ingress
```

Check container memory usage against the 956 MiB VPS budget:
```bash
docker stats --no-stream shadowid-web shadowid-worker
```

---

## 4. Cloudflare Tunnel Setup (Required for the public Cloudflare URL)

A stable public hostname requires a domain/zone active in the same Cloudflare account. The repository's current account audit reported `ZONES: []` and `TUNNELS: []`; attach the domain and create the tunnel before this step can complete.

1. Add your domain to Cloudflare and update its nameservers at your registrar. Wait until the zone is Active.
2. In Cloudflare Dashboard, open **Networks → Tunnels → Create tunnel**. Choose the Docker connector and create a remotely-managed tunnel named `shadowid-shadowid` (or another unique name).
3. Under **Published application routes**, create the hostname you want (for example, `shadowid.example.com`) and set the service URL to **`http://shadowid-web:3000`**. This hostname resolves inside the private `net_shadowid` Docker network. Do not route to the public VPS IP or expose port 3100.
4. Copy the tunnel token once. On `oracle-vps`, add it to `.env.staging` as `CLOUDFLARE_TUNNEL_TOKEN=<token>`. Keep this file outside Git, set `chmod 600 .env.staging`, and never paste the token into a GitHub issue, commit, or chat.
5. Confirm Oracle migrations have been applied and the local readiness endpoint returns **HTTP 200**. The web container health check now uses `/api/ready`; the Cloudflare service is gated on that health check. A `503` means do not expose the app yet: fix database migrations/credentials or storage readiness first.
6. Run the readiness-gated deployment script:
   ```bash
   bash scripts/deploy-cloudflare.sh .env.staging
   ```
   The script starts the private web/worker first, waits up to three minutes for database + storage readiness, and starts the optional Cloudflare connector only after readiness succeeds.
7. Verify the tunnel reports **Healthy** in Cloudflare. From an external network, test:
   ```bash
   curl -I https://shadowid.example.com/
   curl -i https://shadowid.example.com/api/health
   curl -i https://shadowid.example.com/api/ready
   ```
   Confirm `/api/ready` returns HTTP 200, authenticated routes remain private/no-store, and the full sign-up → verify email → sign-in → consent → scan → report → deletion flow works.

The Compose connector is optional and is started only with the `cloudflare` profile. To start/stop it manually:
```bash
docker compose --env-file .env.staging --profile cloudflare up -d
docker compose --env-file .env.staging stop shadowid-cloudflared
```

For a temporary, non-production preview without a Cloudflare zone, run `cloudflared tunnel --url http://127.0.0.1:3100` on the VPS. It returns a random `trycloudflare.com` URL that changes and exists only while the process runs; do not use it as the permanent production hostname.

`cloudflare/tunnel-ingress.yml` is the alternative for a host-installed, locally-managed tunnel. Do not run both tunnel methods for the same hostname.

---

## 5. Backup & Restore Runbook

- **Database Schema & Staging Config Backup:** Use `/opt/infra/scripts/backup-all.sh` (or `oracledb`/OCI Data Pump export encrypted with `age`), keeping 14 rotating encrypted archives outside Git.
- **Document Volume Backup:** Snapshot `shadowid_private_storage` encrypted with `age` alongside DB exports so DB metadata and encrypted document objects stay synchronized.
- **Restore Drill:** Restore into a disposable schema (`node scripts/migrate-oracle.mjs --apply`), restore encrypted storage files, verify row counts and `/api/ready` -> `200`.

---

## 6. Estimated Monthly Cost (Verified Always Free + Usage-Based)

| Resource | Tier / Quota | Est. Monthly Cost |
| :--- | :--- | :---: |
| OCI `VM.Standard.E2.1.Micro` (`oracle-vps`) | Always Free (2 Micro VMs max; 1 used) | **$0.00** |
| Oracle Autonomous ATP (`atp1`) | Always Free (20 GB fixed, 30 sessions max; 500 MB / 4 pool slots for ShadowID) | **$0.00** |
| OCI Object Storage (when IAM enabled) | Always Free (20 GB storage, 50,000 req/mo) | **$0.00** |
| Cloudflare Tunnel, Universal SSL, 5 WAF rules | Cloudflare Free | **$0.00** |
| Google AI / DeepSeek / Groq / Tavily / Resend | Usage-based / Free-tier quotas | **$0–$10** (usage-dependent) |
