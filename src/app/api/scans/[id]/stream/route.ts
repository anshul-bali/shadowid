import { requireApiAuth } from "@/lib/api-guard";
import { PRIVATE_NO_STORE_HEADERS } from "@/lib/security/redact";

export const dynamic = "force-dynamic";

/**
 * Single-snapshot SSE endpoint compatible with Cloudflare Workers Free D1 limits.
 * Emits the current scan state once and closes cleanly instead of holding a 90s D1 polling loop.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const state = await auth.db.getScan(auth.user.id, id);
  if (!state) {
    return new Response(JSON.stringify({ error: "Scan not found" }), {
      status: 404,
      headers: { "Content-Type": "application/json", ...PRIVATE_NO_STORE_HEADERS },
    });
  }

  const encoder = new TextEncoder();
  const payload = JSON.stringify({
    scan: state.scan,
    job: state.job,
    report_id: state.reportId,
  });

  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(`data: ${payload}\n\n`));
      controller.close();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      ...PRIVATE_NO_STORE_HEADERS,
    },
  });
}
