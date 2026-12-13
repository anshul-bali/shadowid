import { z } from "zod";
import { privateJson, requireApiAuth } from "@/lib/api-guard";

const patchSchema = z.object({
  status: z.enum(["todo", "in_progress", "done", "dismissed"]).optional(),
  priority: z.enum(["low", "medium", "high", "critical"]).optional(),
  title: z.string().trim().min(3).max(200).optional(),
  notes: z.string().trim().max(2000).nullish(),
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
  if (!parsed.success) return privateJson({ error: "Invalid remediation update" }, 400);

  const task = await auth.db.updateRemediationTask(auth.user.id, id, parsed.data);
  if (!task) return privateJson({ error: "Task not found" }, 404);
  return privateJson({ task });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const ok = await auth.db.deleteRemediationTask(auth.user.id, id);
  if (!ok) return privateJson({ error: "Task not found" }, 404);
  return privateJson({ ok: true });
}
