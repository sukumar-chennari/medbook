import { Types } from 'mongoose';
import { Appointment } from '../src/models/appointment';
import { clearTestDb, DB_START_TIMEOUT_MS, startTestDb, stopTestDb } from './helpers/db';

beforeAll(async () => {
  await startTestDb();
  await Appointment.init(); // build the indexes before the tests rely on them
}, DB_START_TIMEOUT_MS);

afterEach(clearTestDb);
afterAll(stopTestDb);

const start = new Date('2030-01-07T04:30:00.000Z');
const appointment = (slotId: Types.ObjectId, overrides: Record<string, unknown> = {}) => ({
  patientId: new Types.ObjectId(),
  doctorId: new Types.ObjectId(),
  slotId,
  start,
  end: new Date(start.getTime() + 30 * 60_000),
  ...overrides,
});

describe('Appointment model', () => {
  it('saves with status booked and an empty reason by default', async () => {
    const saved = await Appointment.create(appointment(new Types.ObjectId()));

    expect(saved.status).toBe('booked');
    expect(saved.reason).toBe('');
  });

  it('refuses a second booked appointment for the same slot, enforced by the database', async () => {
    const slotId = new Types.ObjectId();
    await Appointment.create(appointment(slotId));

    await expect(Appointment.create(appointment(slotId))).rejects.toMatchObject({ code: 11000 });
  });

  it('allows a new booking for a slot whose earlier appointment was cancelled', async () => {
    const slotId = new Types.ObjectId();
    await Appointment.create(appointment(slotId, { status: 'cancelled' }));

    await expect(Appointment.create(appointment(slotId))).resolves.toBeDefined();
    await expect(
      Appointment.create(appointment(slotId, { status: 'cancelled' })),
    ).resolves.toBeDefined();
  });

  it('rejects an unknown status and a reason over 500 characters', async () => {
    const slotId = new Types.ObjectId();

    await expect(Appointment.create(appointment(slotId, { status: 'maybe' }))).rejects.toThrow(
      /status/,
    );
    await expect(
      Appointment.create(appointment(slotId, { reason: 'x'.repeat(501) })),
    ).rejects.toThrow(/reason/);
  });

  it('has indexes for the history lists (by patient and by doctor, sorted by time)', async () => {
    const keys = (await Appointment.collection.indexes()).map((index) => JSON.stringify(index.key));

    expect(keys).toContain(JSON.stringify({ patientId: 1, start: 1 }));
    expect(keys).toContain(JSON.stringify({ doctorId: 1, start: 1 }));
  });
});
