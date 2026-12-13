import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { getScanQueue } from "@/lib/cf-env";
import { getObjectStorage } from "@/lib/storage";
import { Badge, Card } from "@/components/ui";

export const metadata = { title: "Provider & Worker Status" };
export const dynamic = "force-dynamic";

export default async function StatusPage() {
  const { user, db } = await getSession();
  if (!user) redirect("/sign-in?next=/status");

  const [metrics, dbPing, storagePing] = await Promise.all([
    db.getProviderMetricsSummary(user.id),
    db.ping(),
    getObjectStorage().healthCheck(),
  ]);

  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <h1 className="text-2xl font-bold">Pipeline &amp; Provider Status</h1>
      <p className="mt-1 text-sm text-muted">
        Measured backend health and actual retrieval metrics from your recorded scan logs. No synthetic or invented uptime figures are shown.
      </p>

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <Card>
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Database readiness</h2>
            <Badge tone={dbPing.ok ? "green" : "red"}>{dbPing.ok ? "Ready" : "Unavailable"}</Badge>
          </div>
          <p className="mt-2 text-xs text-muted">
            Backend: {dbPing.backend} · ping latency {dbPing.latencyMs} ms
          </p>
        </Card>
        <Card>
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Private document storage</h2>
            <Badge tone={storagePing.ok ? "green" : "red"}>{storagePing.ok ? "Ready" : "Unavailable"}</Badge>
          </div>
          <p className="mt-2 text-xs text-muted">Backend: {storagePing.backend}</p>
        </Card>
        <Card>
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Background Queue</h2>
            <Badge tone={getScanQueue() ? "green" : "yellow"}>
              {getScanQueue() ? "Bound" : "Unbound"}
            </Badge>
          </div>
          <p className="mt-2 text-xs text-muted">
            {getScanQueue()
              ? "Cloudflare Queue stage-chunked execution (SCAN_QUEUE)"
              : "Direct worker queue unavailable in this runtime"}
          </p>
        </Card>
      </div>

      <Card className="mt-4">
        <h2 className="font-semibold">Your scan outcomes</h2>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4 text-sm">
          <div>
            <p className="text-xs text-muted">Total</p>
            <p className="text-xl font-bold">{metrics.total_scans}</p>
          </div>
          <div>
            <p className="text-xs text-muted">Completed</p>
            <p className="text-xl font-bold text-emerald-400">{metrics.completed_scans}</p>
          </div>
          <div>
            <p className="text-xs text-muted">Failed</p>
            <p className="text-xl font-bold text-red-400">{metrics.failed_scans}</p>
          </div>
          <div>
            <p className="text-xs text-muted">Cancelled</p>
            <p className="text-xl font-bold text-zinc-400">{metrics.cancelled_scans}</p>
          </div>
        </div>
      </Card>

      <Card className="mt-4">
        <h2 className="font-semibold">Measured source retrieval metrics</h2>
        {metrics.sources.length === 0 ? (
          <p className="mt-2 text-sm text-muted">No recorded source queries yet. Run a scan to observe real provider latencies.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-muted">
                  <th className="py-2 pr-3">Source</th>
                  <th className="py-2 pr-3">Queries</th>
                  <th className="py-2 pr-3">OK</th>
                  <th className="py-2 pr-3">Empty</th>
                  <th className="py-2 pr-3">Failed</th>
                  <th className="py-2">Avg latency</th>
                </tr>
              </thead>
              <tbody>
                {metrics.sources.map((s) => (
                  <tr key={s.source} className="border-b border-border/50">
                    <td className="py-2 pr-3 font-medium">{s.source}</td>
                    <td className="py-2 pr-3">{s.total}</td>
                    <td className="py-2 pr-3 text-emerald-400">{s.ok}</td>
                    <td className="py-2 pr-3 text-yellow-400">{s.empty}</td>
                    <td className="py-2 pr-3 text-red-400">{s.failed}</td>
                    <td className="py-2">{s.avg_duration_ms !== null ? `${s.avg_duration_ms} ms` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
