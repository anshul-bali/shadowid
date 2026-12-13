import { privateJson, requireApiAuth } from "@/lib/api-guard";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const bundle = await auth.db.getReportBundle(auth.user.id, id);
  if (!bundle) return privateJson({ error: "Report not found" }, 404);

  const prefs = await auth.db.getPreferences(auth.user.id);
  const minimize = new URL(request.url).searchParams.get("minimize");
  const minimized = minimize !== null ? minimize === "1" || minimize === "true" : prefs.minimize_exports;

  return privateJson({ ...bundle, minimized });
}
