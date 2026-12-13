import { NextResponse } from "next/server";
import { getScanQueue } from "@/lib/cf-env";
import { getDataStore } from "@/lib/db";
import { getObjectStorage } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const db = getDataStore();
    const storage = getObjectStorage();
    const [dbPing, storagePing] = await Promise.all([db.ping(), storage.healthCheck()]);
    const ready = dbPing.ok && storagePing.ok;
    return NextResponse.json(
      {
        status: ready ? "ready" : "not_ready",
        runtime: "cloudflare-workers-free",
        checks: {
          database: { ok: dbPing.ok, backend: dbPing.backend, latencyMs: dbPing.latencyMs },
          storage: { ok: storagePing.ok, backend: storagePing.backend },
          queue: { configured: Boolean(getScanQueue()) },
        },
      },
      {
        status: ready ? 200 : 503,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (err) {
    return NextResponse.json(
      {
        status: "not_ready",
        runtime: "cloudflare-workers-free",
        error: err instanceof Error ? err.message : "Readiness check failed",
      },
      {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }
}
