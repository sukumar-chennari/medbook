import type { RateLimits } from '../../src/config/rate-limits';
import type { AuthConfig } from '../../src/services/token.service';
import { createMemoryStore } from './memory-store';

// Token settings for tests. The secret is a fake that exists only in test code.
export const testAuthConfig: AuthConfig = {
  accessSecret: 'test-access-secret-that-is-at-least-32-chars',
  accessTtlMinutes: 15,
  refreshTtlDays: 7,
  secureCookies: false,
};

// Most tests log in and register many times from the same address. Real limits would block
// them, so by default tests get limits too high to reach. The rate limit tests ask for real ones.
const unlimited = { limit: 1_000_000, windowSeconds: 60 };
export const unlimitedRateLimits: RateLimits = {
  login: unlimited,
  register: unlimited,
  refresh: unlimited,
  search: unlimited,
  invite: unlimited,
};

export function testRateLimitDeps() {
  return { rateLimitStore: createMemoryStore(), rateLimits: unlimitedRateLimits };
}
