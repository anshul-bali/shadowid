import { z } from "zod";
import { getScanQueue } from "@/lib/cf-env";
import { privateJson, requireApiAuth } from "@/lib/api-guard";

const actionSchema = z.object({
  action: z.enum(["cancel", "retry"]),
});

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const found = await auth.db.getScan(auth.user.id, id);
  if (!found) return privateJson({ error: "Scan not found" }, 404);
  const searchLog = await auth.db.getSearchLogsForScan(auth.user.id, id);
  return privateJson({ scan: found.scan, job: found.job, report_id: found.reportId, search_log: searchLog });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const deleted = await auth.db.deleteScan(auth.user.id, id);
  if (!deleted) return privateJson({ error: "Scan not found" }, 404);

  await auth.db.recordAuditEvent({
    user_id: auth.user.id,
    event_type: "scan_deleted",
    resource_type: "scans",
    resource_id: id,
    outcome: "ok",
  });
  return privateJson({ ok: true });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  let body: unknown = {};
  try {
    const text = await request.text();
    if (text) body = JSON.parse(text);
  } catch {
    return privateJson({ error: "Invalid JSON body" }, 400);
  }

  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) {
    return privateJson(
      { error: "Specify { action: 'cancel' | 'retry' }. Background worker executes queued scans automatically." },
      400
    );
  }

  if (parsed.data.action === "cancel") {
    const res = await auth.db.cancelScan(auth.user.id, id);
    if (!res) return privateJson({ error: "Scan not found" }, 404);
    await auth.db.recordAuditEvent({
      user_id: auth.user.id,
      event_type: "scan_cancelled",
      resource_type: "scans",
      resource_id: id,
      outcome: "ok",
    });
    return privateJson({ scan: res.scan, job: res.job });
  }

  try {
    const res = await auth.db.retryScan(auth.user.id, id);
    if (!res) return privateJson({ error: "Scan not found" }, 404);
    const queue = getScanQueue();
    if (queue) {
      await queue
        .send({
          type: "run_stage",
          scanId: res.scan.id,
          userId: auth.user.id,
          jobId: res.job.id,
          stage: "collecting",
        })
        .catch(() => undefined);
    }
    await auth.db.recordAuditEvent({
      user_id: auth.user.id,
      event_type: "scan_retried",
      resource_type: "scans",
      resource_id: id,
      outcome: "ok",
    });
    return privateJson({ scan: res.scan, job: res.job });
  } catch (err) {
    if (err instanceof Error && err.message === "CONSENT_WITHDRAWN") {
      return privateJson({ error: "Consent was withdrawn for this scan; retry is not permitted." }, 403);
    }
    return privateJson({ error: "Unable to retry scan" }, 500);
  }
}
