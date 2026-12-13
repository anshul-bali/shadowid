import { getEnvVar, type ScanStageMessage } from "@/lib/cf-env";
import type { D1DataStore } from "@/lib/db/d1";
import type { DataStore, NewEvidenceInput, NewSearchLogInput } from "@/lib/db/interface";
import { collectAuxOsint, fetchProfileHit, runWithConcurrency } from "@/lib/providers/osint";
import { tavilySearch } from "@/lib/providers/tavily";
import { computeShadowScore } from "@/lib/score";
import { sanitizeErrorMessage } from "@/lib/security/redact";
import type { ScanJobRow, ScanRow, ScanStage } from "@/lib/types";
import { runMatchAnalysis } from "./match";
import { runReportAgent } from "./report";
import { runResearchAgent } from "./research";

const MAX_QUERIES = 4;
const MAX_EVIDENCE_ROWS = 60;

export function computeBackoffSeconds(attempt: number): number {
  const base = Math.min(120, 10 * Math.pow(2, Math.max(0, attempt - 1)));
  const jitter = Math.floor(Math.random() * 5);
  return base + jitter;
}

function buildQueries(scan: ScanRow): string[] {
  const queries = [`"${scan.subject_name}"`];
  for (const handle of scan.handles.slice(0, 2)) {
    queries.push(`"${scan.subject_name}" ${handle}`);
  }
  if (scan.context) {
    queries.push(`"${scan.subject_name}" ${scan.context.split(/\s+/).slice(0, 4).join(" ")}`);
  }
  return [...new Set(queries)].slice(0, MAX_QUERIES);
}

class FencedAbortError extends Error {
  constructor() {
    super("Job lease expired, cancelled, or consent withdrawn");
  }
}

async function assertNotFenced(db: DataStore, jobId: string, leaseToken: string) {
  if (await db.isJobFenced(jobId, leaseToken)) {
    throw new FencedAbortError();
  }
}

async function stageCollect(db: DataStore, scan: ScanRow, job: ScanJobRow, leaseToken: string) {
  const okStart = await db.updateScanStageFenced(scan.id, scan.user_id, job.id, leaseToken, {
    status: "running",
    stage: "collecting",
    stage_detail: "Collecting public sources (profiles, Tavily, GitHub, Wikipedia, HN, OpenAlex)",
  });
  if (!okStart) throw new FencedAbortError();

  const queries = buildQueries(scan);
  const seen = new Set<string>();
  const rows: NewEvidenceInput[] = [];
  const log: NewSearchLogInput[] = [];

  const push = (hit: {
    url: string;
    title: string;
    excerpt?: string | null;
    source_type: string;
    query?: string | null;
    relevance?: number | null;
  }) => {
    if (!hit.url || seen.has(hit.url) || rows.length >= MAX_EVIDENCE_ROWS) return;
    seen.add(hit.url);
    rows.push({
      url: hit.url,
      title: (hit.title || hit.url).slice(0, 300),
      excerpt: hit.excerpt?.slice(0, 1200) ?? null,
      source_type: hit.source_type,
      query: hit.query ?? null,
      relevance: typeof hit.relevance === "number" ? hit.relevance : null,
      retrieved_at: new Date().toISOString(),
    });
  };

  // Bounded concurrency across submitted profile links, Tavily queries, and key-free OSINT.
  const [profileHits, tavilyBundles, aux] = await Promise.all([
    runWithConcurrency(scan.profile_links.slice(0, 5), 2, async (link) => {
      const t0 = performance.now();
      const hit = await fetchProfileHit(link);
      return { link, hit, durationMs: Math.round(performance.now() - t0) };
    }),
    runWithConcurrency(queries, 2, async (q) => {
      const t0 = performance.now();
      try {
        const results = await tavilySearch(q);
        return { q, results, error: null as string | null, durationMs: Math.round(performance.now() - t0) };
      } catch (err) {
        return {
          q,
          results: [],
          error: sanitizeErrorMessage(err, 250),
          durationMs: Math.round(performance.now() - t0),
        };
      }
    }),
    collectAuxOsint(scan.subject_name, scan.handles).catch((err) => ({
      hits: [],
      log: [
        {
          source: "aux_osint",
          query: scan.subject_name,
          result_count: 0,
          outcome: "failed" as const,
          duration_ms: 0,
          detail: sanitizeErrorMessage(err, 200),
        },
      ],
    })),
  ]);

  await assertNotFenced(db, job.id, leaseToken);

  for (const p of profileHits) {
    if (p.hit) {
      push({ ...p.hit, relevance: 1 });
      log.push({ source: "profile", query: p.link, result_count: 1, outcome: "ok", duration_ms: p.durationMs, detail: null });
    } else {
      log.push({
        source: "profile",
        query: p.link,
        result_count: 0,
        outcome: "failed",
        duration_ms: p.durationMs,
        detail: "Could not retrieve page (blocked, offline, or non-HTML)",
      });
    }
  }

  for (const tb of tavilyBundles) {
    if (tb.error) {
      log.push({
        source: "tavily",
        query: tb.q,
        result_count: 0,
        outcome: "failed",
        duration_ms: tb.durationMs,
        detail: tb.error,
      });
    } else {
      for (const r of tb.results) {
        push({ url: r.url, title: r.title, excerpt: r.content, source_type: "web", query: tb.q, relevance: r.score });
      }
      log.push({
        source: "tavily",
        query: tb.q,
        result_count: tb.results.length,
        outcome: tb.results.length > 0 ? "ok" : "empty",
        duration_ms: tb.durationMs,
        detail: null,
      });
    }
  }

  for (const hit of aux.hits) {
    push({ url: hit.url, title: hit.title, excerpt: hit.excerpt, source_type: hit.source_type, query: hit.query, relevance: 0.5 });
  }
  for (const entry of aux.log) {
    log.push({
      source: entry.source,
      query: entry.query,
      result_count: entry.result_count,
      outcome: entry.outcome,
      duration_ms: entry.duration_ms,
      detail: entry.detail ?? null,
    });
  }

  const saved = await db.saveEvidenceAndSearchLogFenced(scan.id, scan.user_id, job.id, leaseToken, rows, log);
  if (!saved) throw new FencedAbortError();

  const webCount = rows.filter((r) => r.source_type === "web").length;
  const auxCount = rows.length - webCount;
  await db.updateScanStageFenced(scan.id, scan.user_id, job.id, leaseToken, {
    stage: "researching",
    stage_detail: `${rows.length} public page(s) saved (${auxCount} direct/OSINT, ${webCount} web search) across ${log.length} queries`,
  });
}

function hasAnyConfiguredAiProvider(): boolean {
  return Boolean(
    getEnvVar("GOOGLE_AI_API_KEY") ||
      getEnvVar("DEEPSEEK_API_KEY") ||
      getEnvVar("OPENAI_API_KEY") ||
      getEnvVar("GROQ_API_KEY")
  );
}

async function stageResearch(db: DataStore, scan: ScanRow, job: ScanJobRow, leaseToken: string) {
  const ok = await db.updateScanStageFenced(scan.id, scan.user_id, job.id, leaseToken, {
    stage: "researching",
    stage_detail: "Research Agent reviewing retrieved public evidence",
  });
  if (!ok) throw new FencedAbortError();

  const evidence = await db.getEvidenceForScan(scan.user_id, scan.id);
  let findings: Awaited<ReturnType<typeof runResearchAgent>> = [];
  let fallbackUsed = false;

  try {
    findings = await runResearchAgent(scan, evidence);
  } catch (err) {
    if (hasAnyConfiguredAiProvider()) throw err;
    fallbackUsed = true;
    findings = evidence.slice(0, 10).map((ev) => ({
      finding_type: "identity_signal" as const,
      title: `Public ${ev.source_type} reference: ${ev.title.slice(0, 120)}`,
      description: `Collected from ${ev.url} while AI narrative synthesis is unconfigured; flagged for human review.`,
      severity: "low" as const,
      confidence: Math.max(0.25, Math.min(0.65, ev.relevance ?? 0.45)),
      needs_review: true,
      evidence_ids: [ev.id],
    }));
  }

  const saved = await db.saveFindingsFenced(
    scan.id,
    scan.user_id,
    job.id,
    leaseToken,
    "research",
    findings.map((f) => ({
      finding_type: f.finding_type,
      title: f.title,
      description: f.description,
      severity: f.severity,
      confidence: f.confidence,
      needs_review: f.needs_review,
      evidence_ids: f.evidence_ids,
      data: fallbackUsed ? { deterministic_fallback: true } : {},
    }))
  );
  if (!saved) throw new FencedAbortError();

  await db.updateScanStageFenced(scan.id, scan.user_id, job.id, leaseToken, {
    stage: "matching",
    stage_detail: fallbackUsed
      ? `${findings.length} deterministic OSINT signal(s) recorded (AI keys unconfigured)`
      : `${findings.length} research finding(s) recorded`,
  });
}

async function stageMatch(db: DataStore, scan: ScanRow, job: ScanJobRow, leaseToken: string) {
  const ok = await db.updateScanStageFenced(scan.id, scan.user_id, job.id, leaseToken, {
    stage: "matching",
    stage_detail: "Match Agent checking verbatim attribution and connections",
  });
  if (!ok) throw new FencedAbortError();

  const evidence = await db.getEvidenceForScan(scan.user_id, scan.id);
  let classifications: Awaited<ReturnType<typeof runMatchAnalysis>>["classifications"] = [];
  let findings: Awaited<ReturnType<typeof runMatchAnalysis>>["findings"] = [];

  try {
    const out = await runMatchAnalysis(scan, evidence);
    classifications = out.classifications;
    findings = out.findings;
  } catch (err) {
    if (hasAnyConfiguredAiProvider()) throw err;
    classifications = evidence.map((ev) => ({
      evidence_id: ev.id,
      status: "possible" as const,
      matching_quotes: [],
      conflicting_quotes: [],
      reasoning: "Conservative deterministic classification (external AI provider not configured; confirm or reject manually).",
      similarity: Math.max(0.2, Math.min(0.6, ev.relevance ?? 0.4)),
    }));
    findings = [];
  }

  const applied = await db.applyMatchClassificationsFenced(
    scan.id,
    scan.user_id,
    job.id,
    leaseToken,
    classifications.map((c) => ({
      evidence_id: c.evidence_id,
      status: c.status,
      matching_quotes: c.matching_quotes,
      conflicting_quotes: c.conflicting_quotes,
      reasoning: c.reasoning || null,
      similarity: c.similarity,
    }))
  );
  if (!applied) throw new FencedAbortError();

  const saved = await db.saveFindingsFenced(
    scan.id,
    scan.user_id,
    job.id,
    leaseToken,
    "match",
    findings.map((f) => ({
      finding_type: f.finding_type,
      title: f.title,
      description: f.description,
      severity: f.severity,
      confidence: f.confidence,
      needs_review: f.needs_review,
      evidence_ids: f.evidence_ids,
      data: f.data,
    }))
  );
  if (!saved) throw new FencedAbortError();

  const confirmed = classifications.filter((c) => c.status === "confirmed").length;
  const possible = classifications.filter((c) => c.status === "possible").length;
  const rejected = classifications.filter((c) => c.status === "rejected").length;
  await db.updateScanStageFenced(scan.id, scan.user_id, job.id, leaseToken, {
    stage: "reporting",
    stage_detail: `Classified ${classifications.length} page(s): ${confirmed} confirmed, ${possible} possible, ${rejected} rejected`,
  });
}

async function stageReport(db: DataStore, scan: ScanRow, job: ScanJobRow, leaseToken: string) {
  const ok = await db.updateScanStageFenced(scan.id, scan.user_id, job.id, leaseToken, {
    stage: "reporting",
    stage_detail: "Computing deterministic Shadow Score and generating report",
  });
  if (!ok) throw new FencedAbortError();

  const [findings, documents, evidence] = await Promise.all([
    db.getFindingsForScan(scan.user_id, scan.id),
    db.getDocumentsForScan(scan.user_id, scan.id),
    db.getEvidenceForScan(scan.user_id, scan.id),
  ]);

  const { score, breakdown, uncertaintyNotes } = computeShadowScore(findings, documents, evidence);

  let narrative: string | null = null;
  let summary = "Scan completed. The Shadow Score and findings below are based solely on the saved evidence.";
  let narrativeError: string | null = null;
  let actions: { title: string; detail: string; priority: "low" | "medium" | "high" | "critical" }[] = [];

  try {
    const out = await runReportAgent(breakdown, score, findings, uncertaintyNotes);
    narrative = out.narrative;
    summary = out.summary;
    actions = out.recommended_actions;
  } catch (err) {
    narrativeError = sanitizeErrorMessage(err, 400);
  }

  const done = await db.upsertReportAndCompleteScanFenced(scan.id, scan.user_id, job.id, leaseToken, {
    shadow_score: score,
    score_breakdown: breakdown,
    summary,
    narrative,
    narrative_error: narrativeError,
    recommended_actions: actions,
    uncertainty_notes: uncertaintyNotes,
  });
  if (!done) throw new FencedAbortError();
}

const STAGE_ORDER: ScanStageMessage["stage"][] = [
  "collecting",
  "researching",
  "matching",
  "reporting",
];

async function runPipelineStage(
  db: DataStore,
  scan: ScanRow,
  job: ScanJobRow,
  leaseToken: string,
  stage: ScanStageMessage["stage"]
): Promise<void> {
  if (stage === "collecting") await stageCollect(db, scan, job, leaseToken);
  else if (stage === "researching") await stageResearch(db, scan, job, leaseToken);
  else if (stage === "matching") await stageMatch(db, scan, job, leaseToken);
  else if (stage === "reporting") await stageReport(db, scan, job, leaseToken);
}

function getNextQueueStage(stage: ScanStageMessage["stage"]): ScanStageMessage["stage"] | null {
  const idx = STAGE_ORDER.indexOf(stage);
  if (idx < 0 || idx + 1 >= STAGE_ORDER.length) return null;
  return STAGE_ORDER[idx + 1] ?? null;
}

export async function runJobPipeline(
  db: DataStore,
  job: ScanJobRow,
  options: { leaseSeconds?: number; heartbeatIntervalMs?: number } = {}
): Promise<{ outcome: "completed" | "fenced" | "requeued" | "failed" }> {
  const leaseSeconds = options.leaseSeconds ?? 120;
  const heartbeatIntervalMs = options.heartbeatIntervalMs ?? 25_000;
  const leaseToken = job.lease_token;
  if (!leaseToken) return { outcome: "fenced" };

  let fencedByHeartbeat = false;
  const timer = setInterval(() => {
    void db.heartbeatJob(job.id, leaseToken, leaseSeconds).then((alive) => {
      if (!alive) fencedByHeartbeat = true;
    }).catch(() => undefined);
  }, heartbeatIntervalMs);

  let currentStage: ScanStage = "collecting";
  try {
    const scan = await db.getScanForWorker(job.scan_id, job.user_id, job.id, leaseToken);
    if (!scan) return { outcome: "fenced" };
    if (scan.status === "completed") return { outcome: "completed" };

    const resumeFrom = scan.stage === "queued" ? "collecting" : scan.stage;
    const startIdx = Math.max(0, STAGE_ORDER.indexOf(resumeFrom as ScanStageMessage["stage"]));

    for (let i = startIdx; i < STAGE_ORDER.length; i++) {
      if (fencedByHeartbeat) throw new FencedAbortError();
      const stage = STAGE_ORDER[i];
      currentStage = stage;
      await runPipelineStage(db, scan, job, leaseToken, stage);
    }

    await db.recordAuditEvent({
      user_id: scan.user_id,
      event_type: "scan_completed",
      resource_type: "scans",
      resource_id: scan.id,
      outcome: "ok",
    });
    return { outcome: "completed" };
  } catch (err) {
    if (err instanceof FencedAbortError || fencedByHeartbeat) {
      return { outcome: "fenced" };
    }
    const msg = sanitizeErrorMessage(err, 500);
    const isPermanent = /401|403|not configured|CONSENT_WITHDRAWN/i.test(msg);
    const backoff = isPermanent ? 0 : computeBackoffSeconds(job.attempt_count);
    await db.failOrRequeueJobFenced(job.id, job.scan_id, job.user_id, leaseToken, currentStage, msg, backoff);
    return { outcome: job.attempt_count < job.max_attempts && backoff > 0 ? "requeued" : "failed" };
  } finally {
    clearInterval(timer);
  }
}

export async function runSingleQueueStage(
  db: DataStore,
  message: ScanStageMessage,
  queue: Queue<ScanStageMessage> | undefined,
  workerId: string,
  leaseSeconds = 90
): Promise<{ outcome: "completed" | "enqueued_next" | "requeued" | "failed" | "fenced"; delaySeconds?: number }> {
  let job: ScanJobRow | null = null;
  let scan: ScanRow | null = null;

  if ("acquireQueueStageLease" in db && typeof (db as D1DataStore).acquireQueueStageLease === "function") {
    const leased = await (db as D1DataStore).acquireQueueStageLease(
      message.jobId,
      message.scanId,
      message.userId,
      workerId,
      leaseSeconds
    );
    job = leased?.job ?? null;
    scan = leased?.scan ?? null;
  } else {
    const existing = await db.getScan(message.userId, message.scanId);
    if (existing?.job && existing.job.id === message.jobId) {
      if (existing.job.status === "queued") {
        const claimed = await db.claimNextJob(workerId, leaseSeconds);
        if (claimed && claimed.id === message.jobId) {
          job = claimed;
          scan = claimed.lease_token
            ? await db.getScanForWorker(message.scanId, message.userId, claimed.id, claimed.lease_token)
            : null;
        }
      } else if (existing.job.status === "running" && existing.job.lease_token) {
        job = existing.job;
        scan = await db.getScanForWorker(message.scanId, message.userId, existing.job.id, existing.job.lease_token);
      }
    }
  }

  if (!job || !scan || !job.lease_token) {
    return { outcome: "fenced" };
  }

  const leaseToken = job.lease_token;
  try {
    await runPipelineStage(db, scan, job, leaseToken, message.stage);

    const nextStage = getNextQueueStage(message.stage);
    if (nextStage) {
      if (queue) {
        await queue.send({
          type: "run_stage",
          scanId: scan.id,
          userId: scan.user_id,
          jobId: job.id,
          stage: nextStage,
        });
        return { outcome: "enqueued_next" };
      }
    } else {
      await db.recordAuditEvent({
        user_id: scan.user_id,
        event_type: "scan_completed",
        resource_type: "scans",
        resource_id: scan.id,
        outcome: "ok",
      });
    }

    return { outcome: "completed" };
  } catch (err) {
    if (err instanceof FencedAbortError) {
      return { outcome: "fenced" };
    }
    const msg = sanitizeErrorMessage(err, 500);
    const isPermanent = /401|403|not configured|CONSENT_WITHDRAWN/i.test(msg);
    const backoff = isPermanent ? 0 : computeBackoffSeconds(job.attempt_count);
    await db.failOrRequeueJobFenced(job.id, scan.id, scan.user_id, leaseToken, message.stage, msg, backoff);
    if (job.attempt_count < job.max_attempts && backoff > 0) {
      return { outcome: "requeued", delaySeconds: Math.min(60, backoff) };
    }
    return { outcome: "failed" };
  }
}
