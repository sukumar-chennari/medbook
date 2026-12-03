import { Types } from 'mongoose';
import { Slot } from '../src/models/slot';
import { clearTestDb, DB_START_TIMEOUT_MS, startTestDb, stopTestDb } from './helpers/db';

beforeAll(async () => {
  await startTestDb();
  await Slot.init(); // make sure the unique index exists
}, DB_START_TIMEOUT_MS);

afterEach(clearTestDb);
afterAll(stopTestDb);

const start = new Date('2026-12-07T04:30:00Z');
const end = new Date('2026-12-07T05:00:00Z');
const slotFor = (doctorId: Types.ObjectId, from = start, to = end) => ({
  doctorId,
  start: from,
  end: to,
});

describe('Slot model', () => {
  it('starts as free', async () => {
    const slot = await Slot.create(slotFor(new Types.ObjectId()));

    expect(slot.status).toBe('free');
  });

  it('refuses a second slot for the same doctor at the same time (database rule)', async () => {
    const doctorId = new Types.ObjectId();
    await Slot.create(slotFor(doctorId));

    await expect(Slot.create(slotFor(doctorId))).rejects.toMatchObject({ code: 11000 });
  });

  it('allows the same time for a different doctor, and a different time for the same doctor', async () => {
    const doctorA = new Types.ObjectId();
    const doctorB = new Types.ObjectId();
    await Slot.create(slotFor(doctorA));

    await expect(Slot.create(slotFor(doctorB))).resolves.toBeDefined();
    await expect(
      Slot.create(slotFor(doctorA, end, new Date('2026-12-07T05:30:00Z'))),
    ).resolves.toBeDefined();
  });

  it('rejects an unknown status', async () => {
    await expect(
      Slot.create({ ...slotFor(new Types.ObjectId()), status: 'maybe' as 'free' }),
    ).rejects.toThrow(/status/);
  });

  it('rejects a slot that ends before or when it starts', async () => {
    const doctorId = new Types.ObjectId();

    await expect(Slot.create(slotFor(doctorId, start, start))).rejects.toThrow(/end/);
    await expect(Slot.create(slotFor(doctorId, end, start))).rejects.toThrow(/end/);
  });
});
