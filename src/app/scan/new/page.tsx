"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Spinner } from "@/components/ui";
import { AUTHORITY_LABELS, CONSENT_STATEMENT } from "@/lib/consent";

export default function NewScanPage() {
  const router = useRouter();
  const [authorityBasis, setAuthorityBasis] = useState<"self_identity" | "authorized_representative">("self_identity");
  const [authorityAttested, setAuthorityAttested] = useState(false);
  const [consented, setConsented] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit = consented && authorityAttested;

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canSubmit) {
      setError("You must confirm both authority and consent before submitting a scan.");
      return;
    }
    setLoading(true);
    setError(null);
    const form = new FormData(e.currentTarget);
    const handles = String(form.get("handles") ?? "")
      .split(/[\n,]/)
      .map((h) => h.trim().replace(/^@/, ""))
      .filter(Boolean)
      .slice(0, 10);
    const profileLinks = String(form.get("profile_links") ?? "")
      .split(/[\n,]/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 10);

    const res = await fetch("/api/scans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subject_name: String(form.get("subject_name") ?? "").trim(),
        handles,
        profile_links: profileLinks,
        context: String(form.get("context") ?? "").trim() || null,
        authority_basis: authorityBasis,
        authority_attestation: authorityAttested,
        consent_granted: consented,
        consent_statement: CONSENT_STATEMENT,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.scan) {
      setError(data.error ?? "Failed to enqueue scan");
      setLoading(false);
      return;
    }
    router.push(`/scan/${data.scan.id}`);
  }

  const inputCls =
    "rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-accent disabled:opacity-50";

  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <h1 className="text-2xl font-bold">New privacy scan</h1>
      <p className="mt-1 text-sm text-muted">
        ShadowID runs authorized, single-subject exposure reviews using public sources only. Bulk searches,
        covert tracking, or unconsented third-party profiling are prohibited.
      </p>

      <Card className="mt-6 border-accent/30 bg-accent/5 flex flex-col gap-3">
        <div className="text-sm">
          <p className="font-semibold text-foreground">1. Authority &amp; scope</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {(["self_identity", "authorized_representative"] as const).map((key) => (
              <label
                key={key}
                className={
                  "flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs " +
                  (authorityBasis === key ? "border-accent bg-accent/15 text-foreground" : "border-border bg-background text-muted")
                }
              >
                <input
                  type="radio"
                  name="authority_basis"
                  checked={authorityBasis === key}
                  onChange={() => setAuthorityBasis(key)}
                  className="accent-violet-500"
                />
                {AUTHORITY_LABELS[key]}
              </label>
            ))}
          </div>
        </div>

        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            checked={authorityAttested}
            onChange={(e) => setAuthorityAttested(e.target.checked)}
            className="mt-1 size-4 accent-violet-500"
          />
          <span className="text-sm text-muted">
            <span className="font-semibold text-foreground">Authority attestation (required).</span> I attest
            that I am reviewing my own public identity or hold documented authorization from the subject.
          </span>
        </label>

        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            checked={consented}
            onChange={(e) => setConsented(e.target.checked)}
            className="mt-1 size-4 accent-violet-500"
          />
          <span className="text-sm">
            <span className="font-semibold text-foreground">Consent (required).</span>{" "}
            <span className="text-muted">{CONSENT_STATEMENT}</span>
          </span>
        </label>
      </Card>

      <Card className="mt-4">
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5 text-sm">
            Full name <span className="text-red-400">*</span>
            <input
              name="subject_name"
              required
              minLength={2}
              maxLength={120}
              disabled={!canSubmit}
              className={inputCls}
              placeholder="e.g. Alex Morgan"
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            Handles / usernames <span className="text-muted">(one per line, max 10)</span>
            <textarea
              name="handles"
              rows={3}
              disabled={!canSubmit}
              className={inputCls}
              placeholder={"alexm\ngithub.com/alexm"}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            HTTPS profile links <span className="text-muted">(allowlisted public sources, one URL per line)</span>
            <textarea
              name="profile_links"
              rows={3}
              disabled={!canSubmit}
              className={inputCls}
              placeholder={"https://github.com/alexm\nhttps://en.wikipedia.org/wiki/Example"}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            Additional context <span className="text-muted">(optional — helps disambiguate)</span>
            <input
              name="context"
              maxLength={1000}
              disabled={!canSubmit}
              className={inputCls}
              placeholder="e.g. software engineer based in Berlin"
            />
          </label>

          {error ? (
            <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-400">
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted">
              Runs in the persistent background worker — safe to close tab after queuing.
            </p>
            <Button type="submit" disabled={loading || !canSubmit}>
              {loading ? <Spinner /> : null} Enqueue scan
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
