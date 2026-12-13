import { z } from "zod";
import { privateJson, requireApiAuth } from "@/lib/api-guard";

const createTaskSchema = z.object({
  title: z.string().trim().min(3).max(200),
  category: z.string().trim().min(2).max(40).default("privacy_hardening"),
  priority: z.enum(["low", "medium", "high", "critical"]).default("medium"),
  scan_id: z.string().uuid().nullish(),
  evidence_id: z.string().uuid().nullish(),
  template_key: z.string().trim().max(64).nullish(),
  notes: z.string().trim().max(2000).nullish(),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;
  const tasks = await auth.db.listRemediationTasks(auth.user.id);
  return privateJson({ tasks });
}

export async function POST(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return privateJson({ error: "Invalid JSON body" }, 400);
  }

  const parsed = createTaskSchema.safeParse(body);
  if (!parsed.success) {
    return privateJson({ error: parsed.error.issues.map((i) => i.message).join("; ") }, 400);
  }

  if (parsed.data.scan_id) {
    const scan = await auth.db.getScan(auth.user.id, parsed.data.scan_id);
    if (!scan) return privateJson({ error: "Referenced scan not found" }, 404);
  }

  const task = await auth.db.createRemediationTask(auth.user.id, parsed.data);
  return privateJson({ task }, 201);
}
