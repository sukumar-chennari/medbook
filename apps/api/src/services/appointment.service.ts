import type { Types } from 'mongoose';
import {
  CLINIC_TIMEZONE,
  addClinicDays,
  clinicDateOf,
  clinicTimeToUtc,
  daysBetween,
  parseClinicDate,
} from '../lib/clinic-time';
import { AppError, isDuplicateKeyError } from '../lib/errors';
import { Appointment } from '../models/appointment';
import { DoctorProfile } from '../models/doctor-profile';
import { Slot } from '../models/slot';
import { User, type UserRole } from '../models/user';
import type { AppointmentListInput } from '../schemas/appointments';
import type { AdminAppointmentListInput } from '../schemas/admin';
import { isActiveDoctor } from './doctor-status';

// An appointment without the reason. This is all an admin ever gets (decision 065).
export interface Visit {
  id: string;
  doctorId: string;
  slotId: string;
  start: Date;
  end: Date;
  status: string;
  createdAt: Date;
}

// What the patient and their doctor get.
export interface BookedAppointment extends Visit {
  reason: string;
}

interface AppointmentRow {
  _id: Types.ObjectId;
  patientId: Types.ObjectId;
  doctorId: Types.ObjectId;
  slotId: Types.ObjectId;
  start: Date;
  end: Date;
  status: string;
  reason?: string | null;
  createdAt: Date;
}

// Turns a database row into the shape the API returns (ids as plain strings).
function toVisit(row: AppointmentRow): Visit {
  return {
    id: row._id.toString(),
    doctorId: row.doctorId.toString(),
    slotId: row.slotId.toString(),
    start: row.start,
    end: row.end,
    status: row.status,
    createdAt: row.createdAt,
  };
}

function toBookedAppointment(row: AppointmentRow): BookedAppointment {
  return { ...toVisit(row), reason: row.reason ?? '' };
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
    // The search hides a doctor who was switched off, but a page opened earlier still shows times.
    if (!(await isActiveDoctor(slot.doctorId))) {
      throw new AppError(
        409,
        'DOCTOR_UNAVAILABLE',
        'This doctor is not taking appointments right now',
      );
    }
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

    // Any other failure: only undo what we did ourselves. If this undo also fails, the original
    // error matters more, and freeStuckSlots repairs the slot tonight.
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

// The person in the access token, never somebody named in the request.
export interface AppointmentActor {
  id: string;
  role: UserRole;
}

// "Whose appointments may this person touch?" as a database filter: a patient the ones they
// booked, a doctor the ones with them, an admin all of them.
function ownedBy(actor: AppointmentActor): { patientId?: string; doctorId?: string } {
  switch (actor.role) {
    case 'patient':
      return { patientId: actor.id };
    case 'doctor':
      return { doctorId: actor.id };
    case 'admin':
      return {};
  }
}

// Cancels one appointment (step 2e, decision 053). Same trick as booking, in reverse:
//   1. ONE atomic update on the appointment: "find it only if it is still booked, has not started
//      and is the actor's, and mark it cancelled". Tap Cancel twice, or ten times at once, and only
//      one command finds it. The rest find nothing.
//   2. THEN give the slot back. Appointment first, slot second: a crash in between leaves a slot
//      stuck as "booked" (freeStuckSlots repairs that), never a free slot with a booked
//      appointment on it.
export async function cancelAppointment(
  actor: AppointmentActor,
  appointmentId: string,
  now: Date = new Date(),
): Promise<BookedAppointment> {
  // "Is it yours?" is part of the search itself, so someone else's appointment is simply not found.
  const owner = ownedBy(actor);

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
  owner: ReturnType<typeof ownedBy>,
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

const STUCK_AFTER_MS = 10 * 60_000;

// Once a night (jobs/nightly.ts): a slot that says "booked" although nobody has a visit there goes
// back to "free". It happens when the server stops between the two steps of booking or cancelling.
// Answers how many there were.
//
// A booking that is happening RIGHT NOW looks exactly the same for a few milliseconds: the slot is
// taken, the appointment is not written yet. Freeing that one could give the time to two patients.
// So only slots that nobody has touched for ten minutes count.
export async function freeStuckSlots(now: Date = new Date()): Promise<number> {
  const withVisit = await Appointment.distinct('slotId', { status: 'booked', start: { $gt: now } });
  const result = await Slot.updateMany(
    {
      status: 'booked',
      start: { $gt: now },
      updatedAt: { $lt: new Date(now.getTime() - STUCK_AFTER_MS) },
      _id: { $nin: withVisit },
    },
    { $set: { status: 'free' } },
  );
  return result.modifiedCount;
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
    // The original error matters more. If the undo fails too, the patient sees both visits and can
    // cancel one.
    await cancelAppointment({ id: patientId, role: 'patient' }, booked.id, now).catch(
      () => undefined,
    );
    throw err;
  }
}

// ---------------------------------------------------------------------------------------------
// Step 2f: "my appointments" (patient) and "my day" (doctor), decision 055.
// ---------------------------------------------------------------------------------------------
const MAX_HISTORY_DAYS = 366;

// One page of appointments, soonest first. `who` limits it to one patient or one doctor.
async function findPage(
  who: ReturnType<typeof ownedBy>,
  query: AppointmentListInput,
  now: Date,
): Promise<{ total: number; rows: AppointmentRow[] }> {
  // The schema already checked both are real dates, so parsing cannot fail here.
  const from = query.from ? parseClinicDate(query.from)! : clinicDateOf(now);
  const to = query.to ? parseClinicDate(query.to)! : null;
  if (to) {
    const span = daysBetween(from, to);
    if (span < 0) {
      throw new AppError(400, 'INVALID_DATE_RANGE', '"from" must not be after "to"');
    }
    if (span >= MAX_HISTORY_DAYS) {
      throw new AppError(
        400,
        'INVALID_DATE_RANGE',
        `Ask for at most ${MAX_HISTORY_DAYS} days at a time`,
      );
    }
  }

  const filter = {
    ...who,
    ...(query.status ? { status: query.status } : {}),
    // From the start of the first day up to (not including) the start of the day after the last.
    start: {
      $gte: clinicTimeToUtc(from, 0),
      ...(to ? { $lt: clinicTimeToUtc(addClinicDays(to, 1), 0) } : {}),
    },
  };

  const [total, rows] = await Promise.all([
    Appointment.countDocuments(filter),
    Appointment.find(filter)
      .sort({ start: 1, _id: 1 }) // _id breaks ties, so paging never repeats or skips a row
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
  ]);
  return { total, rows };
}

// The names for one page, in one extra query (not one per row). Never an email.
export async function doctorsOf(rows: Pick<AppointmentRow, 'doctorId'>[]) {
  const profiles = await DoctorProfile.find({ userId: { $in: rows.map((r) => r.doctorId) } })
    .select('userId name speciality')
    .lean();
  const byId = new Map(profiles.map((p) => [p.userId.toString(), p]));
  return (row: Pick<AppointmentRow, 'doctorId'>) => {
    const id = row.doctorId.toString();
    const profile = byId.get(id);
    return {
      id,
      name: profile?.name ?? 'Unknown doctor',
      speciality: profile?.speciality ?? '',
    };
  };
}

export async function patientsOf(rows: Pick<AppointmentRow, 'patientId'>[]) {
  const users = await User.find({ _id: { $in: rows.map((r) => r.patientId) } })
    .select('name')
    .lean();
  const byId = new Map(users.map((u) => [u._id.toString(), u.name]));
  return (row: Pick<AppointmentRow, 'patientId'>) => {
    const id = row.patientId.toString();
    return { id, name: byId.get(id) ?? 'Unknown patient' };
  };
}

// The list is always the page of the person in the token. There is no way to name somebody else.
// A patient's list shows the doctor; a doctor's list shows the patient.
export async function listAppointments(
  actor: { id: string; role: 'patient' | 'doctor' },
  query: AppointmentListInput,
  now: Date = new Date(),
) {
  const { total, rows } = await findPage(ownedBy(actor), query, now);
  const base = { timezone: CLINIC_TIMEZONE, page: query.page, limit: query.limit, total };

  if (actor.role === 'patient') {
    const doctorOf = await doctorsOf(rows);
    return {
      ...base,
      appointments: rows.map((row) => ({ ...toBookedAppointment(row), doctor: doctorOf(row) })),
    };
  }
  const patientOf = await patientsOf(rows);
  return {
    ...base,
    appointments: rows.map((row) => ({ ...toBookedAppointment(row), patient: patientOf(row) })),
  };
}

// Every appointment of the clinic, for the admin: both names, but never the reason.
export async function listAllAppointments(
  { doctorId, ...query }: AdminAppointmentListInput,
  now: Date = new Date(),
) {
  const { total, rows } = await findPage(doctorId ? { doctorId } : {}, query, now);
  const [doctorOf, patientOf] = await Promise.all([doctorsOf(rows), patientsOf(rows)]);
  return {
    timezone: CLINIC_TIMEZONE,
    page: query.page,
    limit: query.limit,
    total,
    appointments: rows.map((row) => ({
      ...toVisit(row),
      doctor: doctorOf(row),
      patient: patientOf(row),
    })),
  };
}

// An admin cancels for the clinic. Same atomic cancel as everybody else, answered without the reason.
export async function cancelAsAdmin(adminId: string, appointmentId: string): Promise<Visit> {
  const cancelled = await cancelAppointment({ id: adminId, role: 'admin' }, appointmentId);
  const { id, doctorId, slotId, start, end, status, createdAt } = cancelled;
  return { id, doctorId, slotId, start, end, status, createdAt };
}
