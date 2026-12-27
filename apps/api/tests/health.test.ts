import request from 'supertest';
import { buildApp } from './helpers/session';

describe('GET /health', () => {
  it('returns 200 when every dependency is up', async () => {
    const app = buildApp({ healthChecks: { mongo: async () => true, redis: async () => true } });

    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.dependencies).toEqual({ mongo: 'up', redis: 'up' });
  });

  it('returns 503 and names the dependency that is down', async () => {
    const app = buildApp({ healthChecks: { mongo: async () => true, redis: async () => false } });

    const res = await request(app).get('/health');

    expect(res.status).toBe(503);
    expect(res.body.status).toBe('degraded');
    expect(res.body.dependencies).toEqual({ mongo: 'up', redis: 'down' });
  });

  it('treats a check that throws as down instead of crashing', async () => {
    const app = buildApp({
      healthChecks: {
        mongo: async () => {
          throw new Error('boom');
        },
      },
    });

    const res = await request(app).get('/health');

    expect(res.status).toBe(503);
    expect(res.body.dependencies.mongo).toBe('down');
  });
});

describe('unknown routes', () => {
  it('returns a JSON 404', async () => {
    const res = await request(buildApp()).get('/nope');

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});

describe('security headers', () => {
  it('asks for HTTPS on our own address only, not on every subdomain', async () => {
    const res = await request(buildApp()).get('/health');

    expect(res.headers['strict-transport-security']).toBe('max-age=31536000');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
  });
});
