"use client";

import { useState } from "react";
import { Button } from "@/components/ui";

export function ReportActions({
  reportId,
  defaultMinimize,
}: {
  reportId: string;
  defaultMinimize: boolean;
}) {
  const [minimize, setMinimize] = useState(defaultMinimize);

  async function downloadJson() {
    const res = await fetch(`/api/reports/${reportId}?minimize=${minimize ? "1" : "0"}`, {
      cache: "no-store",
    });
    if (!res.ok) return;
    const data = await res.json();
    const payload = minimize
      ? {
          ...data,
          evidence: (data.evidence ?? []).map((e: Record<string, unknown>) => ({
            id: e.id,
            title: e.title,
            url: e.url,
            source_type: e.source_type,
            match_status: e.match_status,
            retrieved_at: e.retrieved_at,
          })),
          documents: (data.documents ?? []).map((d: Record<string, unknown>) => ({
            id: d.id,
            original_filename: d.original_filename,
            status: d.status,
          })),
        }
      : data;

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `shadowid-report-${reportId.slice(0, 8)}${minimize ? "-minimized" : ""}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="no-print flex flex-wrap items-center gap-3">
      <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
        <input
          type="checkbox"
          checked={minimize}
          onChange={(e) => setMinimize(e.target.checked)}
          className="size-3.5 accent-violet-500"
        />
        Minimize sensitive excerpts in export
      </label>
      <Button type="button" variant="secondary" onClick={() => void downloadJson()}>
        Export JSON
      </Button>
      <Button type="button" variant="secondary" onClick={() => window.print()}>
        Print / Save PDF
      </Button>
    </div>
  );
}
