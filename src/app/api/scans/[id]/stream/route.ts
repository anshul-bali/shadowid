import { requireApiAuth } from "@/lib/api-guard";
import { PRIVATE_NO_STORE_HEADERS } from "@/lib/security/redact";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const initial = await auth.db.getScan(auth.user.id, id);
  if (!initial) {
    return new Response(JSON.stringify({ error: "Scan not found" }), {
      status: 404,
      headers: { "Content-Type": "application/json", ...PRIVATE_NO_STORE_HEADERS },
    });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const onAbort = () => {
        closed = true;
        try {
          controller.close();
        } catch {
          // ignore
        }
      };
      request.signal.addEventListener("abort", onAbort);

      const send = (payload: unknown) => {
        if (closed) return;
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      };

      const started = Date.now();
      while (!closed && Date.now() - started < 90_000) {
        const state = await auth.db.getScan(auth.user.id, id).catch(() => null);
        if (!state) break;
        send({ scan: state.scan, job: state.job, report_id: state.reportId });
        if (
          state.scan.status === "completed" ||
          state.scan.status === "failed" ||
          state.scan.status === "cancelled"
        ) {
          break;
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
      if (!closed) {
        closed = true;
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      Connection: "keep-alive",
      ...PRIVATE_NO_STORE_HEADERS,
    },
  });
}
