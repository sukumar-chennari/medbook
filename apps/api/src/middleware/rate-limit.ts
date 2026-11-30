import type { Request, RequestHandler } from 'express';
import { AppError } from '../lib/errors';
import type { RateLimitStore } from '../lib/rate-limit-store';

export interface RateLimitOptions {
  store: RateLimitStore;
  // A short label for this limiter ("login"), so different endpoints keep separate counters.
  name: string;
  // How many requests are allowed...
  limit: number;
  // ...in each window of this many seconds.
  windowSeconds: number;
  // If Redis does not answer within this time, we stop waiting (see "fail open" below).
  timeoutMs?: number;
}

// Who is the visitor? Their IP address. Two small details:
//  - "::ffff:1.2.3.4" is just how Node writes the IPv4 address 1.2.3.4, so strip the prefix.
//  - req.ip is only the real visitor if Express is told how many proxies (like Nginx) stand in
//    front of it ("trust proxy", set in app.ts). Otherwise everyone would share Nginx's IP.
function visitorKey(req: Request): string {
  return (req.ip ?? 'unknown').replace(/^::ffff:/, '');
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`rate limit store timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Guard 3: "Slow down."  Put it BEFORE the route's real work:
//   router.post('/login', loginLimiter, handler)
// so a blocked visitor costs us almost nothing (no password hashing, no database).
export function rateLimit(options: RateLimitOptions): RequestHandler {
  const { store, name, limit, windowSeconds, timeoutMs = 500 } = options;

  return async (req, res, next) => {
    const key = `rl:${name}:${visitorKey(req)}`;

    let count: number;
    let ttlMs: number;
    try {
      ({ count, ttlMs } = await withTimeout(store.hit(key, windowSeconds * 1000), timeoutMs));
    } catch (err) {
      // FAIL OPEN: if Redis is down or slow, let the request through instead of locking
      // every user out of logging in. We lose brute-force protection while Redis is down,
      // which is why this is logged loudly (and /health also reports redis as down).
      // The opposite choice ("fail closed") would turn a Redis outage into a full login outage.
      req.log.error({ err: (err as Error).message, limiter: name }, 'rate limiter unavailable');
      next();
      return;
    }

    const secondsLeft = Math.max(1, Math.ceil(ttlMs / 1000));
    // Headers from the IETF "RateLimit" draft, so clients can see where they stand.
    res.setHeader('RateLimit-Limit', limit);
    res.setHeader('RateLimit-Remaining', Math.max(0, limit - count));
    res.setHeader('RateLimit-Reset', secondsLeft);

    if (count > limit) {
      res.setHeader('Retry-After', secondsLeft);
      throw new AppError(
        429,
        'RATE_LIMITED',
        `Too many requests. Try again in ${secondsLeft} seconds`,
      );
    }
    next();
  };
}
