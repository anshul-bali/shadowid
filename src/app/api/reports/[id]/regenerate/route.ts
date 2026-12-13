import { runReportAgent } from "@/lib/agents/report";
import { privateJson, requireApiAuth } from "@/lib/api-guard";
import { sanitizeErrorMessage } from "@/lib/security/redact";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = await requireApiAuth(request, {
    rateBucket: "reports:regen",
    maxRequests: 10,
    windowMs: 60 * 60_000,
  });
  if (!auth.ok) return auth.response;

  const bundle = await auth.db.getReportBundle(auth.user.id, id);
  if (!bundle) return privateJson({ error: "Report not found" }, 404);

  try {
    const out = await runReportAgent(
      bundle.report.score_breakdown,
      bundle.report.shadow_score,
      bundle.findings,
      bundle.report.uncertainty_notes ?? ""
    );
    const updated = await auth.db.updateReportNarrative(auth.user.id, id, {
      summary: out.summary,
      narrative: out.narrative,
      narrative_error: null,
      recommended_actions: out.recommended_actions,
    });
    return privateJson({ report: updated });
  } catch (err) {
    return privateJson({ error: sanitizeErrorMessage(err, 300) }, 502);
  }
}
