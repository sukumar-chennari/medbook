import pino from 'pino';
import request from 'supertest';
import { createApp } from '../src/app';
import { defaultRateLimits } from '../src/config/rate-limits';
import { DoctorProfile } from '../src/models/doctor-profile';
import { Slot, type SlotStatus } from '../src/models/slot';
import { User } from '../src/models/user';
import { testAuthConfig } from './helpers/config';
import { clearTestDb, DB_START_TIMEOUT_MS, startTestDb, stopTestDb } from './helpers/db';
import { makeDoctor } from './helpers/doctors';
import { createMemoryStore } from './helpers/memory-store';
import { buildApp } from './helpers/session';

const app = buildApp();

beforeAll(async () => {
  await startTestDb();
  await Promise.all([User.init(), DoctorProfile.init()]);
}, DB_START_TIMEOUT_MS);

afterEach(clearTestDb);
afterAll(stopTestDb);

const names = (res: request.Response) => res.body.doctors.map((d: { name: string }) => d.name);

// Three doctors used by most tests: two cardiologists and one skin doctor.
async function seedThree() {
  await makeDoctor({ name: 'Anika Rao', speciality: 'Cardiology', consultationFee: 800 });
  await makeDoctor({ name: 'Vikram Sethi', speciality: 'Cardiology', consultationFee: 1000 });
  await makeDoctor({ name: 'Meera Nair', speciality: 'Dermatology', consultationFee: 600 });
}

// A slot starting this many hours from now (negative = in the past).
async function makeSlot(doctorId: string, hours: number, status: SlotStatus = 'free') {
  const start = new Date(Date.now() + hours * 3_600_000);
  await Slot.create({ doctorId, start, end: new Date(start.getTime() + 1_800_000), status });
  return start.toISOString();
}

describe('nextFreeAt: when a doctor can next be booked', () => {
  it('is the earliest free slot in the future, skipping past, booked and blocked ones', async () => {
    const id = await makeDoctor({ name: 'Anika Rao' });
    await makeSlot(id, -2);
    await makeSlot(id, 1, 'booked');
    await makeSlot(id, 2, 'blocked');
    await makeSlot(id, 30); // created before the earlier one, so insertion order cannot help
    const earliest = await makeSlot(id, 5);

    const list = await request(app).get('/doctors');
    const one = await request(app).get(`/doctors/${id}`);

    expect(list.body.doctors[0].nextFreeAt).toBe(earliest);
    expect(one.body.doctor.nextFreeAt).toBe(earliest);
  });

  it('never mixes up doctors, and is null for one with nothing free', async () => {
    const anika = await makeDoctor({ name: 'Anika Rao' });
    const meera = await makeDoctor({ name: 'Meera Nair' });
    const vikram = await makeDoctor({ name: 'Vikram Sethi' });
    const anikaNext = await makeSlot(anika, 9);
    const vikramNext = await makeSlot(vikram, 3);
    await makeSlot(meera, 4, 'booked');

    const res = await request(app).get('/doctors');

    expect(res.body.doctors.map((d: { nextFreeAt: string | null }) => d.nextFreeAt)).toEqual([
      anikaNext,
      null,
      vikramNext,
    ]);
  });
});

describe('GET /doctors', () => {
  it('lists doctors sorted by name, with only public fields, and needs no login', async () => {
    await seedThree();

    const res = await request(app).get('/doctors');

    expect(res.status).toBe(200);
    expect(names(res)).toEqual(['Anika Rao', 'Meera Nair', 'Vikram Sethi']);
    expect(res.body).toMatchObject({ page: 1, limit: 20, total: 3 });
    expect(Object.keys(res.body.doctors[0]).sort()).toEqual([
      'bio',
      'consultationFee',
      'id',
      'name',
      'nextFreeAt',
      'speciality',
    ]);
    expect(JSON.stringify(res.body)).not.toMatch(/@|passwordHash|email/);
  });

  it('finds doctors by part of the name, ignoring capital letters', async () => {
    await seedThree();

    const res = await request(app).get('/doctors?q=RAO');

    expect(names(res)).toEqual(['Anika Rao']);
  });

  it('finds doctors by part of the speciality', async () => {
    await seedThree();

    const res = await request(app).get('/doctors?q=cardio');

    expect(names(res)).toEqual(['Anika Rao', 'Vikram Sethi']);
  });

  it('searches name OR speciality with the same q', async () => {
    await seedThree();
    // A doctor whose NAME contains "cardio", although their speciality is something else.
    await makeDoctor({ name: 'Cardio Singh', speciality: 'Orthopedics' });

    const res = await request(app).get('/doctors?q=cardio');

    // Two match through their speciality (Cardiology), one through their name.
    expect(names(res)).toEqual(['Anika Rao', 'Cardio Singh', 'Vikram Sethi']);
  });

  it('narrows by speciality, and combines with q (both must match)', async () => {
    await seedThree();

    const bySpeciality = await request(app).get('/doctors?speciality=derma');
    const both = await request(app).get('/doctors?q=vikram&speciality=cardiology');
    const mismatch = await request(app).get('/doctors?q=vikram&speciality=derma');

    expect(names(bySpeciality)).toEqual(['Meera Nair']);
    expect(names(both)).toEqual(['Vikram Sethi']);
    expect(names(mismatch)).toEqual([]);
  });

  it('returns an empty list, not an error, when nothing matches', async () => {
    await seedThree();

    const res = await request(app).get('/doctors?q=zzzz');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ doctors: [], total: 0 });
  });

  it('pages through results without repeating or skipping anyone', async () => {
    for (const name of ['Doc A', 'Doc B', 'Doc C', 'Doc D', 'Doc E']) await makeDoctor({ name });

    const page1 = await request(app).get('/doctors?limit=2&page=1');
    const page2 = await request(app).get('/doctors?limit=2&page=2');
    const page3 = await request(app).get('/doctors?limit=2&page=3');
    const page4 = await request(app).get('/doctors?limit=2&page=4');

    expect(names(page1)).toEqual(['Doc A', 'Doc B']);
    expect(names(page2)).toEqual(['Doc C', 'Doc D']);
    expect(names(page3)).toEqual(['Doc E']);
    expect(names(page4)).toEqual([]);
    expect(page1.body.total).toBe(5); // total counts ALL matches, not just this page
    expect(page4.body.total).toBe(5);
  });

  it('keeps the page order stable when several doctors share a name', async () => {
    for (let i = 0; i < 4; i++) await makeDoctor({ name: 'Same Name' });

    const ids = new Set<string>();
    for (const page of [1, 2]) {
      const res = await request(app).get(`/doctors?limit=2&page=${page}`);
      res.body.doctors.forEach((d: { id: string }) => ids.add(d.id));
    }

    expect(ids.size).toBe(4); // four different doctors across two pages
  });

  it.each([
    ['limit above the maximum', 'limit=51'],
    ['limit of zero', 'limit=0'],
    ['page of zero', 'page=0'],
    ['a page that is not a number', 'page=abc'],
    ['an empty search', 'q='],
    ['a search that is too long', `q=${'a'.repeat(101)}`],
  ])('rejects %s with a 400', async (_label, query) => {
    const res = await request(app).get(`/doctors?${query}`);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  describe('search text is treated as plain text, never as a pattern or a command', () => {
    it('matches special characters literally', async () => {
      await seedThree();

      expect((await request(app).get('/doctors?q=.*')).body.total).toBe(0); // ".*" is not "anything"
      expect((await request(app).get('/doctors?q=(')).status).toBe(200); // "(" does not crash
      expect((await request(app).get('/doctors?q=[a-z]')).body.total).toBe(0);
    });

    it('is not slowed down by a pattern built to freeze regular expressions', async () => {
      await seedThree();
      const started = Date.now();

      const res = await request(app).get(`/doctors?q=${encodeURIComponent('(a+)+$')}`);

      expect(res.status).toBe(200);
      expect(Date.now() - started).toBeLessThan(2000);
    });

    it('never lets a query-string trick become a MongoDB operator', async () => {
      await seedThree();

      // If "q[$eq]=Cardiology" were passed on as an operator, only 2 doctors would match.
      const res = await request(app).get('/doctors?q[$eq]=Cardiology&speciality[$ne]=Cardiology');

      expect([200, 400]).toContain(res.status);
      if (res.status === 200) expect(res.body.total).toBe(3); // ignored, as if not sent
    });
  });

  it('is rate limited per IP', async () => {
    await seedThree();
    const limited = createApp({
      logger: pino({ level: 'silent' }),
      corsOrigin: 'http://localhost:5173',
      healthChecks: {},
      auth: testAuthConfig,
      rateLimitStore: createMemoryStore(),
      rateLimits: { ...defaultRateLimits, search: { limit: 2, windowSeconds: 60 } },
    });

    const statuses: number[] = [];
    for (let i = 0; i < 3; i++) statuses.push((await request(limited).get('/doctors')).status);

    expect(statuses).toEqual([200, 200, 429]);
  });
});

describe('GET /doctors/:id', () => {
  it('returns one doctor by id', async () => {
    const id = await makeDoctor({ name: 'Anika Rao', speciality: 'Cardiology', bio: 'Hearts.' });

    const res = await request(app).get(`/doctors/${id}`);

    expect(res.status).toBe(200);
    expect(res.body.doctor).toEqual({
      id,
      name: 'Anika Rao',
      speciality: 'Cardiology',
      bio: 'Hearts.',
      consultationFee: 500,
      nextFreeAt: null,
    });
  });

  it('returns 404 for an id that looks right but does not exist', async () => {
    const res = await request(app).get('/doctors/65f1c0a8e4b0a1b2c3d4e5f6');

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('DOCTOR_NOT_FOUND');
  });

  it('returns 404 for a user who is not a doctor, so patients are never exposed here', async () => {
    const patient = await User.create({
      name: 'Asha Patient',
      email: 'asha@example.com',
      passwordHash: 'not-a-real-hash',
    });

    const res = await request(app).get(`/doctors/${patient.id}`);

    expect(res.status).toBe(404);
  });

  it('returns 400, not a crash, for an id that is not 24 hex characters', async () => {
    for (const bad of ['abc', '123', 'zzzzzzzzzzzzzzzzzzzzzzzz', '%24ne']) {
      const res = await request(app).get(`/doctors/${bad}`);
      expect([bad, res.status]).toEqual([bad, 400]);
    }
  });
});
