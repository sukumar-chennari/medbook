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

afterEach(clearTestDb);
afterAll(stopTestDb);

const DAY = 24 * 3_600_000;

const tokenFor = (id: string, role: 'doctor' | 'patient' | 'admin') =>
  signAccessToken({ id, role }, testAuthConfig);
const list = (token: string, query = '') =>
  request(app)
    .get(`/appointments${query}`)
    .set({ Authorization: `Bearer ${token}` });

let emailCounter = 0;
async function makePatient(name = 'Asha Patient') {
  const user = await User.create({
    name,
    email: `patient${++emailCounter}@example.com`,
    passwordHash: 'not-a-real-hash',
    role: 'patient',
  });
  return user.id as string;
}

async function makeAppointment(options: {
  doctorId: string;
  patientId: string;
  start: Date;
  status?: 'booked' | 'cancelled' | 'completed';
  reason?: string;
}) {
  return Appointment.create({
    doctorId: options.doctorId,
    patientId: options.patientId,
    slotId: new Types.ObjectId(), // the list does not need a real slot
    start: options.start,
    end: new Date(options.start.getTime() + 30 * 60_000),
    status: options.status ?? 'booked',
    reason: options.reason ?? '',
  });
}

const ids = (res: request.Response) => res.body.appointments.map((a: { id: string }) => a.id);

describe('GET /appointments', () => {
  it('needs a login, and admins get 403', async () => {
    const anonymous = await request(app).get('/appointments');
    const admin = await list(tokenFor(new Types.ObjectId().toString(), 'admin'));

    expect(anonymous.status).toBe(401);
    expect(admin.status).toBe(403);
  });

  it("shows a patient only their own appointments, soonest first, with the doctor's name", async () => {
    const doctorId = await makeDoctor({ name: 'Anika Rao', speciality: 'Cardiology' });
    const me = await makePatient('Asha Patient');
    const other = await makePatient('Somebody Else');
    const later = await makeAppointment({
      doctorId,
      patientId: me,
      start: new Date(Date.now() + 3 * DAY),
    });
    const sooner = await makeAppointment({
      doctorId,
      patientId: me,
      start: new Date(Date.now() + 1 * DAY),
    });
    await makeAppointment({ doctorId, patientId: other, start: new Date(Date.now() + 2 * DAY) });

    const res = await list(tokenFor(me, 'patient'));

    expect(res.status).toBe(200);
    expect(ids(res)).toEqual([sooner.id, later.id]);
    expect(res.body.total).toBe(2);
    expect(res.body.timezone).toBe('Asia/Kolkata');
    expect(res.body.appointments[0].doctor).toEqual({
      id: doctorId,
      name: 'Anika Rao',
      speciality: 'Cardiology',
    });
    expect(res.body.appointments[0].patient).toBeUndefined();
  });

  it("shows a doctor only their own appointments, with the patient's name and reason, no emails", async () => {
    const mine = await makeDoctor({ name: 'Doctor Mine' });
    const other = await makeDoctor({ name: 'Doctor Other' });
    const patient = await makePatient('Asha Patient');
    const appointment = await makeAppointment({
      doctorId: mine,
      patientId: patient,
      start: new Date(Date.now() + DAY),
      reason: 'Chest pain',
    });
    await makeAppointment({
      doctorId: other,
      patientId: patient,
      start: new Date(Date.now() + DAY),
    });

    const res = await list(tokenFor(mine, 'doctor'));

    expect(res.status).toBe(200);
    expect(ids(res)).toEqual([appointment.id]);
    expect(res.body.appointments[0].patient).toEqual({ id: patient, name: 'Asha Patient' });
    expect(res.body.appointments[0].reason).toBe('Chest pain');
    expect(res.body.appointments[0].doctor).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain('@'); // no email address anywhere
  });

  it('starts today by default, and shows older ones when "from" goes back', async () => {
    const doctorId = await makeDoctor();
    const patient = await makePatient();
    const old = await makeAppointment({
      doctorId,
      patientId: patient,
      start: new Date(Date.now() - 3 * DAY),
      status: 'completed',
    });
    const upcoming = await makeAppointment({
      doctorId,
      patientId: patient,
      start: new Date(Date.now() + DAY),
    });

    const byDefault = await list(tokenFor(patient, 'patient'));
    const fromLongAgo = await list(tokenFor(patient, 'patient'), '?from=2020-01-01');

    expect(ids(byDefault)).toEqual([upcoming.id]);
    expect(ids(fromLongAgo)).toEqual([old.id, upcoming.id]);
  });

  it('cuts days at Indian midnight: a doctor\u2019s day is the clinic day, not the UTC day', async () => {
    const doctorId = await makeDoctor();
    const patient = await makePatient();
    // 2031-03-10 in India runs from 2031-03-09T18:30Z up to (not including) 2031-03-10T18:30Z.
    const make = (iso: string) =>
      makeAppointment({ doctorId, patientId: patient, start: new Date(iso) });
    await make('2031-03-09T18:29:00.000Z'); // 23:59 on March 9, India
    const start = await make('2031-03-09T18:30:00.000Z'); // 00:00 on March 10, India
    const end = await make('2031-03-10T18:29:00.000Z'); // 23:59 on March 10, India
    await make('2031-03-10T18:30:00.000Z'); // 00:00 on March 11, India

    const res = await list(tokenFor(doctorId, 'doctor'), '?from=2031-03-10&to=2031-03-10');

    expect(ids(res)).toEqual([start.id, end.id]);
  });

  it('shows every status by default and filters on request', async () => {
    const doctorId = await makeDoctor();
    const patient = await makePatient();
    const at = (days: number) => new Date(Date.now() + days * DAY);
    const booked = await makeAppointment({ doctorId, patientId: patient, start: at(1) });
    await makeAppointment({ doctorId, patientId: patient, start: at(2), status: 'cancelled' });

    const all = await list(tokenFor(patient, 'patient'));
    const onlyBooked = await list(tokenFor(patient, 'patient'), '?status=booked');
    const onlyCancelled = await list(tokenFor(patient, 'patient'), '?status=cancelled');

    expect(all.body.total).toBe(2);
    expect(ids(onlyBooked)).toEqual([booked.id]);
    expect(onlyCancelled.body.total).toBe(1);
  });

  it('pages the results without repeating or skipping any', async () => {
    const doctorId = await makeDoctor();
    const patient = await makePatient();
    const created = [];
    for (let day = 1; day <= 5; day++) {
      created.push(
        await makeAppointment({
          doctorId,
          patientId: patient,
          start: new Date(Date.now() + day * DAY),
        }),
      );
    }
    const token = tokenFor(patient, 'patient');

    const page1 = await list(token, '?limit=2&page=1');
    const page2 = await list(token, '?limit=2&page=2');
    const page3 = await list(token, '?limit=2&page=3');
    const page4 = await list(token, '?limit=2&page=4');

    expect(ids(page1)).toEqual([created[0].id, created[1].id]);
    expect(ids(page2)).toEqual([created[2].id, created[3].id]);
    expect(ids(page3)).toEqual([created[4].id]);
    expect(ids(page4)).toEqual([]);
    expect(page1.body).toMatchObject({ total: 5, page: 1, limit: 2 });
  });

  it('ignores an operator-style parameter: it never reaches the database as an object', async () => {
    const doctorId = await makeDoctor();
    const patient = await makePatient();
    const at = (days: number) => new Date(Date.now() + days * DAY);
    await makeAppointment({ doctorId, patientId: patient, start: at(1) });
    await makeAppointment({ doctorId, patientId: patient, start: at(2), status: 'cancelled' });

    // Express keeps "status[$ne]" as a plain text key, so it is not a status filter at all.
    const res = await list(tokenFor(patient, 'patient'), '?status[$ne]=booked');

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(2); // nothing was filtered out
  });

  it('returns an empty list when there is nothing', async () => {
    const res = await list(tokenFor(await makePatient(), 'patient'));

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 0, appointments: [] });
  });

  it('rejects a range that runs backwards or is longer than 366 days', async () => {
    const token = tokenFor(await makePatient(), 'patient');

    const backwards = await list(token, '?from=2026-12-10&to=2026-12-09');
    const tooLong = await list(token, '?from=2026-01-01&to=2027-01-02'); // 367 days counted both ends
    const longest = await list(token, '?from=2026-01-01&to=2027-01-01'); // exactly 366 days: fine

    expect(backwards.status).toBe(400);
    expect(backwards.body.error.code).toBe('INVALID_DATE_RANGE');
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.error.code).toBe('INVALID_DATE_RANGE');
    expect(longest.status).toBe(200);
  });

  it.each([
    ['a date that does not exist', '?from=2026-02-30'],
    ['words instead of a date', '?to=tomorrow'],
    ['a status that does not exist', '?status=maybe'],
    ['a limit above 50', '?limit=51'],
    ['page 0', '?page=0'],
  ])('rejects %s with a 400', async (_label, query) => {
    const res = await list(tokenFor(await makePatient(), 'patient'), query);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});
