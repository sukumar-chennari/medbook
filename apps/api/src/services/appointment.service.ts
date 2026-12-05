import { AppError, isDuplicateKeyError } from '../lib/errors';
import { Appointment } from '../models/appointment';
import { Slot } from '../models/slot';

export interface BookedAppointment {
  id: string;
  doctorId: string;
  slotId: string;
  start: Date;
  end: Date;
  status: string;
  reason: string;
  createdAt: Date;
}

// Books one slot for one patient.
//
// THE important part: step 1 looks at the slot AND changes it in ONE database command
// ("find the slot that is still free and make it booked"). MongoDB handles one document at a time,
// so if ten patients tap the same slot in the same instant, exactly one command finds it free.
// The other nine find nothing. A "look first, change later" version would let several patients
// all see "free" before any of them changed it. That is the double booking race.
export async function bookAppointment(
  patientId: string,
  slotId: string,
  reason: string,
  now: Date = new Date(),
): Promise<BookedAppointment> {
  // Step 1: win the slot. A slot that already started can never be booked, so that rule is part
  // of the same atomic filter.
  const slot = await Slot.findOneAndUpdate(
    { _id: slotId, status: 'free', start: { $gt: now } },
    { $set: { status: 'booked' } },
    { returnDocument: 'after' },
  ).lean();

  if (!slot) throw await whyNotBookable(slotId, now);

  // Step 2: write the appointment. If that fails, give the slot back; otherwise it would stay
  // "booked" with nobody in it (MongoDB here has no transactions, see decision 051).
  try {
    const appointment = await Appointment.create({
      patientId,
      doctorId: slot.doctorId,
      slotId: slot._id,
      start: slot.start,
      end: slot.end,
      reason,
    });
    return {
      id: appointment.id,
      doctorId: appointment.doctorId.toString(),
      slotId: appointment.slotId.toString(),
      start: appointment.start,
      end: appointment.end,
      status: appointment.status,
      reason: appointment.reason ?? '',
      createdAt: appointment.createdAt,
    };
  } catch (err) {
    // A duplicate key means the slot ALREADY has a booked appointment (the unique index refused
    // ours). So the slot belongs to someone and must stay "booked": leave it alone, which also
    // repairs a slot that was wrongly "free", and answer like any other lost race (decision 052).
    if (isDuplicateKeyError(err)) throw slotTaken();

    // Any other failure: only undo what we did ourselves. If this undo also fails, the original error matters more;
    // the stuck slot is the known gap that a cleanup job will cover later.
    await Slot.updateOne({ _id: slot._id, status: 'booked' }, { $set: { status: 'free' } }).catch(
      () => undefined,
    );
    throw err;
  }
}

// The atomic update found nothing. Look again, only to give the patient a helpful answer.
async function whyNotBookable(slotId: string, now: Date): Promise<AppError> {
  const slot = await Slot.findById(slotId).lean();
  if (!slot) return new AppError(404, 'SLOT_NOT_FOUND', 'No slot with this id');
  if (slot.start <= now) {
    return new AppError(409, 'SLOT_IN_THE_PAST', 'This slot has already started');
  }
  return slotTaken();
}

function slotTaken(): AppError {
  return new AppError(409, 'SLOT_TAKEN', 'This slot is no longer available. Please pick another');
}
