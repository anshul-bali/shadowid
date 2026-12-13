"use client";

import { useState, type FormEvent } from "react";
import { Badge, Button, Card, Spinner, severityTone } from "@/components/ui";
import type { RemediationStatus, RemediationTaskRow, Severity } from "@/lib/types";

const TEMPLATES = [
  {
    key: "gdpr_erasure",
    title: "GDPR / Privacy Data Removal Request",
    body: `Subject: Request for Erasure of Personal Data (Article 17)\n\nTo Privacy Team,\n\nI am requesting removal of my personal information published at:\nURL: [PASTE_URL_HERE]\n\nAccount/Profile Identifier: [YOUR_NAME_OR_HANDLE]\nReason: Unconsented public exposure of personal contact/location details.\n\nPlease confirm once this record has been removed or de-indexed.\n\nSincerely,\n[YOUR_NAME]`,
  },
  {
    key: "search_deindex",
    title: "Search Engine De-Indexing Request Notes",
    body: `Checklist for manual submission to search engines (Google / Bing Outdated Content or Personal Info Removal forms):\n1. Target URL: [PASTE_URL_HERE]\n2. Cached snippet or personal detail visible: [DESCRIBE_EXPOSED_FIELD]\n3. Confirm original page was removed or updated first before requesting cache refresh.`,
  },
  {
    key: "impersonation_report",
    title: "Platform Impersonation Report Draft",
    body: `Subject: Impersonation Report — Unauthorized Lookalike Account\n\nReported Account URL: [LOOKALIKE_URL]\nMy Official Account URL: [YOUR_OFFICIAL_URL]\nObserved Overlap: [SHARED_NAME_OR_BIO]\nConflicting Details: [UNRELATED_LINKS_OR_LOCATION]\n\nPlease review under your platform's impersonation policy. Submitted manually by the identity owner.`,
  },
];

const CHECKLIST = [
  "Use distinct handles across personal forums, code hosts, and social platforms.",
  "Enable hardware or app-based MFA on primary email and developer accounts.",
  "Remove home street/commute details and personal phone numbers from public bios.",
  "Strip EXIF/GPS metadata from photos before uploading to public websites.",
];

export function RemediationClient({ initialTasks }: { initialTasks: RemediationTaskRow[] }) {
  const [tasks, setTasks] = useState(initialTasks);
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState<Severity>("medium");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [activeTemplate, setActiveTemplate] = useState(TEMPLATES[0].key);
  const [templateDraft, setTemplateDraft] = useState(TEMPLATES[0].body);
  const [copied, setCopied] = useState(false);

  async function addTask(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    const res = await fetch("/api/remediation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: title.trim(), priority, notes: notes.trim() || null }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok && d.task) {
      setTasks((prev) => [d.task as RemediationTaskRow, ...prev]);
      setTitle("");
      setNotes("");
    }
  }

  async function updateStatus(taskId: string, status: RemediationStatus) {
    const res = await fetch(`/api/remediation/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok && d.task) {
      setTasks((prev) => prev.map((t) => (t.id === taskId ? (d.task as RemediationTaskRow) : t)));
    }
  }

  async function removeTask(taskId: string) {
    const res = await fetch(`/api/remediation/${taskId}`, { method: "DELETE" });
    if (res.ok) setTasks((prev) => prev.filter((t) => t.id !== taskId));
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="flex flex-col gap-4">
        <Card>
          <h2 className="font-semibold">Track remediation task</h2>
          <form onSubmit={addTask} className="mt-3 flex flex-col gap-3">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              minLength={3}
              maxLength={200}
              placeholder="e.g. Remove old city reference from personal blog"
              className="rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-accent"
            />
            <div className="flex gap-2">
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as Severity)}
                className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
                aria-label="Priority"
              >
                <option value="low">Low priority</option>
                <option value="medium">Medium priority</option>
                <option value="high">High priority</option>
                <option value="critical">Critical priority</option>
              </select>
              <Button type="submit" disabled={busy}>
                {busy ? <Spinner /> : null} Add task
              </Button>
            </div>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              placeholder="Optional URL or action notes"
              className="rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-accent"
            />
          </form>
        </Card>

        <Card>
          <h2 className="font-semibold">Your tasks ({tasks.length})</h2>
          {tasks.length === 0 ? (
            <p className="mt-2 text-sm text-muted">No remediation tasks yet.</p>
          ) : (
            <ul className="mt-3 grid gap-2">
              {tasks.map((t) => (
                <li key={t.id} className="rounded-lg border border-border bg-background p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge tone={severityTone(t.priority)}>{t.priority}</Badge>
                      <span className={t.status === "done" ? "text-sm line-through text-muted" : "text-sm font-medium"}>
                        {t.title}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void removeTask(t.id)}
                      className="text-xs text-red-400 hover:underline"
                    >
                      Delete
                    </button>
                  </div>
                  {t.notes ? <p className="mt-1 text-xs text-muted">{t.notes}</p> : null}
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {(["todo", "in_progress", "done", "dismissed"] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => void updateStatus(t.id, st)}
                        className={
                          "rounded-full border px-2.5 py-0.5 text-[11px] " +
                          (t.status === st
                            ? "border-accent bg-accent/15 text-accent"
                            : "border-border text-muted hover:text-foreground")
                        }
                      >
                        {st.replace("_", " ")}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="flex flex-col gap-4">
        <Card>
          <h2 className="font-semibold">Editable removal &amp; report templates</h2>
          <p className="mt-1 text-xs text-muted">
            Customize and copy these templates to send manually. ShadowID never sends external takedown
            or removal emails on your behalf.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {TEMPLATES.map((tpl) => (
              <button
                key={tpl.key}
                type="button"
                onClick={() => {
                  setActiveTemplate(tpl.key);
                  setTemplateDraft(tpl.body);
                }}
                className={
                  "rounded-lg border px-3 py-1.5 text-xs " +
                  (activeTemplate === tpl.key
                    ? "border-accent bg-accent/15 text-accent"
                    : "border-border bg-background text-muted hover:text-foreground")
                }
              >
                {tpl.title}
              </button>
            ))}
          </div>
          <textarea
            value={templateDraft}
            onChange={(e) => setTemplateDraft(e.target.value)}
            rows={10}
            className="mt-3 w-full rounded-lg border border-border bg-background p-3 font-mono text-xs outline-none focus:border-accent"
          />
          <div className="mt-2 flex items-center gap-3">
            <Button
              type="button"
              variant="secondary"
              onClick={async () => {
                await navigator.clipboard?.writeText(templateDraft);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
            >
              {copied ? "Copied!" : "Copy template"}
            </Button>
          </div>
        </Card>

        <Card>
          <h2 className="font-semibold">Account privacy checklist</h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-muted">
            {CHECKLIST.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
