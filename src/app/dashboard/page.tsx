import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { Badge, Button, Card, EmptyState, scoreTone } from "@/components/ui";
import { SignOutButton } from "@/components/sign-out-button";
import type { ScanRow } from "@/lib/types";

export const metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

const STAGE_COPY: Record<string, string> = {
  queued: "Queued for worker",
  collecting: "Collecting evidence",
  researching: "Research Agent running",
  matching: "Match Agent running",
  reporting: "Report Agent running",
  done: "Completed",
  failed: "Failed",
  cancelled: "Cancelled",
};

function statusBadge(scan: ScanRow) {
  if (scan.status === "completed") return <Badge tone="green">Completed</Badge>;
  if (scan.status === "failed") return <Badge tone="red">Failed</Badge>;
  if (scan.status === "cancelled") return <Badge tone="neutral">Cancelled</Badge>;
  if (scan.status === "running") return <Badge tone="violet">{STAGE_COPY[scan.stage] ?? "Running"}</Badge>;
  return <Badge tone="yellow">Queued</Badge>;
}

export default async function DashboardPage() {
  const { user, db } = await getSession();
  if (!user) redirect("/sign-in?next=/dashboard");

  const [scans, evidence, tasks, reports] = await Promise.all([
    db.listScans(user.id, 30),
    db.listAllUserEvidence(user.id),
    db.listRemediationTasks(user.id),
    db.listReports(user.id),
  ]);

  const reportByScan = new Map(reports.map((r) => [r.scan_id, r.id]));
  const latestCompleted = scans.find((s) => s.status === "completed" && s.shadow_score !== null);
  const confirmedCount = evidence.filter((e) => e.match_status === "confirmed").length;
  const reviewPending = evidence.filter((e) => e.match_status === "possible" || e.match_status === "unreviewed").length;
  const openTasks = tasks.filter((t) => t.status === "todo" || t.status === "in_progress").length;

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Privacy Dashboard</h1>
          <p className="text-sm text-muted">
            Signed in as {user.email} — all scans, evidence, documents, and tasks are strictly isolated to your account.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button href="/scan/new">New scan</Button>
          <SignOutButton />
        </div>
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-4">
        <Card>
          <p className="text-xs text-muted">Latest Shadow Score</p>
          <p className="mt-1 text-2xl font-bold">
            {latestCompleted?.shadow_score !== null && latestCompleted?.shadow_score !== undefined
              ? `${latestCompleted.shadow_score}/100`
              : "—"}
          </p>
          <p className="mt-1 text-[11px] text-muted">Experimental · confirmed matches only</p>
        </Card>
        <Card>
          <p className="text-xs text-muted">Evidence reviewed</p>
          <p className="mt-1 text-2xl font-bold">{confirmedCount} confirmed</p>
          <p className="mt-1 text-[11px] text-muted">{reviewPending} possible/unreviewed</p>
        </Card>
        <Card>
          <p className="text-xs text-muted">Remediation tasks</p>
          <p className="mt-1 text-2xl font-bold">{openTasks} open</p>
          <Link href="/remediation" className="mt-1 inline-block text-[11px] text-accent underline">
            Open remediation center
          </Link>
        </Card>
        <Card>
          <p className="text-xs text-muted">Source coverage</p>
          <p className="mt-1 text-2xl font-bold">{scans.length} scan{scans.length === 1 ? "" : "s"}</p>
          <Link href="/history" className="mt-1 inline-block text-[11px] text-accent underline">
            Compare exposure history
          </Link>
        </Card>
      </div>

      <Card className="mt-4 border-border/80 bg-card/60">
        <p className="text-xs text-muted">
          <strong className="text-foreground">Coverage &amp; limitations:</strong> ShadowID checks public web
          search (Tavily) plus GitHub, Wikipedia, Hacker News, OpenAlex, and allowlisted submitted HTTPS profiles.
          Empty results mean nothing was retrieved from those sources — never proof of zero exposure.
        </p>
      </Card>

      <div className="mt-8">
        <h2 className="mb-3 text-lg font-semibold">Recent scans</h2>
        {scans.length === 0 ? (
          <EmptyState
            title="No scans yet"
            description="Run your first consent-based scan. A background worker handles collection and agent passes even if you close the browser."
            action={<Button href="/scan/new">Start a scan</Button>}
          />
        ) : (
          <div className="grid gap-3">
            {scans.map((scan) => {
              const reportId = reportByScan.get(scan.id);
              return (
                <Card key={scan.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                  <div className="min-w-0">
                    <Link
                      href={reportId ? `/reports/${reportId}` : `/scan/${scan.id}`}
                      className="truncate font-medium hover:text-accent"
                    >
                      {scan.subject_name}
                    </Link>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                      {statusBadge(scan)}
                      <span>{new Date(scan.created_at).toLocaleString()}</span>
                      {scan.status === "failed" ? (
                        <Link href={`/scan/${scan.id}`} className="text-red-400 underline">
                          view error / retry
                        </Link>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    {scan.shadow_score !== null ? (
                      <div className="text-right">
                        <div className="text-lg font-bold">{scan.shadow_score}</div>
                        <Badge tone={scoreTone(scan.shadow_score)}>experimental</Badge>
                      </div>
                    ) : null}
                    {reportId ? (
                      <Button href={`/reports/${reportId}`} variant="secondary">
                        View report
                      </Button>
                    ) : (
                      <Button href={`/scan/${scan.id}`} variant="secondary">
                        {scan.status === "failed" ? "Retry" : "Open"}
                      </Button>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
