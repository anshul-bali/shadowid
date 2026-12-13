"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Badge, Button, Card, Spinner } from "@/components/ui";
import type { HistoryDiffItem } from "@/lib/history";

const CATEGORY_INFO = {
  newly_observed: { label: "Newly observed", tone: "orange" as const },
  previously_observed: { label: "Previously observed", tone: "yellow" as const },
  not_retrieved: { label: "Not retrieved in latest scan", tone: "neutral" as const },
  resolved: { label: "Marked resolved / mitigated", tone: "green" as const },
};

export function ExposureHistoryClient({ initialItems }: { initialItems: HistoryDiffItem[] }) {
  const router = useRouter();
  const [items, setItems] = useState(initialItems);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | HistoryDiffItem["category"]>("all");

  async function setResolution(item: HistoryDiffItem, status: "open" | "resolved") {
    setBusyId(item.latest_evidence_id);
    const res = await fetch(`/api/evidence/${item.latest_evidence_id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resolution_status: status }),
    });
    setBusyId(null);
    if (res.ok) {
      setItems((prev) =>
        prev.map((x) =>
          x.latest_evidence_id === item.latest_evidence_id
            ? {
                ...x,
                resolution_status: status,
                category: status === "resolved" ? "resolved" : x.category === "resolved" ? "previously_observed" : x.category,
              }
            : x
        )
      );
      router.refresh();
    }
  }

  const visible = filter === "all" ? items : items.filter((i) => i.category === filter);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        {(["all", "newly_observed", "previously_observed", "not_retrieved", "resolved"] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setFilter(k)}
            className={
              "rounded-full border px-3 py-1 text-xs transition-colors " +
              (filter === k ? "border-accent bg-accent/15 text-accent" : "border-border bg-card text-muted hover:text-foreground")
            }
          >
            {k === "all" ? `All (${items.length})` : `${CATEGORY_INFO[k].label} (${items.filter((i) => i.category === k).length})`}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <Card>
          <p className="text-sm text-muted">No evidence items match this filter.</p>
        </Card>
      ) : (
        <div className="grid gap-3">
          {visible.map((item) => {
            const info = CATEGORY_INFO[item.category];
            return (
              <Card key={item.latest_evidence_id} className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={info.tone}>{info.label}</Badge>
                    <Badge tone="neutral">{item.source_type}</Badge>
                    <Badge tone="neutral">match: {item.latest_match_status}</Badge>
                    <span className="text-xs text-muted">seen in {item.seen_count} scan(s)</span>
                  </div>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 block truncate text-sm font-medium text-accent hover:underline"
                  >
                    {item.title}
                  </a>
                  <p className="truncate text-xs text-muted">{item.url}</p>
                  <p className="mt-1 text-[11px] text-zinc-500">
                    First seen {new Date(item.first_seen_at).toLocaleDateString()} · Last retrieved{" "}
                    {new Date(item.last_seen_at).toLocaleDateString()}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {item.resolution_status === "open" ? (
                    <Button
                      variant="secondary"
                      className="px-3 py-1.5 text-xs"
                      disabled={busyId === item.latest_evidence_id}
                      onClick={() => void setResolution(item, "resolved")}
                    >
                      {busyId === item.latest_evidence_id ? <Spinner /> : null} Mark resolved
                    </Button>
                  ) : (
                    <Button
                      variant="ghost"
                      className="px-3 py-1.5 text-xs"
                      disabled={busyId === item.latest_evidence_id}
                      onClick={() => void setResolution(item, "open")}
                    >
                      Reopen
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
