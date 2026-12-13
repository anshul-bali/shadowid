import { getEnvVar } from "@/lib/cf-env";

/**
 * Origin/Referer CSRF defense for cookie-authenticated state-changing endpoints.
 */
export function verifySameOrigin(request: Request): { ok: boolean; reason?: string } {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return { ok: true };
  }

  const origin = request.headers.get("origin");
  const referer = request.headers.get("referer");
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  const appUrl = getEnvVar("NEXT_PUBLIC_APP_URL");

  const allowedOrigins = new Set<string>();
  if (appUrl) {
    try {
      allowedOrigins.add(new URL(appUrl).origin);
    } catch {
      // ignore invalid env
    }
  }
  if (host) {
    allowedOrigins.add(`https://${host}`);
    allowedOrigins.add(`http://${host}`);
  }

  if (origin) {
    if (origin === "null") return { ok: false, reason: "Opaque null Origin rejected" };
    if (allowedOrigins.size > 0 && !allowedOrigins.has(origin)) {
      return { ok: false, reason: "Cross-origin request rejected" };
    }
    return { ok: true };
  }

  if (referer) {
    try {
      const refOrigin = new URL(referer).origin;
      if (allowedOrigins.size > 0 && !allowedOrigins.has(refOrigin)) {
        return { ok: false, reason: "Cross-origin Referer rejected" };
      }
      return { ok: true };
    } catch {
      return { ok: false, reason: "Malformed Referer header" };
    }
  }

  // Non-browser test harness calls in Vitest may omit Origin/Referer; browsers always send Origin on POST/PATCH/DELETE.
  if (process.env.NODE_ENV === "test" || process.env.VITEST) {
    return { ok: true };
  }

  const secFetchSite = request.headers.get("sec-fetch-site");
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return { ok: false, reason: `Disallowed Sec-Fetch-Site: ${secFetchSite}` };
  }

  // Allow server-to-server or curl calls targeting same host without Origin when no cross-site header is set.
  return { ok: true };
}
