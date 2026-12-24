import { Types } from 'mongoose';
import { Appointment } from '../src/models/appointment';
import { AuditLog } from '../src/models/audit-log';
import { DoctorProfile } from '../src/models/doctor-profile';
import { Slot } from '../src/models/slot';
import { User } from '../src/models/user';
import { getStats } from '../src/services/admin.service';
import { adminId, client, HOUR, makePatient, makeVisit } from './helpers/admin';
import { clearTestDb, DB_START_TIMEOUT_MS, startTestDb, stopTestDb } from './helpers/db';
import { makeDoctor } from './helpers/doctors';
import { buildApp } from './helpers/session';

const app = buildApp();
const admin = client(app);

beforeAll(async () => {
  await startTestDb();
  await Promise.all([User.init(), DoctorProfile.init(), Slot.init(), Appointment.init()]);
}, DB_START_TIMEOUT_MS);

afterEach(async () => {
  jest.restoreAllMocks();
  await clearTestDb();
});
afterAll(stopTestDb);

const SECRET = 'a private health reason';

describe('GET /admin/appointments', () => {
  it('shows every visit with both names, soonest first, and never the reason or an email', async () => {
    const anika = await makeDoctor({ name: 'Anika Rao', speciality: 'Cardiology' });
    const meera = await makeDoctor({ name: 'Meera Nair' });
    const asha = await makePatient('Asha Patient');
    const ravi = await makePatient('Ravi Patient');
    await makeVisit({ doctorId: meera, patientId: ravi, startsInMs: 48 * HOUR, reason: SECRET });
    await makeVisit({ doctorId: anika, patientId: asha, startsInMs: 24 * HOUR, reason: SECRET });

    const res = await admin('get', '/admin/appointments');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 2, page: 1, timezone: 'Asia/Kolkata' });
    expect(res.body.appointments[0]).toMatchObject({
      doctor: { id: anika, name: 'Anika Rao', speciality: 'Cardiology' },
      patient: { id: asha, name: 'Asha Patient' },
    });
    expect(res.body.appointments[1]).toMatchObject({
      doctor: { name: 'Meera Nair' },
      patient: { name: 'Ravi Patient' },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/reason|private|@/);
  });

  it('filters by doctor, status and Indian date', async () => {
    const anika = await makeDoctor({ name: 'Anika Rao' });
    const meera = await makeDoctor({ name: 'Meera Nair' });
    const mine = await makeVisit({ doctorId: anika });
    await makeVisit({ doctorId: anika, startsInMs: 30 * HOUR, status: 'cancelled' });
    await makeVisit({ doctorId: meera });

    const res = await admin('get', `/admin/appointments?doctorId=${anika}&status=booked`);

    expect(res.body.appointments.map((a: { id: string }) => a.id)).toEqual([mine.id]);
    const later = await admin('get', '/admin/appointments?from=2031-01-01&to=2031-01-31');
    expect(later.body.total).toBe(0);
    expect((await admin('get', '/admin/appointments?doctorId=x')).status).toBe(400);
    const backwards = await admin('get', '/admin/appointments?from=2031-02-01&to=2031-01-01');
    expect(backwards.body.error.code).toBe('INVALID_DATE_RANGE');
  });
});

describe('POST /admin/appointments/:id/cancel', () => {
  it('cancels any visit, frees the time, and does not return the reason', async () => {
    const visit = await makeVisit({ doctorId: await makeDoctor(), reason: SECRET });

    const res = await admin('post', `/admin/appointments/${visit.id}/cancel`);

    expect(res.status).toBe(200);
    expect(res.body.appointment).toMatchObject({ id: visit.id, status: 'cancelled' });
    expect(res.body.appointment).not.toHaveProperty('reason');
    expect((await Slot.findById(visit.slotId))?.status).toBe('free');
    const saved = await Appointment.findById(visit._id);
    expect([saved?.status, saved?.reason]).toEqual(['cancelled', SECRET]);
  });

  it('follows the same rules as everybody else: once, not after the start, and only real ids', async () => {
    const doctorId = await makeDoctor();
    const visit = await makeVisit({ doctorId });
    const started = await makeVisit({ doctorId, startsInMs: -HOUR });
    const cancel = (id: string) => admin('post', `/admin/appointments/${id}/cancel`);

    const results = await Promise.all([1, 2, 3, 4, 5].map(() => cancel(visit.id)));

    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect((await cancel(visit.id)).body.error.code).toBe('APPOINTMENT_NOT_CANCELLABLE');
    expect((await cancel(started.id)).body.error.code).toBe('APPOINTMENT_STARTED');
    expect((await cancel(new Types.ObjectId().toString())).status).toBe(404);
  });
});

describe('GET /admin/stats', () => {
  // 2031-03-10 in India runs from 2031-03-09T18:30Z to 2031-03-10T18:30Z.
  const now = new Date('2031-03-10T06:00:00Z'); // 11:30 in India
  const slotAt = async (doctorId: string, iso: string, status: 'free' | 'booked' = 'free') => {
    const start = new Date(iso);
    const end = new Date(start.getTime() + HOUR / 2);
    return Slot.create({ doctorId, start, end, status });
  };
  const visitAt = async (doctorId: string, iso: string, status: 'booked' | 'cancelled') => {
    const { _id: slotId, start, end } = await slotAt(doctorId, iso, 'booked');
    await Appointment.create({
      doctorId,
      patientId: new Types.ObjectId(),
      slotId,
      start,
      end,
      status,
    });
  };

  it('counts per Indian day, only what is real, and lists empty days too', async () => {
    const anika = await makeDoctor({ name: 'Anika Rao' });
    const gone = await makeDoctor({ name: 'Gone Away' });
    await admin('post', `/admin/doctors/${gone}/deactivate`);
    await admin('post', '/admin/doctors', {
      name: 'Priya Das',
      email: 'priya.das@example.com',
      speciality: 'Dentistry',
      consultationFee: 700,
    });
    await makePatient();
    await makePatient();

    await visitAt(anika, '2031-03-09T18:00:00Z', 'booked'); // 23:30 yesterday
    await visitAt(anika, '2031-03-09T18:30:00Z', 'booked'); // 00:00 today, already over: counts
    await visitAt(anika, '2031-03-10T07:00:00Z', 'booked'); // today
    await visitAt(anika, '2031-03-10T07:30:00Z', 'cancelled'); // not a visit any more
    await visitAt(anika, '2031-03-10T18:30:00Z', 'booked'); // 00:00 tomorrow
    await visitAt(anika, '2031-03-16T18:30:00Z', 'booked'); // the 8th day: too far
    await slotAt(anika, '2031-03-10T05:00:00Z'); // free, but already over
    await slotAt(anika, '2031-03-10T08:00:00Z');
    await slotAt(anika, '2031-03-16T18:00:00Z'); // last half hour of the 7th day
    await slotAt(gone, '2031-03-10T08:00:00Z'); // nobody can book this doctor

    expect(await getStats(now)).toEqual({
      timezone: 'Asia/Kolkata',
      doctors: { active: 1, invited: 1, off: 1 },
      patients: 2,
      days: [
        { date: '2031-03-10', visits: 2, free: 1 },
        { date: '2031-03-11', visits: 1, free: 0 },
        { date: '2031-03-12', visits: 0, free: 0 },
        { date: '2031-03-13', visits: 0, free: 0 },
        { date: '2031-03-14', visits: 0, free: 0 },
        { date: '2031-03-15', visits: 0, free: 0 },
        { date: '2031-03-16', visits: 0, free: 1 },
      ],
    });
  });

  it('answers over HTTP, also for an empty clinic', async () => {
    const res = await admin('get', '/admin/stats');

    expect(res.status).toBe(200);
    expect(res.body.doctors).toEqual({ active: 0, invited: 0, off: 0 });
    expect(res.body.days).toHaveLength(7);
  });
});

describe('the audit log', () => {
  const lines = async () =>
    (await AuditLog.find().sort({ _id: 1 }).lean()).map((l) => [
      l.action,
      l.resourceType,
      l.resourceId.toString(),
      l.actorId.toString(),
    ]);

  it('writes one line per change: who, what and which record', async () => {
    const created = await admin('post', '/admin/doctors', {
      name: 'Priya Das',
      email: 'priya.das@example.com',
      speciality: 'Dentistry',
      consultationFee: 700,
    });
    const id = created.body.doctor.id;
    const { token } = (await admin('post', `/admin/doctors/${id}/invite`)).body.invite;
    await client(app)('post', '/auth/accept-invite', { token, password: 'priya-chose-this' });
    await admin('patch', `/admin/doctors/${id}`, { consultationFee: 750 });
    await admin('post', `/admin/doctors/${id}/deactivate`);
    await admin('post', `/admin/doctors/${id}/activate`);
    const visit = await makeVisit({ doctorId: id, reason: SECRET });
    await admin('post', `/admin/appointments/${visit.id}/cancel`);

    expect(await lines()).toEqual([
      ['doctor.create', 'doctor', id, adminId],
      ['doctor.invite', 'doctor', id, adminId],
      ['doctor.join', 'doctor', id, id], // done by the doctor
      ['doctor.update', 'doctor', id, adminId],
      ['doctor.deactivate', 'doctor', id, adminId],
      ['doctor.activate', 'doctor', id, adminId],
      ['appointment.cancel', 'appointment', visit.id, adminId],
    ]);
    const raw = JSON.stringify(await AuditLog.find().lean());
    expect(raw).not.toMatch(/Priya|@|private|750/); // ids only
    expect(raw).toContain('"ip":"127.0.0.1"');
  });

  it('writes nothing for reading, or for a change that was refused', async () => {
    await admin('get', '/admin/doctors');
    await admin('get', '/admin/appointments');
    await admin('post', '/admin/doctors', { name: 'Incomplete' });
    await admin('post', `/admin/appointments/${new Types.ObjectId()}/cancel`);

    expect(await lines()).toEqual([]);
  });

  it('does not fail a finished change when the line cannot be saved', async () => {
    const id = await makeDoctor();
    jest.spyOn(AuditLog, 'create').mockRejectedValueOnce(new Error('disk full'));

    const res = await admin('post', `/admin/doctors/${id}/deactivate`);

    expect(res.status).toBe(200);
    expect((await User.findById(id))?.active).toBe(false);
  });
});
