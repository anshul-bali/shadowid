import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { DocumentsPanel } from "@/components/documents-panel";
import { Card } from "@/components/ui";

export const metadata = { title: "Document Privacy Checker" };
export const dynamic = "force-dynamic";

export default async function DocumentsPage() {
  const { user, db } = await getSession();
  if (!user) redirect("/sign-in?next=/documents");

  const documents = await db.listDocuments(user.id);

  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <h1 className="text-2xl font-bold">Document Privacy Checker</h1>
      <p className="mt-1 text-sm text-muted">
        Inspect images and PDFs locally in your browser first for PII patterns and EXIF metadata before deciding whether to store or analyze them.
      </p>
      <Card className="mt-4 mb-6 border-yellow-500/20 bg-yellow-500/5">
        <p className="text-xs text-muted">
          <strong className="text-yellow-400">Limits:</strong> ShadowID provides privacy redaction warnings, OCR, and
          field-consistency observations only. It never evaluates forensic authenticity or detects fraud.
        </p>
      </Card>
      <DocumentsPanel initialDocuments={documents} />
    </div>
  );
}
