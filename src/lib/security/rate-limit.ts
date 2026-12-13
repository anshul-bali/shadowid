import { getD1Database } from "@/lib/cf-env";

/**
 * Bounded in-memory sliding-window rate limiter (used in tests and single-isolate fallback),
 * plus D1-backed sliding-window rate limiter shared across Cloudflare Worker isolates.
 */
interface Bucket {
  timestamps: number[];
}

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 5_000;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
  now = Date.now()
): RateLimitResult {
  if (buckets.size > MAX_BUCKETS) {
    for (const [k, b] of buckets) {
      if (b.timestamps.length === 0 || b.timestamps[b.timestamps.length - 1] < now - windowMs) {
        buckets.delete(k);
      }
      if (buckets.size <= MAX_BUCKETS / 2) break;
    }
  }

  const bucket = buckets.get(key) ?? { timestamps: [] };
  const cutoff = now - windowMs;
  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

  if (bucket.timestamps.length >= maxRequests) {
    const oldest = bucket.timestamps[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    buckets.set(key, bucket);
    return { allowed: false, remaining: 0, retryAfterSeconds };
  }

  bucket.timestamps.push(now);
  buckets.set(key, bucket);
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - bucket.timestamps.length),
    retryAfterSeconds: 0,
  };
}

export async function checkRateLimitAsync(
  key: string,
  maxRequests: number,
  windowMs: number,
  now = Date.now()
): Promise<RateLimitResult> {
  const db = getD1Database();
  if (!db) {
    return checkRateLimit(key, maxRequests, windowMs, now);
  }

  try {
    const row = await db
      .prepare(`SELECT timestamps FROM rate_limits WHERE key = ?`)
      .bind(key)
      .first<{ timestamps: string }>();

    const cutoff = now - windowMs;
    let timestamps: number[] = [];
    if (row?.timestamps) {
      try {
        const parsed = JSON.parse(row.timestamps) as unknown;
        if (Array.isArray(parsed)) {
          timestamps = parsed.filter((n): n is number => typeof n === "number" && n > cutoff);
        }
      } catch {
        timestamps = [];
      }
    }

    if (timestamps.length >= maxRequests) {
      const oldest = timestamps[0] ?? now;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      return { allowed: false, remaining: 0, retryAfterSeconds };
    }

    timestamps.push(now);
    await db
      .prepare(
        `INSERT INTO rate_limits (key, timestamps, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           timestamps = excluded.timestamps,
           updated_at = excluded.updated_at`
      )
      .bind(key, JSON.stringify(timestamps), now)
      .run();

    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - timestamps.length),
      retryAfterSeconds: 0,
    };
  } catch {
    return checkRateLimit(key, maxRequests, windowMs, now);
  }
}

export function resetRateLimitsForTesting() {
  buckets.clear();
}

export function clientIpPrefix(request: Request): string {
  const fwd = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for") || "";
  const raw = fwd.split(",")[0]?.trim() || "unknown";
  if (raw.includes(".")) {
    const parts = raw.split(".");
    return parts.length === 4 ? `${parts[0]}.${parts[1]}.${parts[2]}.0/24` : "ipv4";
  }
  if (raw.includes(":")) {
    return `${raw.split(":").slice(0, 3).join(":")}::/48`;
  }
  return "unknown";
}
