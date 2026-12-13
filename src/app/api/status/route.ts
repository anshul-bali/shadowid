import { privateJson, requireApiAuth } from "@/lib/api-guard";
import { getObjectStorage } from "@/lib/storage";

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const [metrics, dbPing, storagePing] = await Promise.all([
    auth.db.getProviderMetricsSummary(auth.user.id),
    auth.db.ping(),
    getObjectStorage().healthCheck(),
  ]);

  return privateJson({
    metrics,
    system: {
      database: { ok: dbPing.ok, backend: dbPing.backend, latencyMs: dbPing.latencyMs },
      storage: { ok: storagePing.ok, backend: storagePing.backend },
    },
  });
}
