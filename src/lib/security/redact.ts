const SECRET_PATTERNS = [
  /AIza[0-9A-Za-z\-_]{20,}/g,
  /sk-[A-Za-z0-9\-_]{16,}/g,
  /gsk_[A-Za-z0-9]{16,}/g,
  /tvly-[A-Za-z0-9\-_]{12,}/g,
  /shw_[A-Za-z0-9\-_]{16,}/g,
  /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi,
  /(password|secret|token|api_key|apikey)\s*[:=]\s*["']?[^\s"';,}]+/gi,
];

export function redactSensitive(input: string): string {
  let out = input;
  for (const re of SECRET_PATTERNS) {
    out = out.replace(re, "[REDACTED]");
  }
  return out;
}

export function sanitizeErrorMessage(err: unknown, maxLen = 400): string {
  const msg = err instanceof Error ? err.message : String(err);
  return redactSensitive(msg).slice(0, maxLen);
}

export const PRIVATE_NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0, must-revalidate",
  Pragma: "no-cache",
} as const;
