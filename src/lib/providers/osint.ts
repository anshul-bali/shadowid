import dns from "node:dns/promises";
import net from "node:net";

export interface OsintHit {
  url: string;
  title: string;
  excerpt: string;
  source_type: string;
  query: string;
}

const UA = "ShadowID-OSINT/2.0 (+consent-based identity exposure review)";
const TIMEOUT_MS = 12_000;
const MAX_REDIRECTS = 5;
const MAX_HTML_BYTES = 300_000;
const MAX_JSON_BYTES = 512_000;

export const ALLOWED_SOURCE_HOSTS = new Set([
  "github.com",
  "api.github.com",
  "news.ycombinator.com",
  "hn.algolia.com",
  "en.wikipedia.org",
  "api.openalex.org",
  "openalex.org",
]);

function ipv4ToNum(ip: string): number {
  return ip.split(".").reduce((acc, oct) => (acc << 8) + Number(oct), 0) >>> 0;
}

function inCidr4(ip: string, base: string, bits: number): boolean {
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (ipv4ToNum(ip) & mask) === (ipv4ToNum(base) & mask);
}

export function isDisallowedIp(ip: string): boolean {
  const clean = ip.split("%")[0].toLowerCase();
  if (net.isIPv4(clean)) {
    return (
      inCidr4(clean, "0.0.0.0", 8) ||
      inCidr4(clean, "10.0.0.0", 8) ||
      inCidr4(clean, "100.64.0.0", 10) ||
      inCidr4(clean, "127.0.0.0", 8) ||
      inCidr4(clean, "169.254.0.0", 16) ||
      inCidr4(clean, "172.16.0.0", 12) ||
      inCidr4(clean, "192.0.0.0", 24) ||
      inCidr4(clean, "192.0.2.0", 24) ||
      inCidr4(clean, "192.168.0.0", 16) ||
      inCidr4(clean, "198.18.0.0", 15) ||
      inCidr4(clean, "198.51.100.0", 24) ||
      inCidr4(clean, "203.0.113.0", 24) ||
      inCidr4(clean, "224.0.0.0", 4) ||
      inCidr4(clean, "240.0.0.0", 4)
    );
  }
  if (net.isIPv6(clean)) {
    if (clean === "::" || clean === "::1") return true;
    if (clean.startsWith("fc") || clean.startsWith("fd")) return true;
    if (clean.startsWith("fe8") || clean.startsWith("fe9") || clean.startsWith("fea") || clean.startsWith("feb")) {
      return true;
    }
    if (clean.startsWith("ff")) return true;
    if (clean.startsWith("::ffff:")) {
      const mapped = clean.slice("::ffff:".length);
      if (net.isIPv4(mapped)) return isDisallowedIp(mapped);
    }
    return false;
  }
  return true;
}

export async function validateSafePublicHttpsUrl(rawUrl: string): Promise<URL | null> {
  let u: URL;
  try {
    u = new URL(rawUrl);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password) return null;
  if (u.port && u.port !== "443") return null;
  const host = u.hostname.toLowerCase();
  if (!ALLOWED_SOURCE_HOSTS.has(host)) return null;
  if (net.isIP(host)) return null;

  try {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    if (records.length === 0) return null;
    for (const r of records) {
      if (isDisallowedIp(r.address)) return null;
    }
  } catch {
    return null;
  }
  return u;
}

async function readBoundedText(res: Response, maxBytes: number): Promise<string | null> {
  if (!res.body) return null;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  try {
    while (bytes < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = value.subarray(0, maxBytes - bytes);
      bytes += chunk.byteLength;
      text += decoder.decode(chunk, { stream: true });
    }
    text += decoder.decode();
    return text;
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export async function safeFetch(url: string, headers: Record<string, string> = {}): Promise<Response | null> {
  let current = url;
  for (let hop = 0; hop < MAX_REDIRECTS; hop++) {
    const u = await validateSafePublicHttpsUrl(current);
    if (!u) return null;
    const res = await fetch(u.toString(), {
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "user-agent": UA, accept: "*/*", ...headers },
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      await res.body?.cancel();
      if (!loc) return null;
      current = new URL(loc, u).toString();
      continue;
    }
    return res;
  }
  return null;
}

function decode(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

function stripTags(html: string): string {
  return decode(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/\s+/g, " ")
    .trim();
}

function metaContent(html: string, attr: string, value: string): string | null {
  const patterns = [
    new RegExp(`<meta[^>]+${attr}=["']${value}["'][^>]*content=["']([^"']*)["']`, "i"),
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+${attr}=["']${value}["']`, "i"),
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m) return decode(m[1]);
  }
  return null;
}

export async function fetchProfileHit(url: string): Promise<OsintHit | null> {
  try {
    const res = await safeFetch(url);
    if (!res || !res.ok) return null;
    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("text/html")) {
      await res.body?.cancel();
      return null;
    }
    const html = await readBoundedText(res, MAX_HTML_BYTES);
    if (!html) return null;
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = stripTags(titleMatch?.[1] ?? "").slice(0, 200) || url;
    const description =
      metaContent(html, "property", "og:description") ??
      metaContent(html, "name", "description") ??
      "";
    const excerpt = (description || stripTags(html).slice(0, 600)).slice(0, 900);
    return { url, title, excerpt, source_type: "profile", query: "submitted profile link" };
  } catch {
    return null;
  }
}

async function readBoundedJson<T>(res: Response): Promise<T | null> {
  const txt = await readBoundedText(res, MAX_JSON_BYTES);
  if (!txt) return null;
  try {
    return JSON.parse(txt) as T;
  } catch {
    return null;
  }
}

export async function githubUserHit(handle: string): Promise<OsintHit | null> {
  const clean = handle.replace(/^@/, "").trim();
  if (!clean || !/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37})$/.test(clean)) return null;
  try {
    const res = await safeFetch(`https://api.github.com/users/${encodeURIComponent(clean)}`, {
      accept: "application/vnd.github+json",
    });
    if (!res || !res.ok) return null;
    const d = await readBoundedJson<Record<string, unknown>>(res);
    if (!d) return null;
    const parts = [
      d.name ? `name: ${d.name}` : null,
      d.bio ? `bio: ${d.bio}` : null,
      d.company ? `company: ${d.company}` : null,
      d.location ? `location: ${d.location}` : null,
      d.blog ? `blog: ${d.blog}` : null,
      typeof d.public_repos === "number" ? `public_repos: ${d.public_repos}` : null,
      typeof d.followers === "number" ? `followers: ${d.followers}` : null,
      d.created_at ? `joined: ${d.created_at}` : null,
    ].filter(Boolean);
    return {
      url: String(d.html_url ?? `https://github.com/${clean}`),
      title: `GitHub profile: ${clean}`,
      excerpt: parts.join(" · ").slice(0, 900),
      source_type: "github",
      query: `github user ${clean}`,
    };
  } catch {
    return null;
  }
}

export async function hackerNewsHits(name: string): Promise<OsintHit[]> {
  try {
    const res = await safeFetch(
      `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(name)}&hitsPerPage=3&tags=story`
    );
    if (!res || !res.ok) return [];
    const d = await readBoundedJson<{ hits?: Record<string, unknown>[] }>(res);
    if (!d) return [];
    return (d.hits ?? []).flatMap((h) => {
      const objectID = String(h.objectID ?? "");
      const url = String(h.url ?? "") || (objectID ? `https://news.ycombinator.com/item?id=${objectID}` : "");
      const title = String(h.title ?? "");
      if (!url || !title) return [];
      return [
        {
          url,
          title: title.slice(0, 200),
          excerpt: `Hacker News story · ${h.points ?? 0} points · ${h.num_comments ?? 0} comments · ${h.created_at ?? ""}`.slice(0, 400),
          source_type: "hackernews",
          query: `hackernews ${name}`,
        },
      ];
    });
  } catch {
    return [];
  }
}

export async function wikipediaHits(name: string): Promise<OsintHit[]> {
  try {
    const res = await safeFetch(
      `https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=3&srsearch=${encodeURIComponent(name)}`
    );
    if (!res || !res.ok) return [];
    const d = await readBoundedJson<{ query?: { search?: { title: string; snippet: string; pageid: number }[] } }>(res);
    if (!d) return [];
    return (d.query?.search ?? []).map((s) => ({
      url: `https://en.wikipedia.org/?curid=${s.pageid}`,
      title: s.title.slice(0, 200),
      excerpt: stripTags(s.snippet).slice(0, 600),
      source_type: "wikipedia",
      query: `wikipedia ${name}`,
    }));
  } catch {
    return [];
  }
}

export async function openAlexHits(name: string): Promise<OsintHit[]> {
  try {
    const res = await safeFetch(
      `https://api.openalex.org/authors?search=${encodeURIComponent(name)}&per-page=3`
    );
    if (!res || !res.ok) return [];
    const d = await readBoundedJson<{
      results?: {
        display_name?: string;
        works_count?: number;
        cited_by_count?: number;
        orcid?: string | null;
        id?: string;
        last_known_institutions?: { display_name?: string }[];
      }[];
    }>(res);
    if (!d) return [];
    return (d.results ?? []).flatMap((a) => {
      const url = a.orcid || a.id;
      if (!url || !a.display_name) return [];
      const insts = (a.last_known_institutions ?? [])
        .map((i) => i.display_name)
        .filter(Boolean)
        .join(", ");
      return [
        {
          url,
          title: `OpenAlex author: ${a.display_name}`.slice(0, 200),
          excerpt: `${a.works_count ?? 0} works · ${a.cited_by_count ?? 0} citations${insts ? ` · institutions: ${insts}` : ""}`.slice(0, 600),
          source_type: "openalex",
          query: `openalex ${name}`,
        },
      ];
    });
  } catch {
    return [];
  }
}

export interface OsintLogEntry {
  source: string;
  query: string;
  result_count: number;
  outcome: "ok" | "empty" | "failed";
  duration_ms: number;
  detail?: string;
}

export interface AuxOsintResult {
  hits: OsintHit[];
  log: OsintLogEntry[];
}

export async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const lanes = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const idx = next++;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(lanes);
  return results;
}

export async function collectAuxOsint(name: string, handles: string[]): Promise<AuxOsintResult> {
  const sources: { source: string; query: string; run: () => Promise<OsintHit[] | OsintHit | null> }[] = [
    { source: "hackernews", query: name, run: () => hackerNewsHits(name) },
    { source: "wikipedia", query: name, run: () => wikipediaHits(name) },
    { source: "openalex", query: name, run: () => openAlexHits(name) },
    ...handles.slice(0, 3).map((h) => ({
      source: "github",
      query: h,
      run: () => githubUserHit(h),
    })),
  ];

  const hits: OsintHit[] = [];
  const log: OsintLogEntry[] = [];

  await runWithConcurrency(sources, 3, async (src) => {
    const t0 = performance.now();
    try {
      const value = await src.run();
      const found = Array.isArray(value) ? value : value ? [value] : [];
      hits.push(...found);
      log.push({
        source: src.source,
        query: src.query,
        result_count: found.length,
        outcome: found.length > 0 ? "ok" : "empty",
        duration_ms: Math.round(performance.now() - t0),
      });
    } catch (err) {
      log.push({
        source: src.source,
        query: src.query,
        result_count: 0,
        outcome: "failed",
        duration_ms: Math.round(performance.now() - t0),
        detail: String(err).slice(0, 200),
      });
    }
  });

  return { hits, log };
}
