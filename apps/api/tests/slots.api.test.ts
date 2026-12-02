import { Types } from 'mongoose';
import request from 'supertest';
import {
  addClinicDays,
  clinicDateOf,
  formatClinicDate,
  parseClinicDate,
} from '../src/lib/clinic-time';
import { DoctorProfile } from '../src/models/doctor-profile';
import { Slot } from '../src/models/slot';
import { User } from '../src/models/user';
import { signAccessToken } from '../src/services/token.service';
import { testAuthConfig } from './helpers/config';
import { clearTestDb, DB_START_TIMEOUT_MS, startTestDb, stopTestDb } from './helpers/db';
import { makeDoctor } from './helpers/doctors';
import { buildApp } from './helpers/session';

const app = buildApp();

beforeAll(async () => {
  await startTestDb();
  await Promise.all([User.init(), DoctorProfile.init(), Slot.init()]);
}, DB_START_TIMEOUT_MS);

afterEach(clearTestDb);
afterAll(stopTestDb);

// These tests use the REAL clock, so they avoid depending on today's weekday: the doctor works
// every day from 00:00 to 23:30 (47 slots a day).
const everyDay = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
  dayOfWeek,
  startTime: '00:00',
  endTime: '23:30',
}));
const SLOTS_PER_FULL_DAY = 47;

const tokenFor = (id: string, role: 'doctor' | 'patient' | 'admin' = 'doctor') =>
  signAccessToken({ id, role }, testAuthConfig);
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const putWeek = (token: string, body: unknown) =>
  request(app)
    .put('/doctors/me/availability')
    .set(bearer(token))
    .send(body as object);

// The India-time hour and minute of a stored (UTC) moment, for checking the conversion.
const indiaMinuteOfDay = (d: Date) => (d.getUTCHours() * 60 + d.getUTCMinutes() + 330) % 1440;

describe('PUT /doctors/me/availability', () => {
  it('needs a login', async () => {
    const res = await request(app).put('/doctors/me/availability').send({ windows: [] });

    expect(res.status).toBe(401);
  });

  it('is for doctors only: patients and admins get 403', async () => {
    const id = await makeDoctor();

    for (const role of ['patient', 'admin'] as const) {
      const res = await putWeek(tokenFor(id, role), { windows: [] });
      expect([role, res.status]).toEqual([role, 403]);
    }
  });

  it('returns 404 for a doctor account that has no profile', async () => {
    const res = await putWeek(tokenFor(new Types.ObjectId().toString()), { windows: [] });

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('PROFILE_NOT_FOUND');
  });

  it('saves the week and makes the slots, converting Indian time correctly', async () => {
    const id = await makeDoctor();
    const week = [1, 2, 3, 4, 5].map((dayOfWeek) => ({
      dayOfWeek,
      startTime: '10:00',
      endTime: '13:00',
    }));

    const res = await putWeek(tokenFor(id), { windows: week });

    expect(res.status).toBe(200);
    expect(res.body.windows).toEqual(week);
    expect(res.body.slotsCreated).toBeGreaterThan(0);
    const slots = await Slot.find({ doctorId: id });
    expect(slots).toHaveLength(res.body.slotsCreated);
    for (const slot of slots) {
      const minute = indiaMinuteOfDay(slot.start);
      expect(minute).toBeGreaterThanOrEqual(600); // 10:00
      expect(minute).toBeLessThanOrEqual(750); // 12:30 is the last start
      const weekday = clinicDateOf(slot.start).dayOfWeek;
      expect(weekday).toBeGreaterThanOrEqual(1);
      expect(weekday).toBeLessThanOrEqual(5);
    }
  });

  it('can be read back with GET', async () => {
    const id = await makeDoctor();
    const week = [{ dayOfWeek: 3, startTime: '09:00', endTime: '10:30' }];
    await putWeek(tokenFor(id), { windows: week });

    const res = await request(app)
      .get('/doctors/me/availability')
      .set(bearer(tokenFor(id)));

    expect(res.status).toBe(200);
    expect(res.body.windows).toEqual(week);
  });

  it('changes only the logged-in doctor, never anybody else', async () => {
    const mine = await makeDoctor({ name: 'Doctor Mine' });
    const other = await makeDoctor({ name: 'Doctor Other' });

    await putWeek(tokenFor(mine), { windows: everyDay });

    expect(await Slot.countDocuments({ doctorId: other })).toBe(0);
    expect((await DoctorProfile.findOne({ userId: other }))?.weeklyAvailability).toHaveLength(0);
  });

  it('keeps booked slots when the week changes, and removes the old free ones', async () => {
    const id = await makeDoctor();
    await putWeek(tokenFor(id), { windows: everyDay });
    const held = (await Slot.findOne({ doctorId: id, start: { $gt: new Date() } }).sort({
      start: 1,
    }))!;
    await Slot.updateOne({ _id: held._id }, { status: 'booked' });

    await putWeek(tokenFor(id), { windows: [] });

    const left = await Slot.find({ doctorId: id });
    expect(left.map((s) => s.id)).toEqual([held.id]);
    expect(left[0].status).toBe('booked');
  });

  it('is repeatable: saving the same week twice leaves the same slots', async () => {
    const id = await makeDoctor();
    await putWeek(tokenFor(id), { windows: everyDay });
    const before = await Slot.countDocuments({ doctorId: id });

    await putWeek(tokenFor(id), { windows: everyDay });

    expect(await Slot.countDocuments({ doctorId: id })).toBe(before);
  });

  it('allows two windows that touch (10 to 12 and 12 to 13) but not ones that overlap', async () => {
    const id = await makeDoctor();
    const touching = [
      { dayOfWeek: 1, startTime: '10:00', endTime: '12:00' },
      { dayOfWeek: 1, startTime: '12:00', endTime: '13:00' },
    ];

    expect((await putWeek(tokenFor(id), { windows: touching })).status).toBe(200);
  });

  it.each([
    [
      'overlapping windows on one day',
      {
        windows: [
          { dayOfWeek: 1, startTime: '10:00', endTime: '12:00' },
          { dayOfWeek: 1, startTime: '11:00', endTime: '13:00' },
        ],
      },
      'windows.1.startTime',
    ],
    [
      'an end time before the start',
      { windows: [{ dayOfWeek: 1, startTime: '13:00', endTime: '10:00' }] },
      'windows.0.endTime',
    ],
    [
      'an end time equal to the start',
      { windows: [{ dayOfWeek: 1, startTime: '10:00', endTime: '10:00' }] },
      'windows.0.endTime',
    ],
    [
      'a time that is not on the hour or half hour',
      { windows: [{ dayOfWeek: 1, startTime: '10:15', endTime: '11:00' }] },
      'windows.0.startTime',
    ],
    [
      'a day of the week that does not exist',
      { windows: [{ dayOfWeek: 7, startTime: '10:00', endTime: '11:00' }] },
      'windows.0.dayOfWeek',
    ],
    ['no windows list at all', {}, 'windows'],
    ['windows that is not a list', { windows: 'always' }, 'windows'],
  ])('rejects %s with a 400', async (_label, body, field) => {
    const id = await makeDoctor();

    const res = await putWeek(tokenFor(id), body);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.map((d: { field: string }) => d.field)).toContain(field);
    expect(await Slot.countDocuments({ doctorId: id })).toBe(0); // nothing was changed
  });

  it('rejects more than 21 windows', async () => {
    const id = await makeDoctor();
    const tooMany = Array.from({ length: 22 }, (_unused, i) => ({
      dayOfWeek: i % 7,
      startTime: '10:00',
      endTime: '10:30',
    }));

    expect((await putWeek(tokenFor(id), { windows: tooMany })).status).toBe(400);
  });
});

describe('GET /doctors/:id/slots', () => {
  async function doctorWithEveryDay() {
    const id = await makeDoctor();
    await putWeek(tokenFor(id), { windows: everyDay });
    return id;
  }

  it('is public and lists today and the next 6 days by default, oldest first', async () => {
    const id = await doctorWithEveryDay();

    const res = await request(app).get(`/doctors/${id}/slots`);

    expect(res.status).toBe(200);
    expect(res.body.timezone).toBe('Asia/Kolkata');
    // Today is partly over, the next 6 days are complete.
    expect(res.body.slots.length).toBeGreaterThanOrEqual(6 * SLOTS_PER_FULL_DAY);
    expect(res.body.slots.length).toBeLessThanOrEqual(7 * SLOTS_PER_FULL_DAY);
    const starts: number[] = res.body.slots.map((s: { start: string }) => Date.parse(s.start));
    expect(starts[0]).toBeGreaterThan(Date.now()); // nothing in the past
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
  });

  it('shows every slot as 30 minutes with an id', async () => {
    const id = await doctorWithEveryDay();

    const res = await request(app).get(`/doctors/${id}/slots`);

    for (const slot of res.body.slots.slice(0, 20)) {
      expect(slot.id).toMatch(/^[a-f\d]{24}$/);
      expect(Date.parse(slot.end) - Date.parse(slot.start)).toBe(30 * 60_000);
    }
  });

  it('returns exactly one full day when from and to are the same date', async () => {
    const id = await doctorWithEveryDay();
    const tomorrow = formatClinicDate(addClinicDays(clinicDateOf(new Date()), 1));

    const res = await request(app).get(`/doctors/${id}/slots?from=${tomorrow}&to=${tomorrow}`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ from: tomorrow, to: tomorrow });
    expect(res.body.slots).toHaveLength(SLOTS_PER_FULL_DAY);
  });

  it('hides booked and blocked slots', async () => {
    const id = await doctorWithEveryDay();
    const tomorrow = formatClinicDate(addClinicDays(clinicDateOf(new Date()), 1));
    const [a, b] = await Slot.find({ doctorId: id, start: { $gt: new Date() } })
      .sort({ start: 1 })
      .skip(60) // somewhere in tomorrow
      .limit(2);
    await Slot.updateOne({ _id: a._id }, { status: 'booked' });
    await Slot.updateOne({ _id: b._id }, { status: 'blocked' });

    const res = await request(app).get(`/doctors/${id}/slots?from=${tomorrow}&to=${tomorrow}`);
    const ids = res.body.slots.map((s: { id: string }) => s.id);

    expect(ids).not.toContain(a.id);
    expect(ids).not.toContain(b.id);
  });

  it('returns an empty list for a doctor who has not set any availability', async () => {
    const id = await makeDoctor();

    const res = await request(app).get(`/doctors/${id}/slots`);

    expect(res.status).toBe(200);
    expect(res.body.slots).toEqual([]);
  });

  it('accepts exactly 31 days, but not 32', async () => {
    const id = await makeDoctor();
    const from = parseClinicDate('2026-12-01')!;
    const to31 = formatClinicDate(addClinicDays(from, 30));
    const to32 = formatClinicDate(addClinicDays(from, 31));

    expect((await request(app).get(`/doctors/${id}/slots?from=2026-12-01&to=${to31}`)).status).toBe(
      200,
    );
    const tooLong = await request(app).get(`/doctors/${id}/slots?from=2026-12-01&to=${to32}`);
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.error.code).toBe('INVALID_DATE_RANGE');
  });

  it.each([
    ['a date that does not exist', 'from=2026-02-30'],
    ['a date in the wrong format', 'from=07-12-2026'],
    ['words instead of a date', 'to=tomorrow'],
  ])('rejects %s with a 400', async (_label, query) => {
    const id = await makeDoctor();

    const res = await request(app).get(`/doctors/${id}/slots?${query}`);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects a range that runs backwards', async () => {
    const id = await makeDoctor();

    const res = await request(app).get(`/doctors/${id}/slots?from=2026-12-10&to=2026-12-09`);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_DATE_RANGE');
  });

  it('returns 404 for an unknown doctor and 400 for a malformed id', async () => {
    const unknown = await request(app).get('/doctors/65f1c0a8e4b0a1b2c3d4e5f6/slots');
    const malformed = await request(app).get('/doctors/not-an-id/slots');

    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('DOCTOR_NOT_FOUND');
    expect(malformed.status).toBe(400);
  });
});
