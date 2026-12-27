import pino from 'pino';
import { createReminderQueue, sendReminder } from '../src/jobs/reminders';
import { Appointment } from '../src/models/appointment';
import { DoctorProfile } from '../src/models/doctor-profile';
import { Slot } from '../src/models/slot';
import { User } from '../src/models/user';
import { client, HOUR, makeFreeSlot, makePatient, makeVisit, tokenFor } from './helpers/admin';
import { clearTestDb, DB_START_TIMEOUT_MS, startTestDb, stopTestDb } from './helpers/db';
import { makeDoctor } from './helpers/doctors';
import { createFakeDoorbell } from './helpers/fake-doorbell';
import { createFakeMailer } from './helpers/fake-mailer';
import { buildApp } from './helpers/session';

const MINUTE = HOUR / 60;

beforeAll(async () => {
  await startTestDb();
  await Promise.all([User.init(), DoctorProfile.init(), Slot.init(), Appointment.init()]);
}, DB_START_TIMEOUT_MS);
afterEach(clearTestDb);
afterAll(stopTestDb);

describe('planning reminders', () => {
  const planned: { id: string; start: Date }[] = [];
  const app = buildApp({ reminders: { plan: async (visit) => void planned.push(visit) } });
  let offline: ReturnType<typeof createReminderQueue> | undefined;
  beforeEach(() => (planned.length = 0));
  // Here and not at the end of the test: if the test fails, an open connection would keep Jest
  // running forever.
  afterEach(() => offline?.close());

  it('plans them for a new visit, and for the new time when a visit is moved', async () => {
    const doctorId = await makeDoctor();
    const patient = client(app, tokenFor(await makePatient(), 'patient'));
    const [first, second] = [await makeFreeSlot(doctorId), await makeFreeSlot(doctorId, 48 * HOUR)];

    const booked = await patient('post', '/appointments', { slotId: first.id });
    const moved = await patient('post', `/appointments/${booked.body.appointment.id}/reschedule`, {
      slotId: second.id,
    });

    expect([booked.status, moved.status]).toEqual([201, 200]);
    expect(planned.map(({ id, start }) => ({ id, start }))).toEqual([
      { id: booked.body.appointment.id, start: first.start },
      { id: moved.body.appointment.id, start: second.start },
    ]);
  });

  it('plans nothing when the booking fails', async () => {
    const doctorId = await makeDoctor();
    const patient = client(app, tokenFor(await makePatient(), 'patient'));
    const slot = await makeFreeSlot(doctorId);
    await Slot.updateOne({ _id: slot._id }, { status: 'booked' });

    expect((await patient('post', '/appointments', { slotId: slot.id })).status).toBe(409);
    expect(planned).toHaveLength(0);
  });

  it('books the visit even when Redis is down, quickly, and logs only the id', async () => {
    const lines: string[] = [];
    const logger = pino({ level: 'error' }, { write: (line: string) => void lines.push(line) });
    offline = createReminderQueue('redis://127.0.0.1:1', logger); // nobody lives there
    const patient = client(
      buildApp({ reminders: offline }),
      tokenFor(await makePatient(), 'patient'),
    );
    const slot = await makeFreeSlot(await makeDoctor(), 48 * HOUR);

    const startedAt = Date.now();
    const res = await patient('post', '/appointments', { slotId: slot.id, reason: 'secret pain' });

    expect(res.status).toBe(201);
    expect(Date.now() - startedAt).toBeLessThan(2_000);
    const line = lines.find((text) => text.includes('reminders not planned'));
    expect(line).toContain(res.body.appointment.id);
    expect(lines.join('')).not.toContain('secret pain');
  });
});

describe('sendReminder', () => {
  const mailer = createFakeMailer();
  const deps = { mailer, doorbell: createFakeDoorbell(), webUrl: 'http://localhost:5173' };
  beforeEach(() => {
    mailer.sent = [];
    mailer.down = false;
  });

  async function visitWith(options: Partial<Parameters<typeof makeVisit>[0]> = {}) {
    return makeVisit({
      doctorId: await makeDoctor({ name: 'Anika Rao', speciality: 'Cardiology' }),
      patientId: await makePatient('Asha Patient'),
      reason: 'chest pain',
      ...options,
    });
  }
  const before = (visit: { start: Date }, ms: number) => new Date(visit.start.getTime() - ms);

  it('writes to the patient, without the reason or the speciality', async () => {
    const visit = await visitWith();

    expect(await sendReminder(visit.id, 'day', deps, before(visit, 24 * HOUR))).toBe(true);

    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0].to.name).toBe('Asha Patient');
    expect(mailer.sent[0].text).toContain('Dr. Anika Rao');
    expect(JSON.stringify(mailer.sent[0])).not.toMatch(/chest pain|cardiology/i);
  });

  it.each(['cancelled', 'completed'] as const)('stays silent for a %s visit', async (status) => {
    const visit = await visitWith({ status });

    expect(await sendReminder(visit.id, 'hour', deps, before(visit, HOUR))).toBe(false);
    expect(mailer.sent).toHaveLength(0);
  });

  it('stays silent when the visit or the patient is gone', async () => {
    const visit = await visitWith();
    await User.deleteOne({ _id: visit.patientId });
    expect(await sendReminder(visit.id, 'hour', deps, before(visit, HOUR))).toBe(false);

    await Appointment.deleteOne({ _id: visit._id });
    expect(await sendReminder(visit.id, 'hour', deps, before(visit, HOUR))).toBe(false);
    expect(mailer.sent).toHaveLength(0);
  });

  // The worker was off and catches up.
  it('sends a late reminder only while it still helps, and never two at once', async () => {
    const visit = await visitWith();
    const send = (kind: 'day' | 'hour', ms: number) =>
      sendReminder(visit.id, kind, deps, before(visit, ms));

    expect(await send('day', 3 * HOUR)).toBe(true); // late, but good to know
    expect(await send('day', 40 * MINUTE)).toBe(false); // the "hour" one is due as well
    expect(await send('hour', 40 * MINUTE)).toBe(true);
    expect(await send('hour', 0)).toBe(false); // it has started
    expect(mailer.sent).toHaveLength(2);
  });

  it('fails loudly when the mail server is down, so that the job is tried again', async () => {
    const visit = await visitWith();
    mailer.down = true;

    await expect(sendReminder(visit.id, 'hour', deps, before(visit, HOUR))).rejects.toThrow(
      'Email not sent',
    );
  });
});
