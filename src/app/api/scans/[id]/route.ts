import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const { supabase, user } = await getSession();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const { data: scan, error } = await supabase
    .from("scans")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!scan) return NextResponse.json({ error: "Scan not found" }, { status: 404 });

  const { data: report } = await supabase
    .from("reports")
    .select("id")
    .eq("scan_id", id)
    .maybeSingle();

  return NextResponse.json({ scan, report_id: report?.id ?? null });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const { supabase, user } = await getSession();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const { data: scan } = await supabase
    .from("scans")
    .select("id")
    .eq("id", id)
    .maybeSingle();
  if (!scan) return NextResponse.json({ error: "Scan not found" }, { status: 404 });

  const { error } = await supabase.from("scans").delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  // Convenience alias so the client can POST /api/scans/[id] to trigger a stage run.
  const { id } = await params;
  const { supabase, user } = await getSession();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const { data: scan } = await supabase
    .from("scans")
    .select("id")
    .eq("id", id)
    .maybeSingle();
  if (!scan) return NextResponse.json({ error: "Scan not found" }, { status: 404 });

  // Check persisted consent as well as ownership before invoking privileged work.
  const { data: consent, error: consentError } = await supabase
    .from("consents")
    .select("id")
    .eq("scan_id", id)
    .eq("user_id", user.id)
    .eq("consent_type", "identity_scan")
    .eq("granted", true)
    .limit(1)
    .maybeSingle();

  if (consentError) {
    return NextResponse.json({ error: "Unable to verify consent" }, { status: 503 });
  }
  if (!consent) {
    return NextResponse.json({ error: "Recorded consent is required" }, { status: 403 });
  }

  try {
    const admin = createAdminClient();
    const { runScanStage } = await import("@/lib/agents/pipeline");
    const result = await runScanStage(admin, id);
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Scan service temporarily unavailable" }, { status: 503 });
  }
}
