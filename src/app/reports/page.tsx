import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { Badge, Button, Card, EmptyState, scoreTone } from "@/components/ui";

export const metadata = { title: "Reports" };
export const dynamic = "force-dynamic";

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ scan?: string }>;
}) {
  const { scan: scanFilter } = await searchParams;
  const { user, db } = await getSession();
  if (!user) redirect("/sign-in?next=/reports");

  const reports = await db.listReports(user.id, scanFilter);

  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Saved reports</h1>
          <p className="text-sm text-muted">Every completed live scan saves one isolated report here.</p>
        </div>
        <Button href="/scan/new">New scan</Button>
      </div>

      <div className="mt-8">
        {reports.length === 0 ? (
          <EmptyState
            title="No reports yet"
            description="Reports appear here after a live scan completes. Nothing is pre-populated or fabricated."
            action={<Button href="/scan/new">Run your first scan</Button>}
          />
        ) : (
          <div className="grid gap-3">
            {reports.map((r) => (
              <Card key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                <div className="min-w-0">
                  <Link href={`/reports/${r.id}`} className="font-medium hover:text-accent">
                    {r.subject_name ?? "Identity scan"}
                  </Link>
                  <div className="mt-1 flex items-center gap-2 text-xs text-muted">
                    <span>{new Date(r.created_at).toLocaleString()}</span>
                    {r.narrative_error ? <Badge tone="orange">Report Agent failed — retry inside</Badge> : null}
                  </div>
                  <p className="mt-1 line-clamp-1 max-w-xl text-sm text-muted">{r.summary}</p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <div className="text-xl font-bold">{r.shadow_score}</div>
                    <Badge tone={scoreTone(r.shadow_score)}>experimental</Badge>
                  </div>
                  <Button href={`/reports/${r.id}`} variant="secondary">Open</Button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
