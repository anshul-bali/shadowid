import crypto from "node:crypto";
import { getDataStore } from "@/lib/db";
import { runJobPipeline } from "@/lib/agents/pipeline";
import { sanitizeErrorMessage } from "@/lib/security/redact";

const WORKER_ID = `worker-${process.env.HOSTNAME || "local"}-${crypto.randomBytes(4).toString("hex")}`;
const CONCURRENCY = Math.max(1, Math.min(4, Number(process.env.WORKER_CONCURRENCY ?? 2)));
const POLL_MS = Math.max(1000, Number(process.env.WORKER_POLL_MS ?? 3000));
const LEASE_SECONDS = Math.max(30, Number(process.env.WORKER_LEASE_SECONDS ?? 120));

let stopping = false;
const active = new Set<Promise<void>>();

async function tick() {
  const db = getDataStore();
  while (!stopping && active.size < CONCURRENCY) {
    let job = null;
    try {
      job = await db.claimNextJob(WORKER_ID, LEASE_SECONDS);
    } catch (err) {
      console.error(`[worker] claim error: ${sanitizeErrorMessage(err)}`);
      break;
    }
    if (!job) break;

    const p = runJobPipeline(db, job, { leaseSeconds: LEASE_SECONDS })
      .then((res) => {
        console.log(`[worker] scan=${job.scan_id} attempt=${job.attempt_count} outcome=${res.outcome}`);
      })
      .catch((err) => {
        console.error(`[worker] unexpected job error: ${sanitizeErrorMessage(err)}`);
      })
      .finally(() => {
        active.delete(p);
      });
    active.add(p);
  }
}

async function main() {
  console.log(`[worker] starting ${WORKER_ID} (concurrency=${CONCURRENCY}, pollMs=${POLL_MS})`);

  const shutdown = async (sig: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`[worker] received ${sig}, draining ${active.size} active job(s)...`);
    await Promise.allSettled([...active]);
    await getDataStore().close().catch(() => undefined);
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));

  while (!stopping) {
    await tick();
    if (!stopping) {
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
  }
}

if (process.env.VITEST === undefined) {
  main().catch((err) => {
    console.error(`[worker] fatal: ${sanitizeErrorMessage(err)}`);
    process.exit(1);
  });
}
