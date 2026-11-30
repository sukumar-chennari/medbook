import type { RateLimitStore } from '../../src/lib/rate-limit-store';

// A pretend Redis for tests: counters kept in a Map, with a clock we control.
// Same contract as the real store (add 1, return the count and the time left), so the
// limiter's LOGIC can be tested fast and without Redis. The real Redis behaviour
// (atomic counting, expiry) is tested separately in rate-limit.redis.test.ts.
export interface MemoryStore extends RateLimitStore {
  // Moves the clock forward, like waiting.
  advance(ms: number): void;
  readonly keys: string[];
}

export function createMemoryStore(): MemoryStore {
  let now = 0;
  const counters = new Map<string, { count: number; expiresAt: number }>();

  return {
    async hit(key, windowMs) {
      let entry = counters.get(key);
      if (!entry || entry.expiresAt <= now) {
        entry = { count: 0, expiresAt: now + windowMs };
        counters.set(key, entry);
      }
      entry.count += 1;
      return { count: entry.count, ttlMs: entry.expiresAt - now };
    },
    advance(ms) {
      now += ms;
    },
    get keys() {
      return [...counters.keys()];
    },
  };
}
