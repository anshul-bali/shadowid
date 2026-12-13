import { z } from "zod";
import { privateJson, requireApiAuth } from "@/lib/api-guard";

const patchSchema = z.object({
  match_status: z.enum(["confirmed", "possible", "rejected"]).optional(),
  resolution_status: z.enum(["open", "resolved", "mitigated"]).optional(),
  resolution_note: z.string().trim().max(500).nullish(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return privateJson({ error: "Invalid JSON body" }, 400);
  }

  const parsed = patchSchema.safeParse(body);
  if (!parsed.success || (!parsed.data.match_status && !parsed.data.resolution_status && parsed.data.resolution_note === undefined)) {
    return privateJson({ error: "Provide match_status, resolution_status, or resolution_note" }, 400);
  }

  const updated = await auth.db.updateEvidenceReview(auth.user.id, id, parsed.data);
  if (!updated) return privateJson({ error: "Evidence not found" }, 404);

  return privateJson(updated);
}
