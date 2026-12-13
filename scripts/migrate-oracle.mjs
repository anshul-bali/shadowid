#!/usr/bin/env node
/**
 * Versioned Oracle Database migration runner for ShadowID 2.0.
 * Uses pure-JS node-oracledb thin mode with mTLS wallet support.
 *
 * Usage:
 *   node scripts/migrate-oracle.mjs --dry-run          (default: validates SQL & shows plan)
 *   node scripts/migrate-oracle.mjs --apply            (applies pending migrations as RM_SHADOWID_OWNER)
 *   node scripts/migrate-oracle.mjs --status           (lists applied vs pending migrations)
 *   node scripts/migrate-oracle.mjs --rollback 002     (runs oracle/rollback/002_rollback.sql)
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDir = path.join(root, "oracle", "migrations");
const rollbackDir = path.join(root, "oracle", "rollback");

function splitStatements(sql) {
  const cleaned = sql
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");
  return cleaned
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

function loadMigrations() {
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  return files.map((file) => {
    const fullPath = path.join(migrationsDir, file);
    const sql = fs.readFileSync(fullPath, "utf8");
    const version = file.replace(/\.sql$/, "");
    const checksum = crypto.createHash("sha256").update(sql).digest("hex");
    const statements = splitStatements(sql);
    return { version, file, fullPath, sql, checksum, statements };
  });
}

function parseArgs(argv) {
  const flags = new Set(argv.filter((a) => a.startsWith("--")));
  const rollbackIdx = argv.indexOf("--rollback");
  return {
    apply: flags.has("--apply"),
    status: flags.has("--status"),
    dryRun: flags.has("--dry-run") || (!flags.has("--apply") && !flags.has("--status") && rollbackIdx === -1),
    rollbackTarget: rollbackIdx !== -1 ? argv[rollbackIdx + 1] : null,
  };
}

async function connectOracle() {
  const { default: oracledb } = await import("oracledb");
  const user = process.env.ORACLE_MIGRATOR_USER || process.env.ORACLE_SCHEMA_OWNER || "RM_SHADOWID_OWNER";
  const password = process.env.ORACLE_MIGRATOR_PASSWORD;
  const connectString = process.env.ORACLE_CONNECT_STRING;
  const walletDir = process.env.TNS_ADMIN || process.env.ORACLE_WALLET_DIR;
  const walletPassword = process.env.ORACLE_WALLET_PASSWORD;

  if (!password || !connectString) {
    throw new Error("ORACLE_MIGRATOR_PASSWORD and ORACLE_CONNECT_STRING are required to connect.");
  }

  return oracledb.getConnection({
    user,
    password,
    connectString,
    ...(walletDir ? { configDir: walletDir, walletLocation: walletDir } : {}),
    ...(walletPassword ? { walletPassword } : {}),
  });
}

async function getAppliedVersions(conn) {
  try {
    const res = await conn.execute(
      `SELECT version, checksum, applied_at FROM schema_migrations ORDER BY version`
    );
    const map = new Map();
    for (const row of res.rows ?? []) {
      map.set(row[0], { checksum: row[1], appliedAt: row[2] });
    }
    return map;
  } catch (err) {
    // ORA-00942: table or view does not exist (fresh schema before 001)
    if (String(err?.message ?? "").includes("ORA-00942")) {
      return new Map();
    }
    throw err;
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const migrations = loadMigrations();

  if (migrations.length === 0) {
    throw new Error("No migrations found in oracle/migrations");
  }

  if (args.dryRun && !args.apply && !args.status && !args.rollbackTarget) {
    console.log("[DRY-RUN] Validated migration files (no database changes executed):");
    for (const m of migrations) {
      console.log(`  - ${m.version}: ${m.statements.length} SQL statements (sha256:${m.checksum.slice(0, 12)}…)`);
    }
    if (process.env.ORACLE_MIGRATOR_PASSWORD && process.env.ORACLE_CONNECT_STRING) {
      const conn = await connectOracle();
      try {
        const applied = await getAppliedVersions(conn);
        for (const m of migrations) {
          const prev = applied.get(m.version);
          if (prev && prev.checksum !== m.checksum) {
            throw new Error(`Checksum mismatch on applied migration ${m.version}`);
          }
          console.log(`  [DB] ${m.version}: ${prev ? "APPLIED" : "PENDING"}`);
        }
      } finally {
        await conn.close();
      }
    } else {
      console.log("  [DB] Live Oracle connection skipped (ORACLE_MIGRATOR_PASSWORD / ORACLE_CONNECT_STRING not set).");
    }
    return;
  }

  const conn = await connectOracle();
  try {
    if (args.status) {
      const applied = await getAppliedVersions(conn);
      for (const m of migrations) {
        const prev = applied.get(m.version);
        console.log(`${m.version}\t${prev ? "APPLIED" : "PENDING"}\t${prev?.appliedAt ?? ""}`);
      }
      return;
    }

    if (args.rollbackTarget) {
      const file = path.join(rollbackDir, `${args.rollbackTarget}_rollback.sql`);
      if (!fs.existsSync(file)) {
        throw new Error(`Rollback script not found: ${file}`);
      }
      const stmts = splitStatements(fs.readFileSync(file, "utf8"));
      for (const stmt of stmts) {
        try {
          await conn.execute(stmt);
        } catch (err) {
          console.warn(`Rollback statement warning: ${err.message}`);
        }
      }
      await conn.commit();
      console.log(`Rollback ${args.rollbackTarget} completed.`);
      return;
    }

    if (args.apply) {
      const applied = await getAppliedVersions(conn);
      for (const m of migrations) {
        const prev = applied.get(m.version);
        if (prev) {
          if (prev.checksum !== m.checksum) {
            throw new Error(`Refusing to continue: checksum mismatch on already-applied ${m.version}`);
          }
          console.log(`Skipping ${m.version} (already applied).`);
          continue;
        }
        console.log(`Applying ${m.version} (${m.statements.length} statements)…`);
        for (const stmt of m.statements) {
          await conn.execute(stmt);
        }
        await conn.execute(
          `INSERT INTO schema_migrations (version, name, checksum) VALUES (:1, :2, :3)`,
          [m.version, m.file, m.checksum]
        );
        await conn.commit();
        console.log(`Applied ${m.version}.`);
      }
    }
  } finally {
    await conn.close();
  }
}

main().catch((err) => {
  console.error("Migration error:", err.message);
  process.exit(1);
});
