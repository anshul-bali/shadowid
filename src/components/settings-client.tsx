"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Badge, Button, Card, Spinner } from "@/components/ui";
import type {
  AuditEventRow,
  AuthSessionRow,
  ConsentRow,
  PublicUser,
  UserPreferencesRow,
} from "@/lib/types";

export function SettingsClient({
  initialUser,
  currentSessionId,
  initialPrefs,
  initialSessions,
  initialConsents,
  initialAudits,
}: {
  initialUser: PublicUser;
  currentSessionId: string;
  initialPrefs: UserPreferencesRow;
  initialSessions: AuthSessionRow[];
  initialConsents: ConsentRow[];
  initialAudits: AuditEventRow[];
}) {
  const router = useRouter();
  const [fullName, setFullName] = useState(initialUser.full_name ?? "");
  const [retentionDays, setRetentionDays] = useState(initialPrefs.retention_days);
  const [minimizeExports, setMinimizeExports] = useState(initialPrefs.minimize_exports);
  const [allowDocAi, setAllowDocAi] = useState(initialPrefs.allow_document_ai);
  const [sessions, setSessions] = useState(initialSessions);
  const [consents, setConsents] = useState(initialConsents);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmEmail, setConfirmEmail] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function savePrefs(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setMsg(null);
    const res = await fetch("/api/account", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        full_name: fullName,
        retention_days: Number(retentionDays),
        minimize_exports: minimizeExports,
        allow_document_ai: allowDocAi,
      }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setErr(d.error ?? "Failed to update settings");
      return;
    }
    setMsg("Preferences saved.");
    router.refresh();
  }

  async function changePassword(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setMsg(null);
    const res = await fetch("/api/account", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setErr(d.error ?? "Failed to update password");
      return;
    }
    setCurrentPassword("");
    setNewPassword("");
    setMsg("Password updated and other active sessions revoked.");
  }

  async function revokeSession(id: string) {
    const res = await fetch(`/api/account/sessions/${id}`, { method: "DELETE" });
    if (res.ok) {
      if (id === "others") {
        setSessions((prev) => prev.filter((s) => s.id === currentSessionId));
      } else {
        setSessions((prev) => prev.filter((s) => s.id !== id));
      }
    }
  }

  async function withdrawConsent(id: string) {
    const res = await fetch(`/api/account/consents/${id}/withdraw`, { method: "POST" });
    const d = await res.json().catch(() => ({}));
    if (res.ok && d.consent) {
      setConsents((prev) => prev.map((c) => (c.id === id ? (d.consent as ConsentRow) : c)));
      setMsg("Consent withdrawn and any active scan jobs for that record were cancelled.");
    }
  }

  async function deleteAccount(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const res = await fetch("/api/account", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirm_email: confirmEmail }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setErr(d.error ?? "Account deletion failed");
      return;
    }
    router.replace("/");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-6">
      {msg ? (
        <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-300">
          {msg}
        </p>
      ) : null}
      {err ? (
        <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-400">
          {err}
        </p>
      ) : null}

      <Card>
        <h2 className="font-semibold">Profile &amp; privacy preferences</h2>
        <form onSubmit={savePrefs} className="mt-4 flex flex-col gap-4 text-sm">
          <label className="flex flex-col gap-1">
            Full name
            <input
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              maxLength={120}
              className="rounded-lg border border-border bg-background px-3 py-2"
            />
          </label>
          <label className="flex flex-col gap-1">
            Retention window (days, 7–365)
            <input
              type="number"
              min={7}
              max={365}
              value={retentionDays}
              onChange={(e) => setRetentionDays(Number(e.target.value))}
              className="w-32 rounded-lg border border-border bg-background px-3 py-2"
            />
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={minimizeExports}
              onChange={(e) => setMinimizeExports(e.target.checked)}
              className="size-4 accent-violet-500"
            />
            Default to minimized sensitive excerpts in JSON/report exports
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={allowDocAi}
              onChange={(e) => setAllowDocAi(e.target.checked)}
              className="size-4 accent-violet-500"
            />
            Allow optional external AI document vision analysis when requested
          </label>
          <div>
            <Button type="submit" disabled={busy}>
              {busy ? <Spinner /> : null} Save preferences
            </Button>
          </div>
        </form>
      </Card>

      <Card>
        <h2 className="font-semibold">Change password</h2>
        <form onSubmit={changePassword} className="mt-3 flex flex-col gap-3 text-sm max-w-md">
          <input
            type="password"
            required
            placeholder="Current password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="rounded-lg border border-border bg-background px-3 py-2"
          />
          <input
            type="password"
            required
            minLength={8}
            maxLength={128}
            placeholder="New password (min 8 chars)"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="rounded-lg border border-border bg-background px-3 py-2"
          />
          <div>
            <Button type="submit" variant="secondary" disabled={busy}>
              Update password
            </Button>
          </div>
        </form>
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Active sessions ({sessions.length})</h2>
          {sessions.length > 1 ? (
            <Button variant="secondary" className="text-xs px-3 py-1.5" onClick={() => void revokeSession("others")}>
              Revoke all other sessions
            </Button>
          ) : null}
        </div>
        <ul className="mt-3 grid gap-2">
          {sessions.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 text-xs">
              <div>
                <span className="font-medium">{s.user_agent_label || "Web session"}</span>
                {s.id === currentSessionId ? <Badge tone="violet" className="ml-2">current</Badge> : null}
                <p className="text-muted">
                  IP prefix: {s.ip_prefix ?? "unknown"} · Last seen {new Date(s.last_seen_at).toLocaleString()}
                </p>
              </div>
              {s.id !== currentSessionId ? (
                <button type="button" onClick={() => void revokeSession(s.id)} className="text-red-400 underline">
                  Revoke
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <h2 className="font-semibold">Consent history ({consents.length})</h2>
        <p className="mt-1 text-xs text-muted">
          Withdrawing consent immediately cancels any queued or running background scan job linked to that consent.
        </p>
        <ul className="mt-3 grid gap-2">
          {consents.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 text-xs">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <Badge tone={c.withdrawn_at ? "red" : "green"}>
                    {c.withdrawn_at ? "Withdrawn" : "Active"}
                  </Badge>
                  <span className="font-medium">{c.consent_type}</span>
                  <span className="text-muted">{new Date(c.granted_at).toLocaleString()}</span>
                </div>
                <p className="mt-1 truncate text-muted">{c.statement}</p>
              </div>
              {!c.withdrawn_at ? (
                <Button variant="secondary" className="px-3 py-1 text-xs" onClick={() => void withdrawConsent(c.id)}>
                  Withdraw
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <h2 className="font-semibold">Data export &amp; permanent deletion</h2>
        <p className="mt-1 text-xs text-muted">
          Export your full JSON data package anytime. Deleting your account immediately cancels active jobs,
          purges scans/evidence/reports/sessions from the database, and deletes uploaded files from private storage.
          Encrypted offline disaster-recovery backups rotate out automatically under our 14-archive retention policy.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <a
            href="/api/account/export?minimize=1"
            className="rounded-lg border border-border bg-card px-4 py-2 text-sm hover:bg-border/50"
          >
            Download minimized JSON export
          </a>
          <a
            href="/api/account/export?minimize=0"
            className="rounded-lg border border-border bg-card px-4 py-2 text-sm hover:bg-border/50"
          >
            Download full JSON export
          </a>
        </div>

        <form onSubmit={deleteAccount} className="mt-6 border-t border-border pt-4 flex flex-wrap items-center gap-3">
          <input
            value={confirmEmail}
            onChange={(e) => setConfirmEmail(e.target.value)}
            required
            placeholder={`Type ${initialUser.email} to confirm deletion`}
            className="min-w-64 flex-1 rounded-lg border border-red-500/30 bg-background px-3 py-2 text-sm"
          />
          <Button type="submit" variant="danger" disabled={busy}>
            Delete account permanently
          </Button>
        </form>
      </Card>

      <Card>
        <h2 className="font-semibold">Recent security audit log</h2>
        <ul className="mt-2 grid gap-1.5 text-xs">
          {initialAudits.slice(0, 15).map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border/40 py-1.5">
              <span>
                <Badge tone={a.outcome === "ok" ? "green" : "red"} className="mr-2">{a.outcome}</Badge>
                <span className="font-medium">{a.event_type}</span>
                {a.detail ? <span className="ml-2 text-muted">{a.detail}</span> : null}
              </span>
              <span className="text-muted">{new Date(a.created_at).toLocaleString()}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
