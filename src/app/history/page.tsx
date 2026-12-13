import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { computeExposureHistoryDiff } from "@/lib/history";
import { ExposureHistoryClient } from "@/components/exposure-history";
import { Button, Card, EmptyState } from "@/components/ui";

export const metadata = { title: "Exposure History" };
export const dynamic = "force-dynamic";

export default async function HistoryPage() {
  const { user, db } = await getSession();
  if (!user) redirect("/sign-in?next=/history");

  const [scans, evidence] = await Promise.all([
    db.listScans(user.id, 50),
    db.listAllUserEvidence(user.id),
  ]);

  const { latestScan, priorScansCount, items } = computeExposureHistoryDiff(scans, evidence);

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Exposure History</h1>
          <p className="text-sm text-muted">
            Compare your completed authorized scans over time to see newly observed pages and track resolved items.
          </p>
        </div>
        <Button href="/scan/new">New scan</Button>
      </div>

      <Card className="mt-4 border-yellow-500/20 bg-yellow-500/5">
        <p className="text-xs text-muted">
          <strong className="text-yellow-400">Interpretation note:</strong> &ldquo;Not retrieved in latest scan&rdquo;
          only means the search query did not return that URL this run (e.g. ranking change or provider timeout).
          It is <strong className="text-foreground">not</strong> proof that a page was deleted. Verify manually before marking resolved.
        </p>
      </Card>

      <div className="mt-6">
        {!latestScan ? (
          <EmptyState
            title="No completed scans yet"
            description="Run and complete at least one scan to start tracking exposure history across time."
            action={<Button href="/scan/new">Start a scan</Button>}
          />
        ) : (
          <>
            <p className="mb-4 text-xs text-muted">
              Latest completed scan: <span className="text-foreground font-medium">{latestScan.subject_name}</span> (
              {new Date(latestScan.created_at).toLocaleString()}) · compared against {priorScansCount} prior completed scan(s).
            </p>
            <ExposureHistoryClient initialItems={items} />
          </>
        )}
      </div>
    </div>
  );
}
