import { Appointment } from '../src/models/appointment';
import { Slot } from '../src/models/slot';
import { User } from '../src/models/user';
import {
  bookAppointment,
  cancelAppointment,
  freeStuckSlots,
} from '../src/services/appointment.service';
import { HOUR, makeFreeSlot, makePatient, makeVisit } from './helpers/admin';
import { clearTestDb, DB_START_TIMEOUT_MS, startTestDb, stopTestDb } from './helpers/db';
import { makeDoctor } from './helpers/doctors';

// The nightly repair of slots that say "booked" although nobody has a visit there.

beforeAll(async () => {
  await startTestDb();
  await Promise.all([User.init(), Slot.init(), Appointment.init()]);
}, DB_START_TIMEOUT_MS);
afterEach(async () => {
  jest.restoreAllMocks();
  await clearTestDb();
});
afterAll(stopTestDb);

const MINUTE = HOUR / 60;
const inAnHour = () => new Date(Date.now() + HOUR); // "tonight": every slot here was touched long ago
const statusOf = async (slot: { _id: unknown }) => (await Slot.findById(slot._id))!.status;

async function stuckSlot(startsInMs = 24 * HOUR) {
  const slot = await makeFreeSlot(await makeDoctor(), startsInMs);
  await Slot.updateOne({ _id: slot._id }, { status: 'booked' });
  return slot;
}

describe('freeStuckSlots', () => {
  it('frees a slot that nobody has a visit in, and it can be booked again', async () => {
    const slot = await stuckSlot();

    expect(await freeStuckSlots(inAnHour())).toBe(1);

    expect(await statusOf(slot)).toBe('free');
    await expect(bookAppointment(await makePatient(), slot.id, '')).resolves.toBeDefined();
    expect(await freeStuckSlots(inAnHour())).toBe(0);
  });

  it('frees the slot of a cancelled visit when the server stopped halfway', async () => {
    const visit = await makeVisit({ doctorId: await makeDoctor(), status: 'cancelled' });

    expect(await freeStuckSlots(inAnHour())).toBe(1);
    expect(await statusOf({ _id: visit.slotId })).toBe('free');
  });

  it('never touches a slot with a visit, a blocked one, or one in the past', async () => {
    const doctorId = await makeDoctor();
    const visit = await makeVisit({ doctorId });
    const blocked = await makeFreeSlot(doctorId, 25 * HOUR);
    await Slot.updateOne({ _id: blocked._id }, { status: 'blocked' });
    const past = await stuckSlot(-HOUR);

    expect(await freeStuckSlots(inAnHour())).toBe(0);

    expect(await statusOf({ _id: visit.slotId })).toBe('booked');
    expect(await statusOf(blocked)).toBe('blocked');
    expect(await statusOf(past)).toBe('booked');
  });

  // For a moment, a booking looks like a stuck slot: taken, but no visit yet.
  it('leaves a booking alone that is happening right now', async () => {
    const slot = await makeFreeSlot(await makeDoctor());
    const patientId = await makePatient();
    const create = Appointment.create.bind(Appointment);
    let repaired: number | undefined;
    jest.spyOn(Appointment, 'create').mockImplementationOnce((async (visit: object) => {
      repaired = await freeStuckSlots(); // exactly between the two steps
      return create(visit);
    }) as never);

    await bookAppointment(patientId, slot.id, '');

    expect(repaired).toBe(0);
    expect(await statusOf(slot)).toBe('booked');
  });

  it('waits ten minutes before it calls a slot stuck', async () => {
    const slot = await stuckSlot();
    const { updatedAt } = (await Slot.findById(slot._id))!;
    const after = (ms: number) => freeStuckSlots(new Date(updatedAt.getTime() + ms));

    expect(await after(9 * MINUTE)).toBe(0);
    expect(await after(11 * MINUTE)).toBe(1);
  });

  // The visit is cancelled and the time is booked by somebody else while the repair is running.
  it('does not free a slot that got a new patient in the meantime', async () => {
    const visit = await makeVisit({ doctorId: await makeDoctor() });
    await Slot.updateOne(
      { _id: visit.slotId },
      { updatedAt: new Date(Date.now() - HOUR) },
      { timestamps: false },
    );
    const distinct = Appointment.distinct.bind(Appointment);
    jest.spyOn(Appointment, 'distinct').mockImplementationOnce((async (
      field: string,
      filter: object,
    ) => {
      await cancelAppointment({ id: visit.patientId.toString(), role: 'patient' }, visit.id);
      const withVisit = await distinct(field, filter); // nobody has it at this moment
      await bookAppointment(await makePatient(), visit.slotId.toString(), '');
      return withVisit;
    }) as never);

    expect(await freeStuckSlots()).toBe(0);
    expect(await statusOf({ _id: visit.slotId })).toBe('booked');
  });
});
