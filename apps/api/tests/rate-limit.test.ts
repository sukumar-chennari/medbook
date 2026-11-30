import express from 'express';
import pino from 'pino';
import pinoHttp from 'pino-http';
import request from 'supertest';
import type { RateLimitStore } from '../src/lib/rate-limit-store';
import { errorHandler } from '../src/middleware/error-handler';
import { rateLimit } from '../src/middleware/rate-limit';
import { createMemoryStore } from './helpers/memory-store';

// A tiny app with two limited routes. Limit: 3 requests per 60 seconds.
function miniApp(options: { store: RateLimitStore; trustProxy?: number; timeoutMs?: number }) {
  const app = express();
  if (options.trustProxy) app.set('trust proxy', options.trustProxy);
  app.use(pinoHttp({ logger: pino({ level: 'silent' }) }));
  const limiter = (name: string) =>
    rateLimit({
      store: options.store,
      timeoutMs: options.timeoutMs,
      name,
      limit: 3,
      windowSeconds: 60,
    });
  app.get('/a', limiter('a'), (_req, res) => void res.json({ ok: true }));
  app.get('/b', limiter('b'), (_req, res) => void res.json({ ok: true }));
  app.use(errorHandler);
  return app;
}

describe('rateLimit middleware', () => {
  it('allows the limit, then blocks the next request with 429 and Retry-After', async () => {
    const app = miniApp({ store: createMemoryStore() });

    for (let i = 0; i < 3; i++) expect((await request(app).get('/a')).status).toBe(200);
    const blocked = await request(app).get('/a');

    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(Number(blocked.headers['retry-after'])).toBeLessThanOrEqual(60);
  });

  it('tells the client where it stands with RateLimit headers', async () => {
    const app = miniApp({ store: createMemoryStore() });

    const first = await request(app).get('/a');
    const second = await request(app).get('/a');

    expect(first.headers['ratelimit-limit']).toBe('3');
    expect(first.headers['ratelimit-remaining']).toBe('2');
    expect(second.headers['ratelimit-remaining']).toBe('1');
    expect(Number(first.headers['ratelimit-reset'])).toBeLessThanOrEqual(60);
  });

  it('counts down Retry-After as time passes', async () => {
    const store = createMemoryStore();
    const app = miniApp({ store });
    for (let i = 0; i < 3; i++) await request(app).get('/a');

    store.advance(45_000);
    const blocked = await request(app).get('/a');

    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBe('15');
  });

  it('lets the visitor back in once the window has passed', async () => {
    const store = createMemoryStore();
    const app = miniApp({ store });
    for (let i = 0; i < 4; i++) await request(app).get('/a'); // the 4th is blocked

    store.advance(60_000);

    expect((await request(app).get('/a')).status).toBe(200);
  });

  it('keeps a separate counter for each limiter name', async () => {
    const app = miniApp({ store: createMemoryStore() });
    for (let i = 0; i < 4; i++) await request(app).get('/a'); // /a is now blocked

    expect((await request(app).get('/a')).status).toBe(429);
    expect((await request(app).get('/b')).status).toBe(200);
  });

  it('keeps a separate counter for each IP address (behind a trusted proxy)', async () => {
    const app = miniApp({ store: createMemoryStore(), trustProxy: 1 });
    for (let i = 0; i < 4; i++) await request(app).get('/a').set('X-Forwarded-For', '1.1.1.1');

    expect((await request(app).get('/a').set('X-Forwarded-For', '1.1.1.1')).status).toBe(429);
    expect((await request(app).get('/a').set('X-Forwarded-For', '2.2.2.2')).status).toBe(200);
  });

  it('ignores a faked X-Forwarded-For header when no proxy is trusted', async () => {
    const app = miniApp({ store: createMemoryStore() }); // trust proxy is OFF
    for (let i = 0; i < 3; i++) await request(app).get('/a').set('X-Forwarded-For', `9.9.9.${i}`);

    // An attacker rotates the header, hoping for a fresh counter each time. It must not work.
    const res = await request(app).get('/a').set('X-Forwarded-For', '8.8.8.8');

    expect(res.status).toBe(429);
  });

  it('writes the IPv4 address plainly, without the ::ffff: prefix', async () => {
    const store = createMemoryStore();
    await request(miniApp({ store })).get('/a');

    expect(store.keys).toHaveLength(1);
    expect(store.keys[0]).toMatch(/^rl:a:/);
    expect(store.keys[0]).not.toContain('::ffff:');
  });

  describe('when the store (Redis) has a problem it fails OPEN', () => {
    it('lets requests through if the store throws', async () => {
      const broken: RateLimitStore = {
        hit: async () => {
          throw new Error('connection refused');
        },
      };

      const res = await request(miniApp({ store: broken })).get('/a');

      expect(res.status).toBe(200);
    });

    it('stops waiting and lets the request through if the store hangs', async () => {
      const hanging: RateLimitStore = { hit: () => new Promise(() => {}) };
      const started = Date.now();

      const res = await request(miniApp({ store: hanging, timeoutMs: 50 })).get('/a');

      expect(res.status).toBe(200);
      expect(Date.now() - started).toBeLessThan(1000);
    });
  });
});
