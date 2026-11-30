import type { Redis } from 'ioredis';

// A "store" is anywhere we can keep counters. The limiter only needs one operation:
// "someone with this key just made a request: add 1 and tell me the count and the time left".
// Keeping it this small lets tests use a fake store and production use Redis.
export interface RateLimitStore {
  hit(key: string, windowMs: number): Promise<{ count: number; ttlMs: number }>;
}

// INCR and PEXPIRE must happen as ONE step. If they were two separate commands and the server
// crashed (or another request slipped in) between them, a counter could be left with no expiry
// and that visitor would be blocked forever. A Lua script runs atomically inside Redis:
// nothing else can run in the middle of it.
const HIT_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  -- Safety net: a counter without an expiry would never reset. Give it one.
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return { count, ttl }
`;

export class RedisRateLimitStore implements RateLimitStore {
  constructor(private readonly redis: Redis) {}

  async hit(key: string, windowMs: number): Promise<{ count: number; ttlMs: number }> {
    const [count, ttlMs] = (await this.redis.eval(HIT_SCRIPT, 1, key, windowMs)) as [
      number,
      number,
    ];
    return { count, ttlMs };
  }
}
