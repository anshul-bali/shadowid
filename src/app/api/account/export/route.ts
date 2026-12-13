import { privateJson, requireApiAuth } from "@/lib/api-guard";
import { PRIVATE_NO_STORE_HEADERS } from "@/lib/security/redact";

export async function GET(request: Request) {
  const auth = await requireApiAuth(request, { requireVerified: false });
  if (!auth.ok) return auth.response;

  const bundle = await auth.db.exportUserData(auth.user.id);
  if (!bundle) return privateJson({ error: "Account not found" }, 404);

  const minimizeParam = new URL(request.url).searchParams.get("minimize");
  const minimize =
    minimizeParam !== null ? minimizeParam === "1" || minimizeParam === "true" : bundle.preferences.minimize_exports;

  const sanitized = minimize
    ? {
        ...bundle,
        evidence: bundle.evidence.map((e) => ({
          ...e,
          excerpt: e.excerpt ? `${e.excerpt.slice(0, 140)}… [minimized]` : null,
        })),
        documents: bundle.documents.map((d) => ({
          ...d,
          analysis: d.analysis ? { ...d.analysis, ocr_text: "[minimized in export]" } : null,
        })),
      }
    : bundle;

  await auth.db.recordAuditEvent({
    user_id: auth.user.id,
    event_type: "data_exported",
    resource_type: "app_users",
    resource_id: auth.user.id,
    outcome: "ok",
    detail: `minimize=${minimize}`,
  });

  return new Response(JSON.stringify(sanitized, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="shadowid-export-${new Date().toISOString().slice(0, 10)}.json"`,
      ...PRIVATE_NO_STORE_HEADERS,
    },
  });
}
