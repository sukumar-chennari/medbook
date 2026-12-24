import pino from 'pino';
import request from 'supertest';
import { createApp } from '../src/app';
import { defaultRateLimits } from '../src/config/rate-limits';
import { DoctorProfile } from '../src/models/doctor-profile';
import { Slot } from '../src/models/slot';
import { User } from '../src/models/user';
import { client, makePatient, tokenFor } from './helpers/admin';
import { testAuthConfig } from './helpers/config';
import { clearTestDb, DB_START_TIMEOUT_MS, startTestDb, stopTestDb } from './helpers/db';
import { createMemoryStore } from './helpers/memory-store';
import { buildApp, tokenFrom, withCookie } from './helpers/session';

const app = buildApp();
const admin = client(app);

beforeAll(async () => {
  await startTestDb();
  await Promise.all([User.init(), DoctorProfile.init(), Slot.init()]);
}, DB_START_TIMEOUT_MS);

afterEach(clearTestDb);
afterAll(stopTestDb);

const email = 'priya.das@example.com';
const password = 'priya-chose-this-one';

async function invite() {
  const res = await admin('post', '/admin/doctors', {
    name: 'Priya Das',
    email,
    speciality: 'Dentistry',
    consultationFee: 700,
  });
  return { id: res.body.doctor.id as string, token: res.body.invite.token as string };
}
const accept = (token: string, chosen = password) =>
  request(app).post('/auth/accept-invite').send({ token, password: chosen });
const login = (chosen = password) =>
  request(app).post('/auth/login').send({ email, password: chosen });

describe('POST /auth/accept-invite', () => {
  it('goes all the way: invite, own password, login, weekly hours, first booking', async () => {
    const { id, token } = await invite();

    const accepted = await accept(token);
    expect(accepted.status).toBe(200);
    expect(accepted.body.user).toMatchObject({ id, email, role: 'doctor' });
    expect(JSON.stringify(accepted.body)).not.toMatch(/hash|token/i);

    const session = await login();
    expect(session.status).toBe(200);
    const doctor = client(app, session.body.accessToken);
    const everyDay = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
      dayOfWeek,
      startTime: '10:00',
      endTime: '11:00',
    }));
    await doctor('put', '/doctors/me/availability', { windows: everyDay });

    const found = await request(app).get('/doctors?q=priya');
    expect(found.body.doctors[0]).toMatchObject({ id, nextFreeAt: expect.any(String) });
    const slots = await request(app).get(`/doctors/${id}/slots`);
    const booked = await client(app, tokenFor(await makePatient(), 'patient'))(
      'post',
      '/appointments',
      { slotId: slots.body.slots[0].id },
    );
    expect(booked.status).toBe(201);
    expect((await admin('get', `/admin/doctors/${id}`)).body.doctor).toMatchObject({
      status: 'active',
      inviteExpiresAt: null,
      upcomingVisits: 1,
    });
  });

  it('works once: the second person with the link gets nothing', async () => {
    const { token } = await invite();
    await accept(token);

    const again = await accept(token, 'somebody-elses-password');

    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('INVALID_INVITE');
    expect((await login()).status).toBe(200); // the first password still works
  });

  it('has one winner when the link is used five times at the same moment', async () => {
    const { token } = await invite();

    const results = await Promise.all([1, 2, 3, 4, 5].map((n) => accept(token, `password-${n}`)));

    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    const winner = results.findIndex((r) => r.status === 200) + 1;
    expect((await login(`password-${winner}`)).status).toBe(200);
  });

  it('refuses a link that is too old, made up, or for a switched-off doctor', async () => {
    const { id, token } = await invite();
    await admin('post', `/admin/doctors/${id}/deactivate`);
    expect((await accept(token)).body.error.code).toBe('INVALID_INVITE');
    await admin('post', `/admin/doctors/${id}/activate`);

    await User.updateOne({ _id: id }, { inviteExpiresAt: new Date(Date.now() - 1000) });

    expect((await accept(token)).body.error.code).toBe('INVALID_INVITE');
    expect((await accept('made-up')).body.error.code).toBe('INVALID_INVITE');
    expect((await User.findById(id).select('+passwordHash'))?.passwordHash).toBeUndefined();
  });

  it('checks the new password, and a weak one does not use up the link', async () => {
    const { token } = await invite();

    expect((await accept(token, 'short')).body.error.details[0].field).toBe('password');
    expect((await accept(token)).status).toBe(200);
  });

  it('is rate limited: the 6th try within a minute gets 429', async () => {
    const limited = createApp({
      logger: pino({ level: 'silent' }),
      corsOrigin: 'http://localhost:5173',
      healthChecks: {},
      auth: testAuthConfig,
      rateLimitStore: createMemoryStore(),
      rateLimits: defaultRateLimits,
    });
    const attempt = () =>
      request(limited).post('/auth/accept-invite').send({ token: 'guess', password });

    for (let i = 0; i < 5; i++) expect((await attempt()).status).toBe(400);
    expect((await attempt()).status).toBe(429);
  });
});

describe('POST /admin/doctors/:id/invite', () => {
  it('makes a new link and kills the old one, also after the old one expired', async () => {
    const { id, token: old } = await invite();
    await User.updateOne({ _id: id }, { inviteExpiresAt: new Date(Date.now() - 1000) });

    const renewed = await admin('post', `/admin/doctors/${id}/invite`);

    expect(renewed.status).toBe(200);
    expect(renewed.body.invite.token).not.toBe(old);
    expect((await accept(old)).status).toBe(400);
    expect((await accept(renewed.body.invite.token)).status).toBe(200);
  });

  it('cannot be used to take over an account that has a password', async () => {
    const { id, token } = await invite();
    await accept(token);

    const res = await admin('post', `/admin/doctors/${id}/invite`);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ALREADY_JOINED');
    expect((await login()).status).toBe(200);
  });

  it('explains when the doctor is off or unknown', async () => {
    const { id } = await invite();
    await admin('post', `/admin/doctors/${id}/deactivate`);

    expect((await admin('post', `/admin/doctors/${id}/invite`)).body.error.code).toBe('DOCTOR_OFF');
    const patient = await makePatient();
    expect((await admin('post', `/admin/doctors/${patient}/invite`)).status).toBe(404);
  });
});

describe('logging in', () => {
  it('never opens an invited account, not even with the throwaway password of the timing defence', async () => {
    await invite();

    for (const guess of ['this-password-is-never-used', 'undefined', password]) {
      const res = await login(guess);
      expect([guess, res.status, res.body.error?.code]).toEqual([
        guess,
        401,
        'INVALID_CREDENTIALS',
      ]);
    }
  });

  it('is refused while switched off, and only the right password learns why', async () => {
    const { id, token } = await invite();
    await accept(token);
    await admin('post', `/admin/doctors/${id}/deactivate`);

    const right = await login();
    const wrong = await login('wrong-password');

    expect([right.status, right.body.error.code]).toEqual([403, 'ACCOUNT_OFF']);
    expect(right.headers['set-cookie']).toBeUndefined();
    expect([wrong.status, wrong.body.error.code]).toEqual([401, 'INVALID_CREDENTIALS']);
    await admin('post', `/admin/doctors/${id}/activate`);
    expect((await login()).status).toBe(200);
  });

  it('ends an open session when the account is switched off, for good', async () => {
    const { id, token } = await invite();
    await accept(token);
    const refreshToken = tokenFrom(await login())!;
    const refresh = () => withCookie(request(app).post('/auth/refresh'), refreshToken);
    await admin('post', `/admin/doctors/${id}/deactivate`);
    await admin('post', `/admin/doctors/${id}/activate`);

    // Back on again, but the old session does not come back to life.
    expect((await refresh()).status).toBe(401);
  });

  it('refuses a refresh while switched off, even if ending the sessions had failed', async () => {
    const { id, token } = await invite();
    await accept(token);
    const refreshToken = tokenFrom(await login())!;
    await User.updateOne({ _id: id }, { active: false }); // the switch only, no session clean-up

    const res = await withCookie(request(app).post('/auth/refresh'), refreshToken);

    expect(res.status).toBe(401);
  });
});
