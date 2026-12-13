import type { EvidenceRow, ScanRow } from "@/lib/types";

export interface HistoryDiffItem {
  url: string;
  title: string;
  source_type: string;
  latest_evidence_id: string;
  latest_match_status: EvidenceRow["match_status"];
  resolution_status: "open" | "resolved" | "mitigated";
  first_seen_at: string;
  last_seen_at: string;
  seen_count: number;
  category: "resolved" | "newly_observed" | "previously_observed" | "not_retrieved";
}

export function computeExposureHistoryDiff(
  scans: ScanRow[],
  allEvidence: EvidenceRow[]
): {
  latestScan: ScanRow | null;
  priorScansCount: number;
  items: HistoryDiffItem[];
} {
  const completed = scans
    .filter((s) => s.status === "completed")
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  const latestScan = completed[0] ?? null;
  if (!latestScan) {
    return { latestScan: null, priorScansCount: 0, items: [] };
  }

  const priorScanIds = new Set(completed.slice(1).map((s) => s.id));
  const byUrl = new Map<string, EvidenceRow[]>();

  for (const e of allEvidence) {
    const norm = e.url.trim();
    const list = byUrl.get(norm) ?? [];
    list.push(e);
    byUrl.set(norm, list);
  }

  const items: HistoryDiffItem[] = [];
  for (const [url, rows] of byUrl) {
    rows.sort((a, b) => b.retrieved_at.localeCompare(a.retrieved_at));
    const latest = rows[0];
    const inLatest = rows.some((r) => r.scan_id === latestScan.id);
    const inPrior = rows.some((r) => priorScanIds.has(r.scan_id));
    const isResolved = rows.some((r) => r.resolution_status === "resolved" || r.resolution_status === "mitigated");
    const resolutionStatus = rows.find((r) => r.resolution_status && r.resolution_status !== "open")?.resolution_status ?? "open";

    let category: HistoryDiffItem["category"];
    if (isResolved) category = "resolved";
    else if (inLatest && !inPrior) category = "newly_observed";
    else if (inLatest && inPrior) category = "previously_observed";
    else category = "not_retrieved";

    items.push({
      url,
      title: latest.title,
      source_type: latest.source_type,
      latest_evidence_id: latest.id,
      latest_match_status: latest.match_status,
      resolution_status: resolutionStatus,
      first_seen_at: rows[rows.length - 1].retrieved_at,
      last_seen_at: latest.retrieved_at,
      seen_count: new Set(rows.map((r) => r.scan_id)).size,
      category,
    });
  }

  return { latestScan, priorScansCount: priorScanIds.size, items };
}
