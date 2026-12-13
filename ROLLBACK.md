# ShadowID 2.0 — Rollback Runbook

## 1. Staging Container Rollback (Oracle VPS)
Stop and remove only the isolated `shadowid-staging` containers without touching `rm-preview-api` or persistent volumes:
```bash
cd /opt/shadowid-staging
docker compose -p shadowid-staging down
```
To roll back to a previous Git commit:
```bash
git checkout <previous-commit-sha>
docker compose -p shadowid-staging up -d --build
```

## 2. Database Migration Rollback
Roll back versioned Oracle migrations in reverse order as `RM_SHADOWID_OWNER` (disposable staging schema only):
```bash
node scripts/migrate-oracle.mjs --rollback 002
node scripts/migrate-oracle.mjs --rollback 001
```

## 3. Legacy Production Safety
- `main`, Vercel (`https://shadowid-xi.vercel.app`), and legacy Supabase remain completely untouched until explicit owner cutover approval.
- During any future production cutover, keep legacy Supabase read-only/intact for the rollback window so DNS/Cloudflare Tunnel can be reverted immediately if needed.
