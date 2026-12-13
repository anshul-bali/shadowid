import { NextResponse } from "next/server";
import { getDataStore } from "@/lib/db";
import { getObjectStorage } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET() {
  const db = getDataStore();
  const storage = getObjectStorage();
  const [dbPing, storagePing] = await Promise.all([db.ping(), storage.healthCheck()]);
  const ready = dbPing.ok && storagePing.ok;
  return NextResponse.json(
    {
      status: ready ? "ready" : "not_ready",
      checks: {
        database: { ok: dbPing.ok, backend: dbPing.backend, latencyMs: dbPing.latencyMs },
        storage: { ok: storagePing.ok, backend: storagePing.backend },
      },
    },
    {
      status: ready ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
