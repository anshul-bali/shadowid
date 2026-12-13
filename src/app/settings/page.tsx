import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { SettingsClient } from "@/components/settings-client";

export const metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const { user, sessionId, db } = await getSession();
  if (!user || !sessionId) redirect("/sign-in?next=/settings");

  const [preferences, sessions, consents, audits] = await Promise.all([
    db.getPreferences(user.id),
    db.listUserSessions(user.id),
    db.listConsents(user.id),
    db.listAuditEvents(user.id, 20),
  ]);

  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <h1 className="text-2xl font-bold">Account &amp; Privacy Settings</h1>
      <p className="mt-1 mb-6 text-sm text-muted">
        Manage sessions, consent records, retention preferences, data export, and permanent deletion.
      </p>
      <SettingsClient
        initialUser={user}
        currentSessionId={sessionId}
        initialPrefs={preferences}
        initialSessions={sessions}
        initialConsents={consents}
        initialAudits={audits}
      />
    </div>
  );
}
