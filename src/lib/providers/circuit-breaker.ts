/**
 * Per-provider circuit breaker to avoid hammering failing/rate-limited external APIs.
 */
interface BreakerState {
  failures: number;
  openedUntil: number;
}

const breakers = new Map<string, BreakerState>();

export class CircuitOpenError extends Error {
  constructor(provider: string) {
    super(`${provider} circuit breaker is open; skipping temporarily`);
  }
}

export function assertCircuitClosed(provider: string, now = Date.now()) {
  const s = breakers.get(provider);
  if (s && s.openedUntil > now) {
    throw new CircuitOpenError(provider);
  }
}

export function recordProviderSuccess(provider: string) {
  breakers.delete(provider);
}

export function recordProviderFailure(provider: string, threshold = 3, cooldownMs = 60_000, now = Date.now()) {
  const cur = breakers.get(provider) ?? { failures: 0, openedUntil: 0 };
  const failures = cur.failures + 1;
  breakers.set(provider, {
    failures,
    openedUntil: failures >= threshold ? now + cooldownMs : 0,
  });
}

export function resetCircuitsForTesting() {
  breakers.clear();
}
