import type { Types } from 'mongoose';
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

// Turns a database row into the shape the API returns (ids as plain strings).
function toBookedAppointment(appointment: {
  id: string;
  doctorId: Types.ObjectId;
  slotId: Types.ObjectId;
  start: Date;
  end: Date;
  status: string;
  reason?: string | null;
  createdAt: Date;
}): BookedAppointment {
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
    return toBookedAppointment(appointment);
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

// Who may cancel: the patient who booked it, or the doctor it is with. `actor` comes from the
// access token, never from the request body.
export interface CancelActor {
  id: string;
  role: 'patient' | 'doctor';
}

// Cancels one appointment (step 2e, decision 053). Same trick as booking, in reverse:
//   1. ONE atomic update on the appointment: "find it only if it is still booked, has not started
//      and is the actor's, and mark it cancelled". Tap Cancel twice, or ten times at once, and only
//      one command finds it. The rest find nothing.
//   2. THEN give the slot back. Appointment first, slot second: a crash in between leaves a slot
//      stuck as "booked" (the known gap of decision 051), never a free slot with a booked
//      appointment on it.
export async function cancelAppointment(
  actor: CancelActor,
  appointmentId: string,
  now: Date = new Date(),
): Promise<BookedAppointment> {
  // "Is it yours?" is part of the search itself, so someone else's appointment is simply not found.
  const owner = actor.role === 'patient' ? { patientId: actor.id } : { doctorId: actor.id };

  const appointment = await Appointment.findOneAndUpdate(
    { _id: appointmentId, ...owner, status: 'booked', start: { $gt: now } },
    { $set: { status: 'cancelled' } },
    { returnDocument: 'after' },
  );

  if (!appointment) throw await whyNotCancellable(owner, appointmentId);

  // Only free the slot if it is still the one we booked. A late, repeated cancel never gets here,
  // so it can never free a slot that somebody else has booked in the meantime.
  await Slot.updateOne({ _id: appointment.slotId, status: 'booked' }, { $set: { status: 'free' } });

  return toBookedAppointment(appointment);
}

// The atomic update found nothing. Look again, only to give a helpful answer.
async function whyNotCancellable(
  owner: { patientId: string } | { doctorId: string },
  appointmentId: string,
): Promise<AppError> {
  const appointment = await Appointment.findOne({ _id: appointmentId, ...owner }).lean();
  // Not found and not-yours get the same answer on purpose: a stranger learns nothing.
  if (!appointment)
    return new AppError(404, 'APPOINTMENT_NOT_FOUND', 'No appointment with this id');
  if (appointment.status !== 'booked') {
    return new AppError(
      409,
      'APPOINTMENT_NOT_CANCELLABLE',
      'This appointment is already cancelled or completed',
    );
  }
  return new AppError(409, 'APPOINTMENT_STARTED', 'This appointment has already started');
}

export interface RescheduleResult {
  appointment: BookedAppointment; // the new booking
  cancelled: BookedAppointment; // the old one, now cancelled
}

// Moves a patient's booked appointment to another slot of the SAME doctor (step 2e, decision 054).
//
// The order is the whole point: win the NEW slot first, cancel the OLD appointment second.
//   - If the new slot is gone, nothing has changed and the patient keeps the old appointment.
//   - If cancelling the old one fails after we won the new slot, we give the new one back, so the
//     patient never holds two appointments and never ends up with none.
// (The other order, cancel first, could leave the patient with nothing if the new slot was taken.)
export async function rescheduleAppointment(
  patientId: string,
  appointmentId: string,
  newSlotId: string,
  now: Date = new Date(),
): Promise<RescheduleResult> {
  // A read-only look first, so we do not grab a new slot for an appointment that cannot be moved.
  // (It can still change a moment later: step 3 handles that.)
  const old = await Appointment.findOne({
    _id: appointmentId,
    patientId,
    status: 'booked',
    start: { $gt: now },
  }).lean();
  if (!old) throw await whyNotCancellable({ patientId }, appointmentId);

  if (old.slotId.toString() === newSlotId) {
    throw new AppError(400, 'SAME_SLOT', 'Pick a different slot than the one you already have');
  }
  // Moving to another doctor is a new booking, not a reschedule.
  const target = await Slot.findById(newSlotId).lean();
  if (target && target.doctorId.toString() !== old.doctorId.toString()) {
    throw new AppError(400, 'DIFFERENT_DOCTOR', 'You can only move to a slot of the same doctor');
  }

  // Step 2: win the new slot (404 / 409 errors come from here, old appointment untouched).
  const booked = await bookAppointment(patientId, newSlotId, old.reason ?? '', now);

  // Step 3: cancel the old one. If that fails (for example it was cancelled a moment ago in
  // another tab), undo the new booking so the patient is exactly where they started.
  try {
    const cancelled = await cancelAppointment(
      { id: patientId, role: 'patient' },
      appointmentId,
      now,
    );
    return { appointment: booked, cancelled };
  } catch (err) {
    // The original error matters more; a failed undo is the known gap of decision 051/053.
    await cancelAppointment({ id: patientId, role: 'patient' }, booked.id, now).catch(
      () => undefined,
    );
    throw err;
  }
}
