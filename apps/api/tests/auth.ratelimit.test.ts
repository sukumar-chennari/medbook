import argon2 from 'argon2';
import pino from 'pino';
import request from 'supertest';
import { createApp } from '../src/app';
import { defaultRateLimits } from '../src/config/rate-limits';
import { RefreshToken } from '../src/models/refresh-token';
import { User } from '../src/models/user';
import { testAuthConfig } from './helpers/config';
import { clearTestDb, DB_START_TIMEOUT_MS, startTestDb, stopTestDb } from './helpers/db';
import { createMemoryStore, type MemoryStore } from './helpers/memory-store';
import { account } from './helpers/session';

// Unlike the other auth tests, this app uses the REAL limits from config/rate-limits.ts.
let store: MemoryStore;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  await startTestDb();
  await User.init();
  await RefreshToken.init();
}, DB_START_TIMEOUT_MS);

beforeEach(() => {
  store = createMemoryStore();
  app = createApp({
    logger: pino({ level: 'silent' }),
    corsOrigin: 'http://localhost:5173',
    healthChecks: {},
    auth: testAuthConfig,
    rateLimitStore: store,
    rateLimits: defaultRateLimits,
  });
});

afterEach(async () => {
  jest.restoreAllMocks();
  await clearTestDb();
});
afterAll(stopTestDb);

const login = (password: string) =>
  request(app).post('/auth/login').send({ email: account.email, password });

async function registerAccount() {
  expect((await request(app).post('/auth/register').send(account)).status).toBe(201);
}

describe('rate limits on the real auth routes', () => {
  it('blocks the 6th login attempt in a minute, even with the CORRECT password', async () => {
    await registerAccount();

    for (let i = 0; i < 5; i++) {
      expect((await login('wrong-password')).status).toBe(401);
    }
    const sixth = await login(account.password); // right password, but too many attempts

    expect(sixth.status).toBe(429);
    expect(sixth.body.error.code).toBe('RATE_LIMITED');
    expect(sixth.headers['retry-after']).toBeDefined();
    expect(sixth.body.accessToken).toBeUndefined();
    expect(await RefreshToken.countDocuments()).toBe(0);
  });

  it('rejects a blocked attempt before any password hashing happens', async () => {
    await registerAccount();
    for (let i = 0; i < 5; i++) await login('wrong-password');
    const verify = jest.spyOn(argon2, 'verify');

    await login(account.password);

    expect(verify).not.toHaveBeenCalled(); // blocked visitors cost us almost nothing
  });

  it('lets the user try again after the window passes', async () => {
    await registerAccount();
    for (let i = 0; i < 6; i++) await login('wrong-password');

    store.advance(60_000);

    expect((await login(account.password)).status).toBe(200);
  });

  it('counts successful logins too, and reports the remaining attempts', async () => {
    await registerAccount();

    const first = await login(account.password);

    expect(first.status).toBe(200);
    expect(first.headers['ratelimit-limit']).toBe('5');
    expect(first.headers['ratelimit-remaining']).toBe('4');
  });

  it('keeps login, register and the rest independent', async () => {
    await registerAccount();
    for (let i = 0; i < 6; i++) await login('wrong-password'); // login is now blocked

    const register = await request(app)
      .post('/auth/register')
      .send({ ...account, email: 'second@example.com' });
    const health = await request(app).get('/health');

    expect(register.status).toBe(201);
    expect(health.status).toBe(200); // not limited at all
  });

  it('limits registrations to 10 per hour per IP', async () => {
    for (let i = 0; i < 10; i++) {
      const res = await request(app)
        .post('/auth/register')
        .send({ ...account, email: `person${i}@example.com` });
      expect(res.status).toBe(201);
    }

    const eleventh = await request(app)
      .post('/auth/register')
      .send({ ...account, email: 'person11@example.com' });

    expect(eleventh.status).toBe(429);
    expect(await User.countDocuments()).toBe(10);
  });
});
