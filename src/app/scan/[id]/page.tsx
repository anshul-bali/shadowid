"use client";

import { useCallback, useEffect, useState, use } from "react";
import Link from "next/link";
import { Badge, Button, Card, ErrorState, Spinner } from "@/components/ui";
import type { ScanJobRow, ScanRow } from "@/lib/types";

const STAGES = [
  { key: "collecting", label: "Collecting public evidence", detail: "Allowlisted profiles, Tavily, GitHub, Wikipedia, HN, OpenAlex" },
  { key: "researching", label: "Research Agent", detail: "Extracts identity exposure signals citing saved evidence" },
  { key: "matching", label: "Match Agent", detail: "Requires verbatim quotes to confirm matches; flags possible impersonation" },
  { key: "reporting", label: "Report Agent + Shadow Score", detail: "Deterministic score + narrative explanation" },
] as const;

export default function ScanProgressPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [scan, setScan] = useState<ScanRow | null>(null);
  const [job, setJob] = useState<ScanJobRow | null>(null);
  const [reportId, setReportId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/scans/${id}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.scan) {
        setLoadError(data.error ?? "Failed to load scan");
        return null;
      }
      setLoadError(null);
      setScan(data.scan as ScanRow);
      setJob((data.job as ScanJobRow) ?? null);
      setReportId(data.report_id ?? null);
      return data.scan as ScanRow;
    } catch {
      setLoadError("Unable to reach server. Check your connection and retry.");
      return null;
    }
  }, [id]);

  useEffect(() => {
    let active = true;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let es: EventSource | null = null;

    fetch(`/api/scans/${id}`, { cache: "no-store" })
      .then(async (res) => ({ ok: res.ok, data: await res.json().catch(() => ({})) }))
      .then(({ ok, data }) => {
        if (!active) return;
        if (!ok || !data.scan) {
          setLoadError(data.error ?? "Failed to load scan");
          return;
        }
        setLoadError(null);
        const initial = data.scan as ScanRow;
        setScan(initial);
        setJob((data.job as ScanJobRow) ?? null);
        setReportId(data.report_id ?? null);

        if (initial.status === "completed" || initial.status === "failed" || initial.status === "cancelled") {
          return;
        }
        if (typeof EventSource !== "undefined") {
          es = new EventSource(`/api/scans/${id}/stream`);
          es.onmessage = (ev) => {
            if (!active) return;
            try {
              const payload = JSON.parse(ev.data);
              if (payload.scan) setScan(payload.scan);
              if (payload.job) setJob(payload.job);
              if (payload.report_id) setReportId(payload.report_id);
              const st = payload.scan?.status;
              if (st === "completed" || st === "failed" || st === "cancelled") {
                es?.close();
              }
            } catch {
              // ignore malformed event
            }
          };
          es.onerror = () => {
            es?.close();
            if (!pollTimer && active) {
              pollTimer = setInterval(() => void load(), 3000);
            }
          };
        } else {
          pollTimer = setInterval(() => void load(), 3000);
        }
      })
      .catch(() => {
        if (active) setLoadError("Unable to reach server. Check your connection and retry.");
      });

    return () => {
      active = false;
      es?.close();
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [id, load]);

  async function runAction(action: "cancel" | "retry") {
    setActionBusy(true);
    setLoadError(null);
    const res = await fetch(`/api/scans/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const data = await res.json().catch(() => ({}));
    setActionBusy(false);
    if (!res.ok) {
      setLoadError(data.error ?? `Could not ${action} scan`);
      return;
    }
    await load();
  }

  if (loadError && !scan) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-10">
        <ErrorState message={loadError} onRetry={() => void load()} />
      </div>
    );
  }

  if (!scan) {
    return (
      <div className="mx-auto flex max-w-2xl items-center gap-3 px-4 py-16 text-muted">
        <Spinner className="text-accent" /> Loading scan…
      </div>
    );
  }

  const activeIndex = STAGES.findIndex((s) => s.key === scan.stage);
  const failed = scan.status === "failed";
  const completed = scan.status === "completed";
  const cancelled = scan.status === "cancelled";

  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Scan: {scan.subject_name}</h1>
          <p className="text-sm text-muted">
            Started {new Date(scan.created_at).toLocaleString()} · persistent background queue
            {job ? ` · attempt ${job.attempt_count}/${job.max_attempts}` : ""}
          </p>
        </div>
        {completed ? (
          <Badge tone="green">Completed</Badge>
        ) : failed ? (
          <Badge tone="red">Failed</Badge>
        ) : cancelled ? (
          <Badge tone="neutral">Cancelled</Badge>
        ) : (
          <Badge tone="violet">{scan.status === "pending" ? "Queued" : "Running"}</Badge>
        )}
      </div>

      {loadError ? (
        <Card className="mt-4">
          <ErrorState message={loadError} onRetry={() => void load()} />
        </Card>
      ) : null}

      <Card className="mt-6">
        <ol className="flex flex-col gap-4">
          {STAGES.map((stage, i) => {
            const state = completed
              ? "done"
              : failed || cancelled
              ? i < activeIndex
                ? "done"
                : i === activeIndex
                ? "failed"
                : "todo"
              : i < activeIndex
              ? "done"
              : i === activeIndex
              ? "active"
              : "todo";
            return (
              <li key={stage.key} className="flex items-start gap-3">
                <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border text-xs">
                  {state === "done" ? (
                    <span className="text-emerald-400">✓</span>
                  ) : state === "failed" ? (
                    <span className="text-red-400">✕</span>
                  ) : state === "active" ? (
                    <Spinner className="size-3 text-accent" />
                  ) : (
                    <span className="text-muted">{i + 1}</span>
                  )}
                </span>
                <div>
                  <p className={state === "todo" ? "text-sm text-muted" : "text-sm font-medium"}>{stage.label}</p>
                  <p className="text-xs text-muted">{stage.detail}</p>
                </div>
              </li>
            );
          })}
        </ol>

        {!completed && !failed && !cancelled ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <p className="flex items-center gap-2 text-xs text-muted">
              <Spinner className="size-3 text-accent" />
              {scan.stage_detail ?? "Waiting for worker…"} You may close this tab and return later.
            </p>
            <Button variant="danger" disabled={actionBusy} onClick={() => void runAction("cancel")}>
              Cancel scan
            </Button>
          </div>
        ) : null}
      </Card>

      {failed || cancelled ? (
        <Card className="mt-4 border-red-500/30 bg-red-500/5">
          <p className="text-sm font-medium text-red-400">
            {cancelled ? "Scan was cancelled." : "The scan failed — nothing was fabricated."}
          </p>
          {scan.error ? <p className="mt-1 break-words text-sm text-muted">{scan.error}</p> : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button onClick={() => void runAction("retry")} disabled={actionBusy}>
              {actionBusy ? <Spinner /> : null} Retry from checkpoint
            </Button>
            <Button href="/dashboard" variant="secondary">Back to dashboard</Button>
          </div>
        </Card>
      ) : null}

      {completed && reportId ? (
        <Card className="mt-4 border-emerald-500/30 bg-emerald-500/5">
          <p className="text-sm font-medium text-emerald-400">
            Scan complete{scan.shadow_score !== null ? ` — experimental Shadow Score: ${scan.shadow_score}/100` : ""}.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button href={`/reports/${reportId}`}>View saved report</Button>
            <Button href="/history" variant="secondary">Exposure history</Button>
            <Button href="/dashboard" variant="secondary">Dashboard</Button>
          </div>
        </Card>
      ) : null}

      <p className="mt-6 text-center text-xs text-muted">
        <Link href="/dashboard" className="underline">Back to dashboard</Link>
      </p>
    </div>
  );
}
