import { Types } from 'mongoose';
import { clinicDateOf, clinicTimeToUtc } from '../src/lib/clinic-time';
import { DoctorProfile } from '../src/models/doctor-profile';
import { Slot } from '../src/models/slot';
import { User } from '../src/models/user';
import {
  generateSlotsForAllDoctors,
  generateSlotsForDoctor,
  listFreeSlots,
  setAvailability,
  type AvailabilityWindow,
} from '../src/services/slot.service';
import { clearTestDb, DB_START_TIMEOUT_MS, startTestDb, stopTestDb } from './helpers/db';
import { makeDoctor } from './helpers/doctors';

beforeAll(async () => {
  await startTestDb();
  await Promise.all([User.init(), DoctorProfile.init(), Slot.init()]);
}, DB_START_TIMEOUT_MS);

afterEach(clearTestDb);
afterAll(stopTestDb);

// 2026-12-07 is a Monday; 03:00 UTC is 08:30 in India.
const now = new Date('2026-12-07T03:00:00Z');

const weekdays = [1, 2, 3, 4, 5];
const tenToOne: AvailabilityWindow[] = weekdays.map((dayOfWeek) => ({
  dayOfWeek,
  startTime: '10:00',
  endTime: '13:00',
}));

async function doctorWithWeek(windows: AvailabilityWindow[] = tenToOne) {
  const id = await makeDoctor({ name: `Doctor ${new Types.ObjectId()}` });
  await DoctorProfile.updateOne({ userId: id }, { weeklyAvailability: windows });
  return id;
}

describe('generateSlotsForDoctor', () => {
  it('creates the slots from the weekly pattern, all free', async () => {
    const id = await doctorWithWeek();

    const created = await generateSlotsForDoctor(id, { now });

    expect(created).toBe(120);
    expect(await Slot.countDocuments({ doctorId: id })).toBe(120);
    expect(await Slot.countDocuments({ doctorId: id, status: 'free' })).toBe(120);
  });

  it('is safe to run again: nothing is duplicated', async () => {
    const id = await doctorWithWeek();
    await generateSlotsForDoctor(id, { now });

    const second = await generateSlotsForDoctor(id, { now });

    expect(second).toBe(0);
    expect(await Slot.countDocuments({ doctorId: id })).toBe(120);
  });

  it('survives two runs at the same instant without errors or duplicates', async () => {
    const id = await doctorWithWeek();

    await expect(
      Promise.all([generateSlotsForDoctor(id, { now }), generateSlotsForDoctor(id, { now })]),
    ).resolves.toBeDefined();

    expect(await Slot.countDocuments({ doctorId: id })).toBe(120);
  });

  it('never resets a booked slot back to free', async () => {
    const id = await doctorWithWeek();
    await generateSlotsForDoctor(id, { now });
    const first = (await Slot.findOne({ doctorId: id }).sort({ start: 1 }))!;
    await Slot.updateOne({ _id: first._id }, { status: 'booked' });

    await generateSlotsForDoctor(id, { now });

    expect((await Slot.findById(first._id))?.status).toBe('booked');
  });

  it('does not touch a slot that is already there, not even its "last changed" time', async () => {
    const id = await doctorWithWeek();
    await generateSlotsForDoctor(id, { now });
    const before = await Slot.find({ doctorId: id }).sort({ start: 1 }).lean();
    expect(before[0]).toMatchObject({ createdAt: expect.any(Date), updatedAt: expect.any(Date) });

    await generateSlotsForDoctor(id, { now });

    expect(await Slot.find({ doctorId: id }).sort({ start: 1 }).lean()).toEqual(before);
  });

  it('tops up as time passes: a week later it adds the newest week', async () => {
    const id = await doctorWithWeek();
    await generateSlotsForDoctor(id, { now });

    const aWeekLater = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const created = await generateSlotsForDoctor(id, { now: aWeekLater });

    expect(created).toBe(30); // 5 new weekdays x 6 slots
  });

  it('makes nothing for a doctor with no availability, and fails for an unknown doctor', async () => {
    const idle = await doctorWithWeek([]);

    expect(await generateSlotsForDoctor(idle, { now })).toBe(0);
    await expect(
      generateSlotsForDoctor(new Types.ObjectId().toString(), { now }),
    ).rejects.toMatchObject({ code: 'DOCTOR_NOT_FOUND' });
  });
});

describe('generateSlotsForAllDoctors', () => {
  it('covers every doctor', async () => {
    await doctorWithWeek();
    await doctorWithWeek();

    expect(await generateSlotsForAllDoctors({ now })).toBe(240);
  });
});

describe('setAvailability', () => {
  it('replaces future FREE slots but keeps booked and blocked ones', async () => {
    const id = await doctorWithWeek();
    await generateSlotsForDoctor(id, { now });
    const [booked, blocked] = await Slot.find({ doctorId: id }).sort({ start: 1 }).limit(2);
    await Slot.updateOne({ _id: booked._id }, { status: 'booked' });
    await Slot.updateOne({ _id: blocked._id }, { status: 'blocked' });

    // New week: Tuesdays 15:00 to 16:00 only (2 slots, 4 Tuesdays in 28 days).
    const result = await setAvailability(
      id,
      [{ dayOfWeek: 2, startTime: '15:00', endTime: '16:00' }],
      now,
    );

    expect(result.slotsCreated).toBe(8);
    expect(await Slot.countDocuments({ doctorId: id, status: 'booked' })).toBe(1);
    expect(await Slot.countDocuments({ doctorId: id, status: 'blocked' })).toBe(1);
    expect(await Slot.countDocuments({ doctorId: id, status: 'free' })).toBe(8);
    // The old Monday to Friday mornings are gone (apart from the two held ones).
    expect(await Slot.countDocuments({ doctorId: id })).toBe(10);
  });

  it('leaves past slots alone', async () => {
    const id = await doctorWithWeek();
    const lastWeek = new Date('2026-12-01T04:30:00Z');
    await Slot.create({
      doctorId: id,
      start: lastWeek,
      end: new Date(lastWeek.getTime() + 30 * 60_000),
    });

    await setAvailability(id, [], now);

    expect(await Slot.countDocuments({ doctorId: id, start: lastWeek })).toBe(1);
  });

  it('an empty week removes all future free slots', async () => {
    const id = await doctorWithWeek();
    await generateSlotsForDoctor(id, { now });

    const result = await setAvailability(id, [], now);

    expect(result.slotsCreated).toBe(0);
    expect(await Slot.countDocuments({ doctorId: id })).toBe(0);
  });

  it('saves the new week on the profile', async () => {
    const id = await doctorWithWeek();
    const week = [{ dayOfWeek: 3, startTime: '09:00', endTime: '10:00' }];

    const result = await setAvailability(id, week, now);

    expect(result.windows).toEqual(week);
    expect((await DoctorProfile.findOne({ userId: id }))?.weeklyAvailability).toHaveLength(1);
  });

  it('refuses a user who has no doctor profile', async () => {
    await expect(setAvailability(new Types.ObjectId().toString(), [], now)).rejects.toMatchObject({
      code: 'PROFILE_NOT_FOUND',
    });
  });
});

describe('listFreeSlots', () => {
  it('by default shows today and the next 6 days (Monday to Sunday: 5 working days)', async () => {
    const id = await doctorWithWeek();
    await generateSlotsForDoctor(id, { now });

    const result = await listFreeSlots(id, {}, now);

    expect(result.timezone).toBe('Asia/Kolkata');
    expect(result.from).toBe('2026-12-07');
    expect(result.to).toBe('2026-12-13');
    expect(result.slots).toHaveLength(30);
    expect(result.slots[0]).toEqual({
      id: expect.any(String),
      start: '2026-12-07T04:30:00.000Z',
      end: '2026-12-07T05:00:00.000Z',
    });
  });

  it('shows only free slots, oldest first, and hides ones that already started', async () => {
    const id = await doctorWithWeek();
    await generateSlotsForDoctor(id, { now });
    const mondaySlots = await Slot.find({ doctorId: id }).sort({ start: 1 }).limit(3);
    await Slot.updateOne({ _id: mondaySlots[0]._id }, { status: 'booked' });
    await Slot.updateOne({ _id: mondaySlots[1]._id }, { status: 'blocked' });
    const later = new Date('2026-12-07T05:10:00Z'); // 10:40 IST: the 10:30 slot has begun

    const result = await listFreeSlots(id, { from: '2026-12-07', to: '2026-12-07' }, later);

    // Monday has 6 slots: 10:00 booked, 10:30 blocked, 11:00 onwards free (4 slots).
    expect(result.slots.map((s) => s.start)).toEqual([
      '2026-12-07T05:30:00.000Z', // 11:00
      '2026-12-07T06:00:00.000Z', // 11:30
      '2026-12-07T06:30:00.000Z', // 12:00
      '2026-12-07T07:00:00.000Z', // 12:30
    ]);
  });

  it('respects from and to, by Indian calendar day', async () => {
    const id = await doctorWithWeek();
    await generateSlotsForDoctor(id, { now });

    const tuesday = await listFreeSlots(id, { from: '2026-12-08', to: '2026-12-08' }, now);
    const saturday = await listFreeSlots(id, { from: '2026-12-12', to: '2026-12-12' }, now);
    const onlyFrom = await listFreeSlots(id, { from: '2026-12-14' }, now);

    expect(tuesday.slots).toHaveLength(6);
    expect(saturday.slots).toHaveLength(0);
    expect(onlyFrom.to).toBe('2026-12-20'); // default: 6 days after "from"
  });

  it('rejects a backwards range and a range over 31 days, but allows exactly 31', async () => {
    const id = await doctorWithWeek();

    await expect(
      listFreeSlots(id, { from: '2026-12-10', to: '2026-12-09' }, now),
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_DATE_RANGE' });
    await expect(
      listFreeSlots(id, { from: '2026-12-01', to: '2027-01-01' }, now),
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_DATE_RANGE' });
    await expect(
      listFreeSlots(id, { from: '2026-12-01', to: '2026-12-31' }, now),
    ).resolves.toBeDefined();
  });

  it('fails for an unknown doctor', async () => {
    await expect(listFreeSlots(new Types.ObjectId().toString(), {}, now)).rejects.toMatchObject({
      code: 'DOCTOR_NOT_FOUND',
    });
  });

  it('does not mix up doctors', async () => {
    const a = await doctorWithWeek();
    const b = await doctorWithWeek([{ dayOfWeek: 1, startTime: '10:00', endTime: '10:30' }]);
    await generateSlotsForAllDoctors({ now });

    const forB = await listFreeSlots(b, { from: '2026-12-07', to: '2026-12-07' }, now);
    const forA = await listFreeSlots(a, { from: '2026-12-07', to: '2026-12-07' }, now);

    expect(forB.slots).toHaveLength(1);
    expect(forA.slots).toHaveLength(6);
    // Sanity: the first Monday slot of doctor A is 10:00 India time.
    expect(forA.slots[0].start).toBe(clinicTimeToUtc(clinicDateOf(now), 600).toISOString());
  });
});
