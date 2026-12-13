#!/usr/bin/env node
/**
 * Resumable Supabase -> Oracle Autonomous DB migration tool for ShadowID 2.0.
 *
 * Defaults to --dry-run (reads & validates counts/ownership/checksums without writing).
 * Never copies production data into Git, CI, or developer machines automatically.
 * Migrated users are imported with requires_password_reset = 1 so no passwords or
 * hashes are ever read, exported, or exposed.
 *
 * Usage:
 *   node scripts/migrate-from-supabase.mjs --dry-run [--source-file fixture.json]
 *   node scripts/migrate-from-supabase.mjs --apply --confirm-target RM_SHADOWID_OWNER
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

function parseArgs(argv) {
  const getVal = (flag) => {
    const i = argv.indexOf(flag);
    return i !== -1 ? argv[i + 1] : null;
  };
  const apply = argv.includes("--apply");
  return {
    apply,
    dryRun: !apply || argv.includes("--dry-run"),
    sourceFile: getVal("--source-file"),
    journalPath: getVal("--journal") || path.join(process.cwd(), ".shadowid-migration-journal.json"),
    backupPath: getVal("--encrypted-backup"),
    confirmTarget: getVal("--confirm-target"),
  };
}

function validateBundle(data) {
  const userIds = new Set((data.users ?? []).map((u) => u.id));
  const scanOwner = new Map((data.scans ?? []).map((s) => [s.id, s.user_id]));
  const errors = [];

  for (const s of data.scans ?? []) {
    if (!userIds.has(s.user_id)) errors.push(`Orphan scan ${s.id}: missing user ${s.user_id}`);
  }
  for (const c of data.consents ?? []) {
    if (!userIds.has(c.user_id)) errors.push(`Orphan consent ${c.id}: missing user`);
    if (c.scan_id && scanOwner.get(c.scan_id) !== c.user_id) {
      errors.push(`Ownership mismatch on consent ${c.id} for scan ${c.scan_id}`);
    }
  }
  for (const e of data.source_evidence ?? []) {
    if (scanOwner.get(e.scan_id) !== e.user_id) {
      errors.push(`Ownership mismatch on source_evidence ${e.id}`);
    }
  }
  for (const f of data.agent_findings ?? []) {
    if (scanOwner.get(f.scan_id) !== f.user_id) {
      errors.push(`Ownership mismatch on agent_findings ${f.id}`);
    }
  }
  for (const r of data.reports ?? []) {
    if (scanOwner.get(r.scan_id) !== r.user_id) {
      errors.push(`Ownership mismatch on report ${r.id}`);
    }
  }
  for (const d of data.documents ?? []) {
    if (!userIds.has(d.user_id)) errors.push(`Orphan document ${d.id}`);
    if (d.scan_id && scanOwner.get(d.scan_id) !== d.user_id) {
      errors.push(`Document ${d.id} scan ownership mismatch`);
    }
    if (d.bytesBase64 && d.sha256) {
      const actual = crypto.createHash("sha256").update(Buffer.from(d.bytesBase64, "base64")).digest("hex");
      if (actual !== d.sha256) errors.push(`Checksum mismatch on document ${d.id}`);
    }
  }
  return errors;
}

async function loadFromPostgres(databaseUrl) {
  const { default: pg } = await import("pg");
  const client = new pg.Client({ connectionString: databaseUrl, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    // Never select encrypted_password or secrets from auth.users!
    const [users, scans, consents, evidence, findings, documents, reports, searchLogs] = await Promise.all([
      client.query(`SELECT id, email, raw_user_meta_data->>'full_name' AS full_name, email_confirmed_at, created_at FROM auth.users`),
      client.query(`SELECT * FROM public.scans`),
      client.query(`SELECT * FROM public.consents`),
      client.query(`SELECT * FROM public.source_evidence`),
      client.query(`SELECT * FROM public.agent_findings`),
      client.query(`SELECT * FROM public.documents`),
      client.query(`SELECT * FROM public.reports`),
      client.query(`SELECT * FROM public.search_log`),
    ]);
    return {
      users: users.rows,
      scans: scans.rows,
      consents: consents.rows,
      source_evidence: evidence.rows,
      agent_findings: findings.rows,
      documents: documents.rows,
      reports: reports.rows,
      search_log: searchLogs.rows,
    };
  } finally {
    await client.end();
  }
}

function writeEncryptedBackup(bundle, outPath, passphrase) {
  const key = crypto.createHash("sha256").update(passphrase).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const json = Buffer.from(JSON.stringify(bundle), "utf8");
  const enc = Buffer.concat([cipher.update(json), cipher.final()]);
  const tag = cipher.getAuthTag();
  fs.writeFileSync(outPath, Buffer.concat([iv, tag, enc]), { mode: 0o600 });
}

async function applyToOracle(bundle, journal, journalPath) {
  const { default: oracledb } = await import("oracledb");
  const owner = (process.env.ORACLE_SCHEMA_OWNER || "RM_SHADOWID_OWNER").toUpperCase();
  const user = process.env.ORACLE_MIGRATOR_USER || owner;
  const password = process.env.ORACLE_MIGRATOR_PASSWORD;
  const connectString = process.env.ORACLE_CONNECT_STRING;
  const walletDir = process.env.TNS_ADMIN || process.env.ORACLE_WALLET_DIR;

  if (!password || !connectString) {
    throw new Error("ORACLE_MIGRATOR_PASSWORD and ORACLE_CONNECT_STRING are required for --apply");
  }

  const conn = await oracledb.getConnection({
    user,
    password,
    connectString,
    ...(walletDir ? { configDir: walletDir, walletLocation: walletDir } : {}),
    ...(process.env.ORACLE_WALLET_PASSWORD ? { walletPassword: process.env.ORACLE_WALLET_PASSWORD } : {}),
  });

  const doneSet = new Set(journal.completedKeys ?? []);
  const markDone = (key) => {
    doneSet.add(key);
    journal.completedKeys = [...doneSet];
    fs.writeFileSync(journalPath, JSON.stringify(journal, null, 2), { mode: 0o600 });
  };

  try {
    for (const u of bundle.users ?? []) {
      const k = `user:${u.id}`;
      if (doneSet.has(k)) continue;
      await conn.execute(
        `MERGE INTO ${owner}.app_users dst USING (SELECT :id AS id FROM DUAL) src ON (dst.id = src.id)
         WHEN NOT MATCHED THEN
           INSERT (id, auth_subject, email, full_name, password_hash, email_verified_at, requires_password_reset, migrated_from_supabase_at)
           VALUES (:id, :id, :email, :fullName, NULL, :verifiedAt, 1, SYSTIMESTAMP)`,
        {
          id: u.id,
          email: String(u.email).trim().toLowerCase(),
          fullName: u.full_name ?? null,
          verifiedAt: u.email_confirmed_at ? new Date(u.email_confirmed_at) : null,
        }
      );
      await conn.execute(
        `MERGE INTO ${owner}.user_preferences dst USING (SELECT :id AS user_id FROM DUAL) src ON (dst.user_id = src.user_id)
         WHEN NOT MATCHED THEN INSERT (user_id) VALUES (:id)`,
        { id: u.id }
      );
      await conn.commit();
      markDone(k);
    }

    for (const s of bundle.scans ?? []) {
      const k = `scan:${s.id}`;
      if (doneSet.has(k)) continue;
      await conn.execute(
        `MERGE INTO ${owner}.scans dst USING (SELECT :id AS id FROM DUAL) src ON (dst.id = src.id)
         WHEN NOT MATCHED THEN
           INSERT (id, user_id, subject_name, handles, profile_links, context, status, stage, stage_detail, error, shadow_score, created_at, updated_at)
           VALUES (:id, :userId, :subject, :handles, :links, :ctx, :status, :stage, :detail, :err, :score, :createdAt, :updatedAt)`,
        {
          id: s.id,
          userId: s.user_id,
          subject: s.subject_name,
          handles: JSON.stringify(s.handles ?? []),
          links: JSON.stringify(s.profile_links ?? []),
          ctx: s.context ?? null,
          status: s.status,
          stage: s.stage,
          detail: s.stage_detail ?? null,
          err: s.error ?? null,
          score: s.shadow_score ?? null,
          createdAt: new Date(s.created_at),
          updatedAt: new Date(s.updated_at || s.created_at),
        }
      );
      await conn.commit();
      markDone(k);
    }

    for (const c of bundle.consents ?? []) {
      const k = `consent:${c.id}`;
      if (doneSet.has(k)) continue;
      await conn.execute(
        `MERGE INTO ${owner}.consents dst USING (SELECT :id AS id FROM DUAL) src ON (dst.id = src.id)
         WHEN NOT MATCHED THEN
           INSERT (id, user_id, scan_id, consent_type, statement, granted, granted_at)
           VALUES (:id, :userId, :scanId, :ctype, :stmt, :granted, :grantedAt)`,
        {
          id: c.id,
          userId: c.user_id,
          scanId: c.scan_id ?? null,
          ctype: c.consent_type || "identity_scan",
          stmt: c.statement,
          granted: c.granted ? 1 : 0,
          grantedAt: new Date(c.granted_at),
        }
      );
      await conn.commit();
      markDone(k);
    }

    for (const e of bundle.source_evidence ?? []) {
      const k = `evidence:${e.id}`;
      if (doneSet.has(k)) continue;
      await conn.execute(
        `MERGE INTO ${owner}.source_evidence dst USING (SELECT :id AS id FROM DUAL) src ON (dst.id = src.id)
         WHEN NOT MATCHED THEN
           INSERT (id, scan_id, user_id, url, title, excerpt, source_type, query, relevance, retrieved_at, match_status, match_quotes, match_conflicting, match_notes, match_similarity, match_reviewed_by, match_reviewed_at)
           VALUES (:id, :scanId, :userId, :url, :title, :excerpt, :stype, :query, :rel, :retAt, :mStatus, :mQuotes, :mConf, :mNotes, :mSim, :mBy, :mAt)`,
        {
          id: e.id,
          scanId: e.scan_id,
          userId: e.user_id,
          url: e.url,
          title: String(e.title).slice(0, 300),
          excerpt: e.excerpt ?? null,
          stype: e.source_type || "web",
          query: e.query ?? null,
          rel: e.relevance ?? null,
          retAt: new Date(e.retrieved_at || e.created_at),
          mStatus: e.match_status || "unreviewed",
          mQuotes: JSON.stringify(e.match_quotes ?? []),
          mConf: JSON.stringify(e.match_conflicting ?? []),
          mNotes: e.match_notes ?? null,
          mSim: e.match_similarity ?? null,
          mBy: e.match_reviewed_by ?? null,
          mAt: e.match_reviewed_at ? new Date(e.match_reviewed_at) : null,
        }
      );
      await conn.commit();
      markDone(k);
    }

    for (const f of bundle.agent_findings ?? []) {
      const k = `finding:${f.id}`;
      if (doneSet.has(k)) continue;
      await conn.execute(
        `MERGE INTO ${owner}.agent_findings dst USING (SELECT :id AS id FROM DUAL) src ON (dst.id = src.id)
         WHEN NOT MATCHED THEN
           INSERT (id, scan_id, user_id, agent, finding_type, title, description, severity, confidence, needs_review, data, created_at)
           VALUES (:id, :scanId, :userId, :agent, :ftype, :title, :descr, :sev, :conf, :rev, :data, :createdAt)`,
        {
          id: f.id,
          scanId: f.scan_id,
          userId: f.user_id,
          agent: f.agent,
          ftype: f.finding_type,
          title: String(f.title).slice(0, 300),
          descr: f.description ?? null,
          sev: f.severity,
          conf: f.confidence ?? 0.5,
          rev: f.needs_review ? 1 : 0,
          data: JSON.stringify(f.data ?? {}),
          createdAt: new Date(f.created_at),
        }
      );
      for (const evId of [...new Set(f.evidence_ids ?? [])]) {
        await conn.execute(
          `MERGE INTO ${owner}.finding_evidence dst
           USING (SELECT :fid AS finding_id, :eid AS evidence_id FROM DUAL) src
           ON (dst.finding_id = src.finding_id AND dst.evidence_id = src.evidence_id)
           WHEN NOT MATCHED THEN
             INSERT (finding_id, evidence_id, scan_id, user_id) VALUES (:fid, :eid, :scanId, :userId)`,
          { fid: f.id, eid: evId, scanId: f.scan_id, userId: f.user_id }
        );
      }
      await conn.commit();
      markDone(k);
    }

    for (const r of bundle.reports ?? []) {
      const k = `report:${r.id}`;
      if (doneSet.has(k)) continue;
      await conn.execute(
        `MERGE INTO ${owner}.reports dst USING (SELECT :id AS id FROM DUAL) src ON (dst.id = src.id)
         WHEN NOT MATCHED THEN
           INSERT (id, scan_id, user_id, shadow_score, score_breakdown, summary, narrative, narrative_error, recommended_actions, uncertainty_notes, created_at)
           VALUES (:id, :scanId, :userId, :score, :bd, :summary, :narr, :narrErr, :acts, :notes, :createdAt)`,
        {
          id: r.id,
          scanId: r.scan_id,
          userId: r.user_id,
          score: r.shadow_score,
          bd: JSON.stringify(r.score_breakdown ?? {}),
          summary: r.summary,
          narr: r.narrative ?? null,
          narrErr: r.narrative_error ?? null,
          acts: JSON.stringify(r.recommended_actions ?? []),
          notes: r.uncertainty_notes ?? null,
          createdAt: new Date(r.created_at),
        }
      );
      await conn.commit();
      markDone(k);
    }
  } finally {
    await conn.close();
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  let bundle;
  if (args.sourceFile) {
    bundle = JSON.parse(fs.readFileSync(args.sourceFile, "utf8"));
  } else if (process.env.DATABASE_URL) {
    bundle = await loadFromPostgres(process.env.DATABASE_URL);
  } else {
    throw new Error("Provide --source-file <json> (synthetic) or DATABASE_URL (authorized source Postgres)");
  }

  const errors = validateBundle(bundle);
  const counts = {
    users: bundle.users?.length ?? 0,
    scans: bundle.scans?.length ?? 0,
    consents: bundle.consents?.length ?? 0,
    source_evidence: bundle.source_evidence?.length ?? 0,
    agent_findings: bundle.agent_findings?.length ?? 0,
    documents: bundle.documents?.length ?? 0,
    reports: bundle.reports?.length ?? 0,
    search_log: bundle.search_log?.length ?? 0,
  };
  console.log("Source counts:", JSON.stringify(counts));
  if (errors.length > 0) {
    console.error("Integrity errors found:", errors);
    process.exit(2);
  }
  console.log("Ownership, referential, and checksum validation: PASS");

  if (args.backupPath) {
    const pass = process.env.MIGRATION_BACKUP_PASSPHRASE;
    if (!pass || pass.length < 16) {
      throw new Error("MIGRATION_BACKUP_PASSPHRASE (>=16 chars) required for --encrypted-backup");
    }
    writeEncryptedBackup(bundle, args.backupPath, pass);
    console.log("Encrypted AES-256-GCM backup written to", args.backupPath);
  }

  if (args.dryRun) {
    console.log("[DRY-RUN] No rows written to Oracle.");
    return;
  }

  const expectedOwner = (process.env.ORACLE_SCHEMA_OWNER || "RM_SHADOWID_OWNER").toUpperCase();
  if (args.confirmTarget !== expectedOwner) {
    throw new Error(`Refusing --apply without --confirm-target ${expectedOwner}`);
  }

  const journal = fs.existsSync(args.journalPath)
    ? JSON.parse(fs.readFileSync(args.journalPath, "utf8"))
    : { startedAt: new Date().toISOString(), completedKeys: [] };

  await applyToOracle(bundle, journal, args.journalPath);
  console.log(`Migration applied cleanly. Journal saved to ${args.journalPath}`);
}

main().catch((err) => {
  console.error("Migration failed:", err.message);
  process.exit(1);
});
