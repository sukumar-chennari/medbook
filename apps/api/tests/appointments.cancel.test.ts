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

// These tests are the "spec" for cancelAppointment (step 2e). They fail until it is written.

const app = buildApp();

beforeAll(async () => {
  await startTestDb();
  await Promise.all([User.init(), DoctorProfile.init(), Slot.init(), Appointment.init()]);
}, DB_START_TIMEOUT_MS);

afterEach(clearTestDb);
afterAll(stopTestDb);

const HOUR = 3_600_000;

const tokenFor = (id: string, role: 'doctor' | 'patient' | 'admin') =>
  signAccessToken({ id, role }, testAuthConfig);
const patientToken = (id: string) => tokenFor(id, 'patient');
const doctorToken = (id: string) => tokenFor(id, 'doctor');
const newPatientId = () => new Types.ObjectId().toString();

const cancel = (token: string, appointmentId: string) =>
  request(app)
    .post(`/appointments/${appointmentId}/cancel`)
    .set({ Authorization: `Bearer ${token}` });
const book = (token: string, slotId: string) =>
  request(app)
    .post('/appointments')
    .set({ Authorization: `Bearer ${token}` })
    .send({ slotId });

// A booked slot with a booked appointment, made straight in the database.
async function makeBooking(
  overrides: { startsInMs?: number; status?: 'booked' | 'completed' } = {},
) {
  const doctorId = await makeDoctor();
  const patientId = newPatientId();
  const start = new Date(Date.now() + (overrides.startsInMs ?? 24 * HOUR));
  const end = new Date(start.getTime() + 30 * 60_000);
  const slot = await Slot.create({ doctorId, start, end, status: 'booked' });
  const appointment = await Appointment.create({
    patientId,
    doctorId,
    slotId: slot._id,
    start,
    end,
    status: overrides.status ?? 'booked',
  });
  return { doctorId, patientId, slot, appointment };
}

const slotStatus = async (id: unknown) => (await Slot.findById(id))?.status;
const appointmentStatus = async (id: unknown) => (await Appointment.findById(id))?.status;

describe('POST /appointments/:id/cancel', () => {
  it('needs a login, and admins get 403', async () => {
    const { appointment } = await makeBooking();

    const anonymous = await request(app).post(`/appointments/${appointment.id}/cancel`);
    const admin = await cancel(tokenFor(newPatientId(), 'admin'), appointment.id);

    expect(anonymous.status).toBe(401);
    expect(admin.status).toBe(403);
    expect(await appointmentStatus(appointment._id)).toBe('booked');
  });

  it('lets the patient cancel their own appointment and frees the slot', async () => {
    const { patientId, appointment, slot } = await makeBooking();

    const res = await cancel(patientToken(patientId), appointment.id);

    expect(res.status).toBe(200);
    expect(res.body.appointment).toMatchObject({ id: appointment.id, status: 'cancelled' });
    expect(await appointmentStatus(appointment._id)).toBe('cancelled');
    expect(await slotStatus(slot._id)).toBe('free');
  });

  it('shows the freed slot in the public free slots list again', async () => {
    const { patientId, appointment, slot, doctorId } = await makeBooking();
    const day = formatClinicDate(clinicDateOf(slot.start));
    const listedIds = async () =>
      (await request(app).get(`/doctors/${doctorId}/slots?from=${day}&to=${day}`)).body.slots.map(
        (s: { id: string }) => s.id,
      );
    expect(await listedIds()).not.toContain(slot.id);

    await cancel(patientToken(patientId), appointment.id);

    expect(await listedIds()).toContain(slot.id);
  });

  it('lets the doctor of the appointment cancel it', async () => {
    const { doctorId, appointment, slot } = await makeBooking();

    const res = await cancel(doctorToken(doctorId), appointment.id);

    expect(res.status).toBe(200);
    expect(await appointmentStatus(appointment._id)).toBe('cancelled');
    expect(await slotStatus(slot._id)).toBe('free');
  });

  it('gives another patient a 404 (not 403) and changes nothing', async () => {
    const { appointment, slot } = await makeBooking();

    const res = await cancel(patientToken(newPatientId()), appointment.id);

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('APPOINTMENT_NOT_FOUND');
    expect(await appointmentStatus(appointment._id)).toBe('booked');
    expect(await slotStatus(slot._id)).toBe('booked');
  });

  it('gives a different doctor a 404 and changes nothing', async () => {
    const { appointment, slot } = await makeBooking();
    const otherDoctor = await makeDoctor({ name: 'Other Doctor' });

    const res = await cancel(doctorToken(otherDoctor), appointment.id);

    expect(res.status).toBe(404);
    expect(await appointmentStatus(appointment._id)).toBe('booked');
    expect(await slotStatus(slot._id)).toBe('booked');
  });

  it('answers 404 for an id that does not exist, and 400 for one that is not an id', async () => {
    const token = patientToken(newPatientId());

    const unknown = await cancel(token, new Types.ObjectId().toString());
    const malformed = await cancel(token, 'not-an-id');

    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('APPOINTMENT_NOT_FOUND');
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('refuses to cancel twice (409), and the second cancel changes nothing', async () => {
    const { patientId, appointment } = await makeBooking();
    await cancel(patientToken(patientId), appointment.id);

    const again = await cancel(patientToken(patientId), appointment.id);

    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('APPOINTMENT_NOT_CANCELLABLE');
  });

  it('a stale second cancel must NOT free a slot that somebody else booked in the meantime', async () => {
    const { patientId, appointment, slot } = await makeBooking();
    await cancel(patientToken(patientId), appointment.id); // slot is free again
    const newcomer = await book(patientToken(newPatientId()), slot.id); // somebody else books it
    expect(newcomer.status).toBe(201);

    const stale = await cancel(patientToken(patientId), appointment.id); // old tap arrives late

    expect(stale.status).toBe(409);
    expect(await slotStatus(slot._id)).toBe('booked'); // still the newcomer's
  });

  it('refuses a completed appointment (409) and leaves its slot alone', async () => {
    const { patientId, appointment, slot } = await makeBooking({ status: 'completed' });

    const res = await cancel(patientToken(patientId), appointment.id);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('APPOINTMENT_NOT_CANCELLABLE');
    expect(await slotStatus(slot._id)).toBe('booked');
  });

  it('refuses an appointment that has already started (409)', async () => {
    const { patientId, appointment, slot } = await makeBooking({ startsInMs: -HOUR });

    const res = await cancel(patientToken(patientId), appointment.id);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('APPOINTMENT_STARTED');
    expect(await appointmentStatus(appointment._id)).toBe('booked');
    expect(await slotStatus(slot._id)).toBe('booked');
  });

  it('lets exactly ONE of 10 simultaneous cancels win', async () => {
    const { patientId, appointment, slot } = await makeBooking();

    const results = await Promise.all(
      Array.from({ length: 10 }, () => cancel(patientToken(patientId), appointment.id)),
    );

    expect(results.map((r) => r.status).sort()).toEqual([
      200, 409, 409, 409, 409, 409, 409, 409, 409, 409,
    ]);
    expect(await slotStatus(slot._id)).toBe('free');
  });

  it('lets another patient book the slot after the cancel (the partial index allows it)', async () => {
    const { patientId, appointment, slot } = await makeBooking();
    await cancel(patientToken(patientId), appointment.id);

    const res = await book(patientToken(newPatientId()), slot.id);

    expect(res.status).toBe(201);
    expect(await Appointment.countDocuments({ slotId: slot._id })).toBe(2); // old cancelled + new
    expect(await Appointment.countDocuments({ slotId: slot._id, status: 'booked' })).toBe(1);
  });
});
