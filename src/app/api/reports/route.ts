import { privateJson, requireApiAuth } from "@/lib/api-guard";

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const scanFilter = new URL(request.url).searchParams.get("scan");
  const reports = await auth.db.listReports(auth.user.id, scanFilter);
  return privateJson({ reports });
}
