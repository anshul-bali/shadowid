import { NextResponse } from "next/server";

// Liveness only: never expose configuration, credentials or private data.
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({ status: "ok" }, {
    headers: { "Cache-Control": "no-store" },
  });
}
