import { Types } from 'mongoose';
import request from 'supertest';
import { clinicDateOf, formatClinicDate } from '../src/lib/clinic-time';
import { Appointment } from '../src/models/appointment';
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
  await Promise.all([User.init(), DoctorProfile.init(), Slot.init(), Appointment.init()]);
}, DB_START_TIMEOUT_MS);

afterEach(async () => {
  jest.restoreAllMocks();
  await clearTestDb();
});
afterAll(stopTestDb);

const HOUR = 3_600_000;

const tokenFor = (id: string, role: 'doctor' | 'patient' | 'admin' = 'patient') =>
  signAccessToken({ id, role }, testAuthConfig);
const book = (token: string, body: unknown) =>
  request(app)
    .post('/appointments')
    .set({ Authorization: `Bearer ${token}` })
    .send(body as object);
const newPatientId = () => new Types.ObjectId().toString();

// A slot straight in the database (no need to go through the availability API).
async function makeSlot(
  overrides: { startsInMs?: number; status?: 'free' | 'booked' | 'blocked' } = {},
) {
  const doctorId = await makeDoctor();
  const start = new Date(Date.now() + (overrides.startsInMs ?? 24 * HOUR));
  const slot = await Slot.create({
    doctorId,
    start,
    end: new Date(start.getTime() + 30 * 60_000),
    status: overrides.status ?? 'free',
  });
  return { slot, doctorId };
}

describe('POST /appointments', () => {
  it('needs a login', async () => {
    const res = await request(app).post('/appointments').send({});

    expect(res.status).toBe(401);
  });

  it('is for patients only: doctors and admins get 403', async () => {
    const { slot, doctorId } = await makeSlot();

    for (const role of ['doctor', 'admin'] as const) {
      const res = await book(tokenFor(doctorId, role), { slotId: slot.id });
      expect([role, res.status]).toEqual([role, 403]);
    }
    expect((await Slot.findById(slot._id))?.status).toBe('free');
  });

  it('books a free slot: the slot becomes booked and an appointment is saved', async () => {
    const { slot, doctorId } = await makeSlot();
    const patientId = newPatientId();

    const res = await book(tokenFor(patientId), { slotId: slot.id, reason: '  Check up  ' });

    expect(res.status).toBe(201);
    expect(res.body.appointment).toMatchObject({
      doctorId,
      slotId: slot.id,
      status: 'booked',
      reason: 'Check up',
      start: slot.start.toISOString(),
      end: slot.end.toISOString(),
    });
    expect((await Slot.findById(slot._id))?.status).toBe('booked');
    const saved = await Appointment.findById(res.body.appointment.id);
    expect(saved?.patientId.toString()).toBe(patientId);
  });

  it('takes the patient from the token and ignores a patientId in the body', async () => {
    const { slot } = await makeSlot();
    const me = newPatientId();
    const somebodyElse = newPatientId();

    const res = await book(tokenFor(me), { slotId: slot.id, patientId: somebodyElse });

    expect(res.status).toBe(201);
    const saved = await Appointment.findById(res.body.appointment.id);
    expect(saved?.patientId.toString()).toBe(me);
  });

  it('keeps the reason optional', async () => {
    const { slot } = await makeSlot();

    const res = await book(tokenFor(newPatientId()), { slotId: slot.id });

    expect(res.status).toBe(201);
    expect(res.body.appointment.reason).toBe('');
  });

  it('hides the booked slot from the public free slots list', async () => {
    const { slot, doctorId } = await makeSlot();
    const day = formatClinicDate(clinicDateOf(slot.start)); // the slot's Indian calendar date
    const listedIds = async () =>
      (await request(app).get(`/doctors/${doctorId}/slots?from=${day}&to=${day}`)).body.slots.map(
        (s: { id: string }) => s.id,
      );
    expect(await listedIds()).toContain(slot.id);

    await book(tokenFor(newPatientId()), { slotId: slot.id });

    expect(await listedIds()).not.toContain(slot.id);
  });

  it('answers 409 SLOT_TAKEN when the slot is already booked, and keeps the first booking', async () => {
    const { slot } = await makeSlot();
    const first = newPatientId();
    await book(tokenFor(first), { slotId: slot.id });

    const res = await book(tokenFor(newPatientId()), { slotId: slot.id });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SLOT_TAKEN');
    const all = await Appointment.find({ slotId: slot._id });
    expect(all).toHaveLength(1);
    expect(all[0].patientId.toString()).toBe(first);
  });

  it('answers 409 SLOT_TAKEN for a blocked slot', async () => {
    const { slot } = await makeSlot({ status: 'blocked' });

    const res = await book(tokenFor(newPatientId()), { slotId: slot.id });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SLOT_TAKEN');
    expect(await Appointment.countDocuments()).toBe(0);
  });

  it('refuses a slot that already started', async () => {
    const { slot } = await makeSlot({ startsInMs: -HOUR });

    const res = await book(tokenFor(newPatientId()), { slotId: slot.id });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SLOT_IN_THE_PAST');
    expect((await Slot.findById(slot._id))?.status).toBe('free'); // untouched
  });

  it('answers 404 for a slot that does not exist', async () => {
    const res = await book(tokenFor(newPatientId()), { slotId: new Types.ObjectId().toString() });

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('SLOT_NOT_FOUND');
  });

  it.each([
    ['no slotId', {}, 'slotId'],
    ['a slotId that is not an id', { slotId: 'not-an-id' }, 'slotId'],
    ['a slotId that is an object (operator injection)', { slotId: { $ne: '' } }, 'slotId'],
    ['a reason over 500 characters', { slotId: 'a'.repeat(24), reason: 'x'.repeat(501) }, 'reason'],
  ])('rejects %s with a 400', async (_label, body, field) => {
    const res = await book(tokenFor(newPatientId()), body);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.map((d: { field: string }) => d.field)).toContain(field);
  });

  it('gives the slot back if saving the appointment fails', async () => {
    const { slot } = await makeSlot();
    jest.spyOn(Appointment, 'create').mockRejectedValueOnce(new Error('database hiccup'));

    const res = await book(tokenFor(newPatientId()), { slotId: slot.id });

    expect(res.status).toBe(500);
    expect((await Slot.findById(slot._id))?.status).toBe('free'); // not stuck as booked
    expect(await Appointment.countDocuments()).toBe(0);
  });

  it('answers 409 (not 500) if a "free" slot already has a booked appointment, and repairs the slot', async () => {
    // An inconsistent database: the slot says free, but somebody already holds it.
    const { slot, doctorId } = await makeSlot();
    const holder = newPatientId();
    await Appointment.create({
      patientId: holder,
      doctorId,
      slotId: slot._id,
      start: slot.start,
      end: slot.end,
    });

    const res = await book(tokenFor(newPatientId()), { slotId: slot.id });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SLOT_TAKEN');
    expect((await Slot.findById(slot._id))?.status).toBe('booked'); // repaired, not given back
    const all = await Appointment.find({ slotId: slot._id });
    expect(all.map((a) => a.patientId.toString())).toEqual([holder]);
  });
});

describe('double booking (the race)', () => {
  it('lets exactly ONE of 10 patients win when all tap the same slot at the same instant', async () => {
    const { slot } = await makeSlot();
    const patients = Array.from({ length: 10 }, newPatientId);

    const results = await Promise.all(patients.map((p) => book(tokenFor(p), { slotId: slot.id })));

    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409, 409, 409, 409, 409, 409, 409, 409, 409]);
    expect(await Appointment.countDocuments({ slotId: slot._id })).toBe(1);
    expect((await Slot.findById(slot._id))?.status).toBe('booked');
    // The winner is the patient the one appointment belongs to.
    const winnerIndex = results.findIndex((r) => r.status === 201);
    const saved = await Appointment.findOne({ slotId: slot._id });
    expect(saved?.patientId.toString()).toBe(patients[winnerIndex]);
  });

  it('lets one patient win even if the same patient sends the request 10 times at once', async () => {
    const { slot } = await makeSlot();
    const patient = newPatientId();

    const results = await Promise.all(
      Array.from({ length: 10 }, () => book(tokenFor(patient), { slotId: slot.id })),
    );

    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(await Appointment.countDocuments({ slotId: slot._id })).toBe(1);
  });
});
