import { randomUUID } from 'node:crypto';
import express from 'express';
import { Redis } from 'ioredis';
import pino from 'pino';
import pinoHttp from 'pino-http';
import request from 'supertest';
import { RedisRateLimitStore } from '../src/lib/rate-limit-store';
import { errorHandler } from '../src/middleware/error-handler';
import { rateLimit } from '../src/middleware/rate-limit';

// These tests need a REAL Redis, because they check what Redis itself does (atomic counting,
// expiry). They run inside Docker (`make test`) and in GitHub Actions, where TEST_REDIS_URL is
// set. On a laptop without Redis they are skipped, and Jest says so.
const url = process.env.TEST_REDIS_URL;
const withRedis = url ? describe : describe.skip;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

withRedis('RedisRateLimitStore (real Redis)', () => {
  let redis: Redis;
  let store: RedisRateLimitStore;
  // Every key this file creates starts with a unique prefix, so tests never meet old data.
  const prefix = `rl-test:${randomUUID()}:`;
  const key = (name: string) => `${prefix}${name}`;

  beforeAll(() => {
    redis = new Redis(url!);
    store = new RedisRateLimitStore(redis);
  });

  afterAll(async () => {
    const keys = await redis.keys(`${prefix}*`);
    if (keys.length > 0) await redis.del(...keys);
    await redis.quit();
  });

  it('counts 1, 2, 3 and gives the counter an expiry on the first hit', async () => {
    const first = await store.hit(key('count'), 10_000);
    const second = await store.hit(key('count'), 10_000);
    const third = await store.hit(key('count'), 10_000);

    expect([first.count, second.count, third.count]).toEqual([1, 2, 3]);
    expect(first.ttlMs).toBeGreaterThan(0);
    expect(first.ttlMs).toBeLessThanOrEqual(10_000);
  });

  it('counts correctly when 50 requests arrive at the same instant', async () => {
    const results = await Promise.all(
      Array.from({ length: 50 }, () => store.hit(key('race'), 10_000)),
    );

    // Atomic counting: every request got its own number, none twice, none skipped.
    const counts = results.map((r) => r.count).sort((a, b) => a - b);
    expect(counts).toEqual(Array.from({ length: 50 }, (_unused, i) => i + 1));
  });

  it('does not extend the window with later hits (a fixed window)', async () => {
    const first = await store.hit(key('fixed'), 5_000);
    await sleep(300);
    const second = await store.hit(key('fixed'), 5_000);

    expect(second.ttlMs).toBeLessThan(first.ttlMs);
  });

  it('forgets the counter when the window ends', async () => {
    await store.hit(key('expires'), 200);
    await store.hit(key('expires'), 200);
    await sleep(350);

    const afterWindow = await store.hit(key('expires'), 200);

    expect(afterWindow.count).toBe(1);
  });

  it('repairs a counter that somehow has no expiry, so nobody is blocked forever', async () => {
    await redis.set(key('stuck'), '99'); // a counter with NO expiry: the dangerous case
    expect(await redis.pttl(key('stuck'))).toBe(-1);

    const result = await store.hit(key('stuck'), 10_000);

    expect(result.count).toBe(100);
    expect(result.ttlMs).toBeGreaterThan(0);
    expect(await redis.pttl(key('stuck'))).toBeGreaterThan(0);
  });

  it('blocks the 4th request through the real middleware, using real Redis', async () => {
    const app = express();
    app.use(pinoHttp({ logger: pino({ level: 'silent' }) }));
    app.get(
      '/limited',
      rateLimit({ store, name: `${prefix}e2e`, limit: 3, windowSeconds: 30 }),
      (_req, res) => void res.json({ ok: true }),
    );
    app.use(errorHandler);

    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await request(app).get('/limited')).status);

    expect(statuses).toEqual([200, 200, 200, 429]);
  });
});
