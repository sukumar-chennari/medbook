import pino from 'pino';
import { sendReminder } from '../src/jobs/reminders';
import { Appointment } from '../src/models/appointment';
import { DoctorProfile } from '../src/models/doctor-profile';
import { Notification } from '../src/models/notification';
import { Slot } from '../src/models/slot';
import { User } from '../src/models/user';
import { notify, saveNotification } from '../src/services/notification.service';
import {
  adminId,
  client,
  HOUR,
  makeFreeSlot,
  makePatient,
  makeVisit,
  tokenFor,
} from './helpers/admin';
import { clearTestDb, DB_START_TIMEOUT_MS, startTestDb, stopTestDb } from './helpers/db';
import { makeDoctor } from './helpers/doctors';
import { createFakeDoorbell } from './helpers/fake-doorbell';
import { createFakeMailer } from './helpers/fake-mailer';
import { buildApp } from './helpers/session';

const doorbell = createFakeDoorbell();
const app = buildApp({ doorbell });

beforeAll(async () => {
  await startTestDb();
  await Promise.all(
    [User, DoctorProfile, Slot, Appointment, Notification].map((collection) => collection.init()),
  );
}, DB_START_TIMEOUT_MS);
afterEach(async () => {
  jest.restoreAllMocks();
  doorbell.rings.length = 0;
  await clearTestDb();
});
afterAll(stopTestDb);

// A patient, a doctor and an admin, each with their own requests, and what is behind their bell.
async function people() {
  const doctorId = await makeDoctor({ name: 'Anika Rao', speciality: 'Cardiology' });
  const patientId = await makePatient('Asha Patient');
  const patient = client(app, tokenFor(patientId, 'patient'));
  const doctor = client(app, tokenFor(doctorId, 'doctor'));
  const admin = client(app, tokenFor(adminId, 'admin'));
  const bell = async (who: typeof patient) => (await who('get', '/notifications')).body;
  const kinds = async (who: typeof patient) =>
    ((await bell(who)).notifications as { kind: string }[]).map((n) => n.kind);
  const visit = (startsInMs?: number) =>
    makeVisit({ doctorId, patientId, startsInMs, reason: 'chest pain' });
  return { doctorId, patientId, patient, doctor, admin, bell, kinds, visit };
}

describe('who hears about what', () => {
  it('tells the doctor about a new visit, and not the patient who booked it', async () => {
    const { doctorId, patientId, patient, doctor, bell } = await people();
    const slot = await makeFreeSlot(doctorId);

    const { body } = await patient('post', '/appointments', {
      slotId: slot.id,
      reason: 'chest pain',
    });

    expect(await bell(doctor)).toEqual({
      unread: 1,
      notifications: [
        {
          id: expect.any(String),
          kind: 'booked',
          read: false,
          createdAt: expect.any(String),
          visit: {
            id: body.appointment.id,
            start: slot.start.toISOString(),
            patient: { id: patientId, name: 'Asha Patient' },
          },
        },
      ],
    });
    expect(await bell(patient)).toEqual({ unread: 0, notifications: [] });
  });

  it('says "moved" once, with the time before, and not "booked" and "cancelled"', async () => {
    const { doctorId, patient, doctor, bell, kinds, visit } = await people();
    const old = await visit();
    const slot = await makeFreeSlot(doctorId, 48 * HOUR);

    await patient('post', `/appointments/${old.id}/reschedule`, { slotId: slot.id });

    const { notifications } = await bell(doctor);
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toMatchObject({
      kind: 'moved',
      visit: { start: slot.start.toISOString() },
      previousStart: old.start.toISOString(),
    });
    expect(await kinds(patient)).toEqual([]);
  });

  it('tells the other one of the two when a visit is cancelled', async () => {
    const { patient, doctor, kinds, bell, visit } = await people();

    await patient('post', `/appointments/${(await visit()).id}/cancel`);
    expect([await kinds(patient), await kinds(doctor)]).toEqual([[], ['cancelledByPatient']]);

    await doctor('post', `/appointments/${(await visit()).id}/cancel`);
    expect([await kinds(patient), await kinds(doctor)]).toEqual([
      ['cancelledByDoctor'],
      ['cancelledByPatient'],
    ]);
    expect((await bell(patient)).notifications[0].visit.doctor).toMatchObject({
      name: 'Anika Rao',
      speciality: 'Cardiology',
    });
  });

  it('tells both when the clinic cancels', async () => {
    const { patient, doctor, admin, kinds, visit } = await people();

    await admin('post', `/admin/appointments/${(await visit()).id}/cancel`);

    expect([await kinds(patient), await kinds(doctor)]).toEqual([
      ['cancelledByClinic'],
      ['cancelledByClinic'],
    ]);
  });

  it('says nothing when the change did not work', async () => {
    const { patient, doctor, admin, visit } = await people();
    const cancelled = await visit();
    await Appointment.updateOne({ _id: cancelled._id }, { status: 'cancelled' });

    const answers = await Promise.all([
      patient('post', `/appointments/${cancelled.id}/cancel`),
      doctor('post', `/appointments/${cancelled.id}/cancel`),
      admin('post', `/admin/appointments/${cancelled.id}/cancel`),
    ]);

    expect(answers.map((res) => res.status)).toEqual([409, 409, 409]);
    expect(await Notification.countDocuments()).toBe(0);
  });

  it('never sends the reason, and stores only ids', async () => {
    const { patient, doctor, bell, visit } = await people();
    const { id } = await visit();
    await patient('post', `/appointments/${id}/cancel`);

    expect(JSON.stringify(await bell(doctor))).not.toMatch(/chest pain|example\.com/);
    const stored = await Notification.findOne().lean();
    expect(Object.keys(stored!).sort()).toEqual(
      ['__v', '_id', 'appointmentId', 'createdAt', 'kind', 'userId'].sort(),
    );
  });
});

describe('reminders behind the bell', () => {
  const mailer = createFakeMailer();
  const deps = { mailer, doorbell, webUrl: '' };
  beforeEach(() => (mailer.down = false));

  it('is there once, even when the email failed and the job ran again', async () => {
    const { patient, doctor, kinds, visit } = await people();
    const { id } = await visit(20 * HOUR);

    mailer.down = true;
    await expect(sendReminder(id, 'day', deps)).rejects.toThrow('Email not sent');
    expect(await kinds(patient)).toEqual(['dayBefore']); // the bell does not need the mail server
    mailer.down = false;
    await sendReminder(id, 'day', deps);

    expect(await kinds(patient)).toEqual(['dayBefore']);
    expect(await kinds(doctor)).toEqual([]);
  });

  it('shows "one hour before" instead of "one day before", not both', async () => {
    const { patient, bell, visit } = await people();
    const { id } = await visit(HOUR / 2);
    await saveNotification(doorbell, 'dayBefore', id);
    await saveNotification(doorbell, 'hourBefore', id);

    const { unread, notifications } = await bell(patient);

    expect(notifications.map((n: { kind: string }) => n.kind)).toEqual(['hourBefore']);
    expect(unread).toBe(1); // the hidden one is not counted either
  });

  it('disappears when the visit has started or was cancelled', async () => {
    const { patient, kinds, visit } = await people();
    const [started, cancelled] = [await visit(-HOUR), await visit()];
    await saveNotification(doorbell, 'hourBefore', started.id);
    await saveNotification(doorbell, 'dayBefore', cancelled.id);
    await Appointment.updateOne({ _id: cancelled._id }, { status: 'cancelled' });

    expect(await kinds(patient)).toEqual([]);
  });
});

describe('the doorbell', () => {
  it('rings for exactly those who got a message', async () => {
    const { doctorId, patientId, patient, doctor, admin, visit } = await people();
    const slot = await makeFreeSlot(doctorId, 48 * HOUR);

    await patient('post', '/appointments', { slotId: slot.id });
    await doctor('post', `/appointments/${(await visit()).id}/cancel`);
    await admin('post', `/admin/appointments/${(await visit()).id}/cancel`);
    await sendReminder((await visit(HOUR / 2)).id, 'hour', {
      mailer: createFakeMailer(),
      doorbell,
      webUrl: '',
    });

    expect(doorbell.rings).toEqual([[doctorId], [patientId], [patientId, doctorId], [patientId]]);
  });

  it('rings only after the message is there to be found', async () => {
    const { visit } = await people();
    const { id } = await visit();
    const found: Promise<number>[] = [];

    await saveNotification(
      { ring: () => void found.push(Notification.countDocuments().exec()) },
      'dayBefore',
      id,
    );

    expect(await Promise.all(found)).toEqual([1]);
  });
});

describe('POST /notifications/read', () => {
  it('marks the messages that were shown, and leaves one that just arrived', async () => {
    const { patient, doctor, bell, visit } = await people();
    await patient('post', `/appointments/${(await visit()).id}/cancel`);
    const shown = (await bell(doctor)).notifications.map((n: { id: string }) => n.id);
    await patient('post', `/appointments/${(await visit()).id}/cancel`);

    expect((await doctor('post', '/notifications/read', { ids: shown })).status).toBe(204);

    const { unread, notifications } = await bell(doctor);
    expect(unread).toBe(1);
    expect(notifications.map((n: { read: boolean }) => n.read)).toEqual([false, true]); // newest first
  });

  it("does not touch somebody else's messages", async () => {
    const { patient, doctor, bell, visit } = await people();
    await patient('post', `/appointments/${(await visit()).id}/cancel`);
    const ids = (await bell(doctor)).notifications.map((n: { id: string }) => n.id);

    expect((await patient('post', '/notifications/read', { ids })).status).toBe(204);

    expect((await bell(doctor)).unread).toBe(1);
  });

  it('refuses ids that are not ids', async () => {
    const { patient } = await people();

    for (const body of [{}, { ids: [] }, { ids: ['nope'] }, { ids: [{ $gt: '' }] }]) {
      expect((await patient('post', '/notifications/read', body)).status).toBe(400);
    }
  });
});

describe('the door', () => {
  it.each(['get /notifications', 'post /notifications/read'])('%s', async (route) => {
    const [method, path] = route.split(' ') as ['get' | 'post', string];

    expect((await client(app, 'not-a-token')(method, path)).status).toBe(401);
    expect((await client(app)(method, path)).status).toBe(403); // the admin
  });
});

describe('saving', () => {
  // Two jobs can both see "not there yet" and both insert. Then only the database can say no.
  it('cannot be there twice: MongoDB refuses a second copy', async () => {
    const { patientId, visit } = await people();
    const { id } = await visit();
    await saveNotification(doorbell, 'dayBefore', id);

    const copy = Notification.create({ userId: patientId, appointmentId: id, kind: 'dayBefore' });

    await expect(copy).rejects.toThrow('E11000');
  });

  it('a message that was read stays read when it is saved again', async () => {
    const { patient, bell, visit } = await people();
    const { id } = await visit();
    await saveNotification(doorbell, 'dayBefore', id);
    const shown = (await bell(patient)).notifications.map((n: { id: string }) => n.id);
    await patient('post', '/notifications/read', { ids: shown });

    await Promise.all(
      [1, 2, 3].map(() => notify({ log: pino({ level: 'silent' }), doorbell }, 'dayBefore', id)),
    );

    expect(await bell(patient)).toMatchObject({ unread: 0, notifications: [{ read: true }] });
  });

  it('cancels the visit even if the message cannot be saved, and logs only ids', async () => {
    const lines: string[] = [];
    const logger = pino({ level: 'error' }, { write: (line: string) => void lines.push(line) });
    jest.spyOn(Notification, 'bulkWrite').mockRejectedValue(new Error('disk full'));
    const { patientId, visit } = await people();
    const { id } = await visit();

    const res = await client(buildApp({ logger, doorbell }), tokenFor(patientId, 'patient'))(
      'post',
      `/appointments/${id}/cancel`,
    );

    expect(res.status).toBe(200);
    expect(res.body.appointment.status).toBe('cancelled');
    expect(lines.join('')).toMatch(new RegExp(`${id}.*notification not saved`));
    expect(lines.join('')).not.toMatch(/chest pain|Asha/);
    expect(doorbell.rings).toEqual([]);
  });

  it('is deleted by MongoDB after 90 days', async () => {
    const indexes = await Notification.collection.indexes();

    expect(indexes.find((index) => index.expireAfterSeconds)).toMatchObject({
      key: { createdAt: 1 },
      expireAfterSeconds: 90 * 24 * 60 * 60,
    });
  });
});
