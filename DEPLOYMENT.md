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
docker compose -p shadowid-staging up -d --build
docker compose -p shadowid-staging ps
curl --fail http://127.0.0.1:3100/api/health
curl -i http://127.0.0.1:3100/api/ready
```

Check container memory usage against the 956 MiB VPS budget:
```bash
docker stats --no-stream shadowid-web shadowid-worker
```

---

## 4. Cloudflare Tunnel Setup (When a DNS Zone Is Attached)

1. Authenticate `cloudflared tunnel login` on `oracle-vps` and create a tunnel:
   ```bash
   cloudflared tunnel create shadowid-staging
   cloudflared tunnel route dns shadowid-staging staging-shadowid.<your-domain>
   ```
2. Install `cloudflare/tunnel-ingress.yml` with your tunnel UUID and hostname, apply `cloudflare/cache-and-waf-rules.md`, and start `cloudflared`.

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
