import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { RemediationClient } from "@/components/remediation-client";

export const metadata = { title: "Remediation Center" };
export const dynamic = "force-dynamic";

export default async function RemediationPage() {
  const { user, db } = await getSession();
  if (!user) redirect("/sign-in?next=/remediation");

  const tasks = await db.listRemediationTasks(user.id);

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <h1 className="text-2xl font-bold">Remediation Center</h1>
      <p className="mt-1 mb-6 text-sm text-muted">
        Track privacy hardening steps and prepare manual removal or impersonation reports safely.
      </p>
      <RemediationClient initialTasks={tasks} />
    </div>
  );
}
