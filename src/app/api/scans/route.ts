import { z } from "zod";
import { getScanQueue } from "@/lib/cf-env";
import { privateJson, requireApiAuth } from "@/lib/api-guard";
import { CONSENT_STATEMENT } from "@/lib/consent";

const scanInput = z.object({
  subject_name: z.string().trim().min(2).max(120),
  handles: z.array(z.string().trim().min(1).max(60)).max(10).default([]),
  profile_links: z
    .array(
      z
        .string()
        .trim()
        .url("Each profile link must be a valid URL")
        .max(500)
        .refine((u) => u.startsWith("https://"), "Profile links must use https://")
    )
    .max(10)
    .default([]),
  context: z.string().trim().max(1000).nullish(),
  authority_basis: z.enum(["self_identity", "authorized_representative"]).default("self_identity"),
  authority_attestation: z.boolean().refine((v) => v === true, "Authority confirmation is required"),
  consent_granted: z.boolean(),
  consent_statement: z.string().min(10).max(1000).default(CONSENT_STATEMENT),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const scans = await auth.db.listScans(auth.user.id, 50);
  return privateJson({ scans });
}

export async function POST(request: Request) {
  const auth = await requireApiAuth(request, {
    requireVerified: true,
    rateBucket: "scans:create",
    maxRequests: 10,
    windowMs: 60 * 60_000,
  });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return privateJson({ error: "Invalid JSON body" }, 400);
  }

  const parsed = scanInput.safeParse(body);
  if (!parsed.success) {
    return privateJson({ error: parsed.error.issues.map((i) => i.message).join("; ") }, 400);
  }
  if (!parsed.data.consent_granted) {
    return privateJson({ error: "Consent is required before a scan can run" }, 403);
  }

  const input = parsed.data;
  const result = await auth.db.createScanWithConsentAndJob({
    user_id: auth.user.id,
    subject_name: input.subject_name,
    handles: input.handles,
    profile_links: input.profile_links,
    context: input.context || null,
    authority_basis: input.authority_basis,
    consent_statement: input.consent_statement,
  });

  const queue = getScanQueue();
  if (queue) {
    await queue
      .send({
        type: "run_stage",
        scanId: result.scan.id,
        userId: auth.user.id,
        jobId: result.job.id,
        stage: "collecting",
      })
      .catch(async (err) => {
        await auth.db.recordAuditEvent({
          user_id: auth.user.id,
          event_type: "scan_queue_dispatch_failed",
          resource_type: "scan_jobs",
          resource_id: result.job.id,
          outcome: "failed",
          detail: err instanceof Error ? err.message : "Queue send failed",
        });
      });
  }

  await auth.db.recordAuditEvent({
    user_id: auth.user.id,
    event_type: "scan_enqueued",
    resource_type: "scans",
    resource_id: result.scan.id,
    outcome: "ok",
    detail: `authority=${input.authority_basis}`,
  });

  return privateJson({ scan: result.scan, job: result.job }, 201);
}
