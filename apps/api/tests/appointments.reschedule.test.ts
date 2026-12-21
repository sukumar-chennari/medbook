import { Types } from 'mongoose';
import request from 'supertest';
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
const newPatientId = () => new Types.ObjectId().toString();

const reschedule = (token: string, appointmentId: string, body: unknown) =>
  request(app)
    .post(`/appointments/${appointmentId}/reschedule`)
    .set({ Authorization: `Bearer ${token}` })
    .send(body as object);

// Every slot gets its own minute, so slots made at the same instant never share a start time
// (the database allows only one slot per doctor and start time).
let slotCounter = 0;

async function makeSlot(
  doctorId: string,
  overrides: { startsInMs?: number; status?: 'free' | 'booked' } = {},
) {
  const start = new Date(Date.now() + (overrides.startsInMs ?? 48 * HOUR) + ++slotCounter * 60_000);
  return Slot.create({
    doctorId,
    start,
    end: new Date(start.getTime() + 30 * 60_000),
    status: overrides.status ?? 'free',
  });
}

// A doctor, a patient who holds a booked appointment (slot A), and a free slot B of that doctor.
async function setup(options: { oldStartsInMs?: number; reason?: string } = {}) {
  const doctorId = await makeDoctor();
  const patientId = newPatientId();
  const slotA = await makeSlot(doctorId, {
    startsInMs: options.oldStartsInMs ?? 24 * HOUR,
    status: 'booked',
  });
  const slotB = await makeSlot(doctorId, { startsInMs: 48 * HOUR });
  const appointment = await Appointment.create({
    patientId,
    doctorId,
    slotId: slotA._id,
    start: slotA.start,
    end: slotA.end,
    reason: options.reason ?? '',
  });
  return { doctorId, patientId, slotA, slotB, appointment };
}

const slotStatus = async (id: unknown) => (await Slot.findById(id))?.status;
const appointmentStatus = async (id: unknown) => (await Appointment.findById(id))?.status;

describe('POST /appointments/:id/reschedule', () => {
  it('needs a login, and is for patients only', async () => {
    const { appointment, slotB, doctorId } = await setup();

    const anonymous = await request(app)
      .post(`/appointments/${appointment.id}/reschedule`)
      .send({ slotId: slotB.id });
    const doctor = await reschedule(tokenFor(doctorId, 'doctor'), appointment.id, {
      slotId: slotB.id,
    });
    const admin = await reschedule(tokenFor(newPatientId(), 'admin'), appointment.id, {
      slotId: slotB.id,
    });

    expect([anonymous.status, doctor.status, admin.status]).toEqual([401, 403, 403]);
    expect(await appointmentStatus(appointment._id)).toBe('booked');
    expect(await slotStatus(slotB._id)).toBe('free');
  });

  it('moves the appointment: new slot booked, old appointment cancelled, old slot freed', async () => {
    const { patientId, appointment, slotA, slotB, doctorId } = await setup({ reason: 'Check up' });

    const res = await reschedule(tokenFor(patientId), appointment.id, { slotId: slotB.id });

    expect(res.status).toBe(200);
    expect(res.body.cancelled).toMatchObject({ id: appointment.id, status: 'cancelled' });
    expect(res.body.appointment).toMatchObject({
      slotId: slotB.id,
      doctorId,
      status: 'booked',
      reason: 'Check up', // carried over
      start: slotB.start.toISOString(),
    });
    expect(await slotStatus(slotA._id)).toBe('free');
    expect(await slotStatus(slotB._id)).toBe('booked');
    const mine = await Appointment.find({ patientId, status: 'booked' });
    expect(mine).toHaveLength(1);
    expect(mine[0].slotId.toString()).toBe(slotB.id);
  });

  it('keeps the old appointment untouched when the new slot is taken', async () => {
    const { patientId, appointment, slotA, slotB } = await setup();
    await Slot.updateOne({ _id: slotB._id }, { status: 'booked' });

    const res = await reschedule(tokenFor(patientId), appointment.id, { slotId: slotB.id });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SLOT_TAKEN');
    expect(await appointmentStatus(appointment._id)).toBe('booked');
    expect(await slotStatus(slotA._id)).toBe('booked');
  });

  it('keeps the old appointment when the new slot is in the past or does not exist', async () => {
    const { patientId, appointment, slotA, doctorId } = await setup();
    const past = await makeSlot(doctorId, { startsInMs: -HOUR });

    const inPast = await reschedule(tokenFor(patientId), appointment.id, { slotId: past.id });
    const unknown = await reschedule(tokenFor(patientId), appointment.id, {
      slotId: new Types.ObjectId().toString(),
    });

    expect(inPast.body.error.code).toBe('SLOT_IN_THE_PAST');
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('SLOT_NOT_FOUND');
    expect(await appointmentStatus(appointment._id)).toBe('booked');
    expect(await slotStatus(slotA._id)).toBe('booked');
  });

  it('refuses a slot of another doctor (400) and leaves everything alone', async () => {
    const { patientId, appointment, slotA } = await setup();
    const otherDoctor = await makeDoctor({ name: 'Other Doctor' });
    const otherSlot = await makeSlot(otherDoctor);

    const res = await reschedule(tokenFor(patientId), appointment.id, { slotId: otherSlot.id });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('DIFFERENT_DOCTOR');
    expect(await slotStatus(otherSlot._id)).toBe('free');
    expect(await appointmentStatus(appointment._id)).toBe('booked');
    expect(await slotStatus(slotA._id)).toBe('booked');
  });

  it('refuses moving to the slot you already have (400)', async () => {
    const { patientId, appointment, slotA } = await setup();

    const res = await reschedule(tokenFor(patientId), appointment.id, { slotId: slotA.id });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('SAME_SLOT');
    expect(await appointmentStatus(appointment._id)).toBe('booked');
  });

  it("gives a stranger a 404 for somebody else's appointment and does not touch the new slot", async () => {
    const { appointment, slotB } = await setup();

    const res = await reschedule(tokenFor(newPatientId()), appointment.id, { slotId: slotB.id });

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('APPOINTMENT_NOT_FOUND');
    expect(await slotStatus(slotB._id)).toBe('free');
    expect(await appointmentStatus(appointment._id)).toBe('booked');
  });

  it('refuses an appointment that is already cancelled, or already started, without taking the new slot', async () => {
    const cancelled = await setup();
    await Appointment.updateOne({ _id: cancelled.appointment._id }, { status: 'cancelled' });
    const started = await setup({ oldStartsInMs: -HOUR });

    const a = await reschedule(tokenFor(cancelled.patientId), cancelled.appointment.id, {
      slotId: cancelled.slotB.id,
    });
    const b = await reschedule(tokenFor(started.patientId), started.appointment.id, {
      slotId: started.slotB.id,
    });

    expect(a.body.error.code).toBe('APPOINTMENT_NOT_CANCELLABLE');
    expect(b.body.error.code).toBe('APPOINTMENT_STARTED');
    expect(await slotStatus(cancelled.slotB._id)).toBe('free');
    expect(await slotStatus(started.slotB._id)).toBe('free');
  });

  it.each([
    ['a slotId that is not an id', { slotId: 'nope' }],
    ['no slotId', {}],
    ['a slotId that is an object', { slotId: { $ne: '' } }],
  ])('rejects %s with a 400', async (_label, body) => {
    const { patientId, appointment } = await setup();

    const res = await reschedule(tokenFor(patientId), appointment.id, body);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects an appointment id that is not an id with a 400', async () => {
    const res = await reschedule(tokenFor(newPatientId()), 'nope', {
      slotId: new Types.ObjectId().toString(),
    });

    expect(res.status).toBe(400);
  });

  it('undoes the new booking if cancelling the old appointment fails', async () => {
    const { patientId, appointment, slotA, slotB } = await setup();
    // The first Appointment.findOneAndUpdate is the cancel of the OLD appointment. Make it fail.
    jest.spyOn(Appointment, 'findOneAndUpdate').mockRejectedValueOnce(new Error('database hiccup'));

    const res = await reschedule(tokenFor(patientId), appointment.id, { slotId: slotB.id });

    expect(res.status).toBe(500);
    expect(await appointmentStatus(appointment._id)).toBe('booked'); // old one still there
    expect(await slotStatus(slotA._id)).toBe('booked');
    expect(await slotStatus(slotB._id)).toBe('free'); // new slot given back
    expect(await Appointment.countDocuments({ patientId, status: 'booked' })).toBe(1);
  });

  it('with 10 simultaneous reschedules of one appointment to 10 slots, exactly one wins and nothing leaks', async () => {
    const { doctorId, patientId, appointment, slotA } = await setup();
    const targets = await Promise.all(Array.from({ length: 10 }, () => makeSlot(doctorId)));

    const results = await Promise.all(
      targets.map((t) => reschedule(tokenFor(patientId), appointment.id, { slotId: t.id })),
    );

    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status !== 200).every((r) => r.status === 409)).toBe(true);
    // The patient holds exactly ONE booked appointment, the old slot is free,
    // and exactly one of the 10 new slots is booked (the nine losers were given back).
    expect(await Appointment.countDocuments({ patientId, status: 'booked' })).toBe(1);
    expect(await slotStatus(slotA._id)).toBe('free');
    expect(
      await Slot.countDocuments({ _id: { $in: targets.map((t) => t._id) }, status: 'booked' }),
    ).toBe(1);
  });

  it('with two patients going for the same new slot, one wins and the loser keeps the old appointment', async () => {
    const doctorId = await makeDoctor();
    const target = await makeSlot(doctorId);
    const people = await Promise.all(
      [0, 1].map(async () => {
        const patientId = newPatientId();
        const slot = await makeSlot(doctorId, { startsInMs: 24 * HOUR, status: 'booked' });
        const appointment = await Appointment.create({
          patientId,
          doctorId,
          slotId: slot._id,
          start: slot.start,
          end: slot.end,
        });
        return { patientId, slot, appointment };
      }),
    );

    const results = await Promise.all(
      people.map((p) => reschedule(tokenFor(p.patientId), p.appointment.id, { slotId: target.id })),
    );

    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const loserIndex = results.findIndex((r) => r.status === 409);
    const loser = people[loserIndex];
    expect(await appointmentStatus(loser.appointment._id)).toBe('booked');
    expect(await slotStatus(loser.slot._id)).toBe('booked');
  });
});
