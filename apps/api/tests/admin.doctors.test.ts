import { Types } from 'mongoose';
import request from 'supertest';
import { buildOpenApiSpec } from '../src/docs/openapi';
import { Appointment } from '../src/models/appointment';
import { DoctorProfile } from '../src/models/doctor-profile';
import { Slot } from '../src/models/slot';
import { User } from '../src/models/user';
import { generateSlotsForAllDoctors } from '../src/services/slot.service';
import {
  client,
  makeFreeSlot,
  makePatient,
  makeVisit,
  tokenFor,
  adminId,
  HOUR,
} from './helpers/admin';
import { clearTestDb, DB_START_TIMEOUT_MS, startTestDb, stopTestDb } from './helpers/db';
import { makeDoctor } from './helpers/doctors';
import { createFakeMailer } from './helpers/fake-mailer';
import { buildApp } from './helpers/session';

const mailer = createFakeMailer();
const app = buildApp({ mailer });
const admin = client(app);

beforeAll(async () => {
  await startTestDb();
  await Promise.all([User.init(), DoctorProfile.init(), Slot.init(), Appointment.init()]);
}, DB_START_TIMEOUT_MS);

afterEach(async () => {
  jest.restoreAllMocks();
  mailer.sent = [];
  mailer.down = false;
  await clearTestDb();
});
afterAll(stopTestDb);

const newDoctor = {
  name: 'Priya Das',
  email: 'priya.das@example.com',
  speciality: 'Dentistry',
  bio: 'Gentle dental care.',
  consultationFee: 700,
};
const unknownId = () => new Types.ObjectId().toString();

describe('the door of /admin', () => {
  // Taken from the docs, and docs.test.ts proves the docs list every real route. So a new admin
  // route is checked here without anybody remembering to add it.
  const spec = buildOpenApiSpec() as { paths: Record<string, Record<string, unknown>> };
  const routes = Object.entries(spec.paths)
    .filter(([path]) => path.startsWith('/admin'))
    .flatMap(([path, ops]) =>
      Object.keys(ops).map((method) => [method, path.replace('{id}', unknownId())] as const),
    );

  it('finds the routes to check', () => {
    expect(routes.length).toBeGreaterThanOrEqual(10);
  });

  it.each(routes)('%s %s: 401 without a login, 403 for patients and doctors', async (m, path) => {
    const method = m as 'get' | 'post' | 'patch';

    expect((await request(app)[method](path)).status).toBe(401);
    for (const role of ['patient', 'doctor'] as const) {
      const res = await client(app, tokenFor(unknownId(), role))(method, path);
      expect([role, res.status]).toEqual([role, 403]);
    }
  });
});

describe('POST /admin/doctors', () => {
  it('creates an invited doctor without a password, and shows the invite token once', async () => {
    const res = await admin('post', '/admin/doctors', newDoctor);

    expect(res.status).toBe(201);
    expect(res.body.doctor).toEqual({
      ...newDoctor,
      id: expect.any(String),
      status: 'invited',
      inviteExpiresAt: res.body.invite.expiresAt,
      upcomingVisits: 0,
      nextFreeAt: null,
    });
    const hoursLeft = (Date.parse(res.body.invite.expiresAt) - Date.now()) / HOUR;
    expect(hoursLeft).toBeGreaterThan(71.9);
    expect(hoursLeft).toBeLessThanOrEqual(72);

    const user = await User.findOne({ email: newDoctor.email }).select(
      '+passwordHash +inviteTokenHash',
    );
    expect(user?.role).toBe('doctor');
    expect(user?.passwordHash).toBeUndefined();
    // Only a hash is stored: whoever reads the database cannot use the link.
    expect(JSON.stringify(user)).not.toContain(res.body.invite.token);
    const later = await admin('get', `/admin/doctors/${res.body.doctor.id}`);
    expect(JSON.stringify(later.body)).not.toMatch(/token|hash/i);
  });

  it('emails the link to the doctor, and a new link replaces it', async () => {
    const { body } = await admin('post', '/admin/doctors', newDoctor);
    const again = await admin('post', `/admin/doctors/${body.doctor.id}/invite`);

    expect([body.invite.emailed, again.body.invite.emailed]).toEqual([true, true]);
    expect(mailer.sent.map((email) => email.to.address)).toEqual([
      newDoctor.email,
      newDoctor.email,
    ]);
    expect(mailer.sent[0].text).toContain(`http://localhost:5173/invite#${body.invite.token}`);
    expect(mailer.sent[1].text).toContain(`/invite#${again.body.invite.token}`);
    expect(mailer.sent[1].text).not.toContain(body.invite.token);
  });

  it('still adds the doctor when the mail server is down, and says so', async () => {
    mailer.down = true;

    const res = await admin('post', '/admin/doctors', newDoctor);

    expect(res.status).toBe(201);
    expect(res.body.invite).toMatchObject({ emailed: false, token: expect.any(String) });
    expect(await User.countDocuments({ email: newDoctor.email })).toBe(1);
  });

  it('keeps an invited doctor out of the public search', async () => {
    const { body } = await admin('post', '/admin/doctors', newDoctor);

    expect((await request(app).get('/doctors')).body.total).toBe(0);
    expect((await request(app).get(`/doctors/${body.doctor.id}`)).status).toBe(404);
    expect((await request(app).get(`/doctors/${body.doctor.id}/slots`)).status).toBe(404);
  });

  it('refuses an email that is already used, in any letter case', async () => {
    await admin('post', '/admin/doctors', newDoctor);

    const res = await admin('post', '/admin/doctors', {
      ...newDoctor,
      email: 'PRIYA.DAS@example.com',
    });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_TAKEN');
    expect(await User.countDocuments()).toBe(1);
    expect(await DoctorProfile.countDocuments()).toBe(1);
  });

  it('leaves no half-made account behind when the profile cannot be saved', async () => {
    jest.spyOn(DoctorProfile, 'create').mockRejectedValueOnce(new Error('disk full'));

    const res = await admin('post', '/admin/doctors', newDoctor);

    expect(res.status).toBe(500);
    expect(await User.countDocuments()).toBe(0);
    expect((await admin('post', '/admin/doctors', newDoctor)).status).toBe(201); // can try again
  });

  it('ignores a role or a password in the body', async () => {
    const res = await admin('post', '/admin/doctors', {
      ...newDoctor,
      role: 'admin',
      password: 'chosen-by-the-admin',
    });

    const user = await User.findById(res.body.doctor.id).select('+passwordHash');
    expect(user?.role).toBe('doctor');
    expect(user?.passwordHash).toBeUndefined();
  });

  it.each([
    ['no name', { name: ' ' }, 'name'],
    ['a bad email', { email: 'priya' }, 'email'],
    ['no speciality', { speciality: '' }, 'speciality'],
    ['a fee with paise', { consultationFee: 499.99 }, 'consultationFee'],
    ['a negative fee', { consultationFee: -1 }, 'consultationFee'],
    ['a fee sent as text', { consultationFee: '700' }, 'consultationFee'],
    ['a very long bio', { bio: 'x'.repeat(1001) }, 'bio'],
  ])('rejects %s', async (_label, change, field) => {
    const res = await admin('post', '/admin/doctors', { ...newDoctor, ...change });

    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe(field);
  });
});

describe('GET /admin/doctors', () => {
  it('lists every status with email and visits to come, and can filter and search', async () => {
    const anika = await makeDoctor({ name: 'Anika Rao', speciality: 'Cardiology' });
    const vikram = await makeDoctor({ name: 'Vikram Sethi', speciality: 'Cardiology' });
    await admin('post', '/admin/doctors', newDoctor);
    await admin('post', `/admin/doctors/${vikram}/deactivate`);
    await makeVisit({ doctorId: anika });
    await makeVisit({ doctorId: anika, startsInMs: 48 * HOUR });
    await makeVisit({ doctorId: anika, startsInMs: -HOUR }); // over: not "to come"
    await makeVisit({ doctorId: anika, startsInMs: 72 * HOUR, status: 'cancelled' });

    const all = await admin('get', '/admin/doctors');
    const summary = (res: request.Response) =>
      res.body.doctors.map((d: { name: string; status: string; upcomingVisits: number }) => [
        d.name,
        d.status,
        d.upcomingVisits,
      ]);

    expect(all.body.total).toBe(3);
    expect(summary(all)).toEqual([
      ['Anika Rao', 'active', 2],
      ['Priya Das', 'invited', 0],
      ['Vikram Sethi', 'off', 0],
    ]);
    expect(all.body.doctors[1].email).toBe(newDoctor.email);
    for (const [status, name] of [
      ['active', 'Anika Rao'],
      ['invited', 'Priya Das'],
      ['off', 'Vikram Sethi'],
    ]) {
      const res = await admin('get', `/admin/doctors?status=${status}`);
      expect(res.body.doctors.map((d: { name: string }) => d.name)).toEqual([name]);
    }
    expect((await admin('get', '/admin/doctors?q=cardio')).body.total).toBe(2);
    expect((await admin('get', '/admin/doctors?status=gone')).status).toBe(400);
  });
});

describe('PATCH /admin/doctors/:id', () => {
  it('changes only what was sent, and the name in both places', async () => {
    const id = await makeDoctor({ name: 'Anika Rao', bio: 'Hearts.', consultationFee: 800 });

    const res = await admin('patch', `/admin/doctors/${id}`, { name: 'Anika Rao Menon' });

    expect(res.status).toBe(200);
    // The bio is the trap: a default of '' in the schema would have erased it.
    expect(res.body.doctor).toMatchObject({
      name: 'Anika Rao Menon',
      bio: 'Hearts.',
      consultationFee: 800,
    });
    expect((await User.findById(id))?.name).toBe('Anika Rao Menon');
    expect((await DoctorProfile.findOne({ userId: id }))?.name).toBe('Anika Rao Menon');
  });

  it('can empty the bio on purpose', async () => {
    const id = await makeDoctor({ bio: 'Hearts.' });

    const res = await admin('patch', `/admin/doctors/${id}`, { bio: '' });

    expect(res.body.doctor.bio).toBe('');
  });

  it('refuses an empty change, a change of email only, bad values and unknown doctors', async () => {
    const id = await makeDoctor();
    const patient = await makePatient();

    expect((await admin('patch', `/admin/doctors/${id}`, {})).status).toBe(400);
    expect(
      (await admin('patch', `/admin/doctors/${id}`, { email: 'new@example.com' })).status,
    ).toBe(400);
    expect((await admin('patch', `/admin/doctors/${id}`, { consultationFee: 1.5 })).status).toBe(
      400,
    );
    expect((await admin('patch', `/admin/doctors/${unknownId()}`, { bio: 'x' })).status).toBe(404);
    expect((await admin('patch', `/admin/doctors/${patient}`, { name: 'x' })).status).toBe(404);
    expect((await User.findById(patient))?.name).toBe('Asha Patient');
  });
});

describe('switching a doctor off and on', () => {
  const switchOff = (id: string) => admin('post', `/admin/doctors/${id}/deactivate`);
  const switchOn = (id: string) => admin('post', `/admin/doctors/${id}/activate`);

  it('hides the doctor everywhere patients look, and shows them again', async () => {
    const id = await makeDoctor({ name: 'Anika Rao' });
    await makeFreeSlot(id);

    const off = await switchOff(id);

    expect(off.status).toBe(200);
    expect(off.body.doctor).toMatchObject({ status: 'off', nextFreeAt: null });
    expect((await request(app).get('/doctors')).body.total).toBe(0);
    expect((await request(app).get(`/doctors/${id}`)).status).toBe(404);
    expect((await request(app).get(`/doctors/${id}/slots`)).status).toBe(404);

    const on = await switchOn(id);

    expect(on.body.doctor).toMatchObject({ status: 'active', nextFreeAt: expect.any(String) });
    expect((await request(app).get('/doctors')).body.total).toBe(1);
  });

  it('keeps booked visits: the patient still sees the visit and the doctor\u2019s name', async () => {
    const id = await makeDoctor({ name: 'Anika Rao' });
    const patientId = await makePatient();
    const visit = await makeVisit({ doctorId: id, patientId });

    const off = await switchOff(id);
    const mine = await client(app, tokenFor(patientId, 'patient'))('get', '/appointments');

    expect(off.body.doctor.upcomingVisits).toBe(1);
    expect(mine.body.appointments).toHaveLength(1);
    expect(mine.body.appointments[0]).toMatchObject({
      id: visit.id,
      status: 'booked',
      doctor: { name: 'Anika Rao' },
    });
  });

  it('refuses a booking from a page that was opened earlier, and gives the slot back', async () => {
    const id = await makeDoctor();
    const slot = await makeFreeSlot(id);
    await switchOff(id);
    const patient = client(app, tokenFor(await makePatient(), 'patient'));

    const refused = await patient('post', '/appointments', { slotId: slot.id });

    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('DOCTOR_UNAVAILABLE');
    expect(await Appointment.countDocuments()).toBe(0);
    expect((await Slot.findById(slot._id))?.status).toBe('free');

    await switchOn(id);
    expect((await patient('post', '/appointments', { slotId: slot.id })).status).toBe(201);
  });

  it('refuses moving a visit to another time, and the old visit stays', async () => {
    const id = await makeDoctor();
    const patientId = await makePatient();
    const visit = await makeVisit({ doctorId: id, patientId });
    const other = await makeFreeSlot(id, 48 * HOUR);
    await switchOff(id);

    const res = await client(app, tokenFor(patientId, 'patient'))(
      'post',
      `/appointments/${visit.id}/reschedule`,
      { slotId: other.id },
    );

    expect(res.body.error.code).toBe('DOCTOR_UNAVAILABLE');
    expect((await Appointment.findById(visit._id))?.status).toBe('booked');
    expect((await Slot.findById(other._id))?.status).toBe('free');
  });

  it('makes no new slots while the doctor is off, and fills the calendar when back on', async () => {
    const id = await makeDoctor();
    const everyDay = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
      dayOfWeek,
      startTime: '10:00',
      endTime: '11:00',
    }));
    await DoctorProfile.updateOne({ userId: id }, { weeklyAvailability: everyDay });
    await switchOff(id);

    expect(await generateSlotsForAllDoctors()).toBe(0);

    await switchOn(id);
    expect(await Slot.countDocuments({ doctorId: id })).toBeGreaterThanOrEqual(54); // 27 or 28 days
  });

  it('brings an invited doctor back as invited, not as active', async () => {
    const { body } = await admin('post', '/admin/doctors', newDoctor);
    const id = body.doctor.id;

    expect((await switchOff(id)).body.doctor.status).toBe('off');
    expect((await switchOn(id)).body.doctor.status).toBe('invited');
  });

  it('is safe to repeat, and works on doctors only', async () => {
    const id = await makeDoctor();
    const patient = await makePatient();

    expect((await switchOff(id)).status).toBe(200);
    expect((await switchOff(id)).status).toBe(200);
    expect((await switchOff(patient)).status).toBe(404);
    expect((await switchOff(adminId)).status).toBe(404);
    expect((await switchOn(unknownId())).status).toBe(404);
    expect((await User.findById(patient))?.active).toBe(true);
  });

  it('treats accounts made before the switch existed as active', async () => {
    const id = await makeDoctor({ name: 'Old Account' });
    await User.updateOne({ _id: id }, { $unset: { active: 1 } });
    const slot = await makeFreeSlot(id);
    const patient = client(app, tokenFor(await makePatient(), 'patient'));

    expect((await request(app).get('/doctors')).body.total).toBe(1);
    expect((await admin('get', '/admin/doctors?status=active')).body.doctors[0].status).toBe(
      'active',
    );
    expect((await patient('post', '/appointments', { slotId: slot.id })).status).toBe(201);
  });
});
