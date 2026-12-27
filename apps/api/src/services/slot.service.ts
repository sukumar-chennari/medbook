import type { Types } from 'mongoose';
import { AppError } from '../lib/errors';
import {
  addClinicDays,
  clinicDateOf,
  clinicTimeToUtc,
  CLINIC_TIMEZONE,
  daysBetween,
  formatClinicDate,
  parseClinicDate,
  parseClock,
  SLOT_MINUTES,
} from '../lib/clinic-time';
import { DoctorProfile } from '../models/doctor-profile';
import { Slot } from '../models/slot';
import type { SlotQueryInput } from '../schemas/slots';
import { doctorIds, isActiveDoctor } from './doctor-status';

// Slots are created this many days ahead (decision 034). Every night a job adds the newest day
// (jobs/nightly.ts).
export const BOOKING_HORIZON_DAYS = 28;
const MAX_LIST_DAYS = 31;
const MINUTE_MS = 60_000;

export interface AvailabilityWindow {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
}

export interface PlannedSlot {
  start: Date;
  end: Date;
}

// PURE FUNCTION: no database, no clock of its own. Same input, same output, so it is easy to
// test. It answers: "for this weekly pattern, which slots exist over the next `days` days?"
export function planSlots(
  windows: AvailabilityWindow[],
  now: Date,
  days: number = BOOKING_HORIZON_DAYS,
): PlannedSlot[] {
  const today = clinicDateOf(now); // today's date IN INDIA, not in UTC
  const planned: PlannedSlot[] = [];

  for (let offset = 0; offset < days; offset++) {
    const date = addClinicDays(today, offset);

    for (const window of windows) {
      if (window.dayOfWeek !== date.dayOfWeek) continue;
      const windowEnd = parseClock(window.endTime);

      // Walk through the window in 30 minute steps. A slot must fit completely inside it.
      for (
        let minute = parseClock(window.startTime);
        minute + SLOT_MINUTES <= windowEnd;
        minute += SLOT_MINUTES
      ) {
        const start = clinicTimeToUtc(date, minute);
        if (start <= now) continue; // never create a slot in the past
        planned.push({ start, end: new Date(start.getTime() + SLOT_MINUTES * MINUTE_MS) });
      }
    }
  }
  return planned;
}

// Did a bulk write fail ONLY because the slot already existed? (error code 11000)
function onlyDuplicateKeyErrors(err: unknown): boolean {
  const failures = (err as { writeErrors?: unknown })?.writeErrors;
  const list = Array.isArray(failures) ? failures : failures ? [failures] : [];
  return list.length > 0 && list.every((f) => (f as { code?: number }).code === 11000);
}

// Saves planned slots. Safe to run again and again ("idempotent"): a slot that already exists
// (same doctor, same start) is left alone, whatever its status. A booked slot is never reset.
async function saveMissingSlots(doctorId: string, planned: PlannedSlot[]): Promise<number> {
  if (planned.length === 0) return 0;
  const madeAt = { createdAt: new Date(), updatedAt: new Date() };

  try {
    const result = await Slot.bulkWrite(
      planned.map((slot) => ({
        updateOne: {
          filter: { doctorId, start: slot.start },
          // $setOnInsert = "only write these fields if we are creating the slot now".
          update: {
            $setOnInsert: {
              doctorId,
              start: slot.start,
              end: slot.end,
              status: 'free',
              ...madeAt,
            },
          },
          upsert: true,
          // Mongoose would write a new updatedAt on every slot, also on those that exist already.
          // Then none would ever look old enough to freeStuckSlots.
          timestamps: false,
        },
      })),
      { ordered: false },
    );
    return result.upsertedCount;
  } catch (err) {
    // Two generations running at the same moment can both try to create the same slot; the
    // unique index lets one win. The loser's duplicate errors are exactly what we expect.
    if (onlyDuplicateKeyErrors(err)) {
      return (err as { result?: { upsertedCount?: number } }).result?.upsertedCount ?? 0;
    }
    throw err;
  }
}

export async function generateSlotsForDoctor(
  doctorId: string,
  options: { now?: Date; days?: number } = {},
): Promise<number> {
  const profile = await DoctorProfile.findOne({ userId: doctorId }).lean();
  if (!profile) throw new AppError(404, 'DOCTOR_NOT_FOUND', 'No doctor with this id');

  const planned = planSlots(profile.weeklyAvailability, options.now ?? new Date(), options.days);
  return saveMissingSlots(doctorId, planned);
}

export async function generateSlotsForAllDoctors(options: { now?: Date } = {}): Promise<number> {
  let created = 0;
  // Nobody can book a doctor who is switched off, so do not keep making slots for them.
  const profiles = DoctorProfile.find({ userId: { $in: await doctorIds('active') } });
  for await (const profile of profiles.select('userId').lean().cursor()) {
    created += await generateSlotsForDoctor(profile.userId.toString(), options);
  }
  return created;
}

export async function getOwnAvailability(userId: string): Promise<AvailabilityWindow[]> {
  const profile = await DoctorProfile.findOne({ userId }).lean();
  if (!profile) {
    throw new AppError(404, 'PROFILE_NOT_FOUND', 'This account has no doctor profile');
  }
  return profile.weeklyAvailability;
}

// The doctor replaces their weekly pattern. What happens to slots that already exist?
//  - FUTURE FREE slots are removed and re-made from the new pattern.
//  - BOOKED and BLOCKED slots are never touched: a patient may already hold one.
//  - Past slots are history and are left alone.
export async function setAvailability(
  userId: string,
  windows: AvailabilityWindow[],
  now: Date = new Date(),
) {
  const profile = await DoctorProfile.findOneAndUpdate(
    { userId },
    { weeklyAvailability: windows },
    // Give back the document AFTER the change, as plain data (lean), validated by the model.
    { returnDocument: 'after', runValidators: true },
  ).lean();
  if (!profile) {
    throw new AppError(404, 'PROFILE_NOT_FOUND', 'This account has no doctor profile');
  }

  await Slot.deleteMany({ doctorId: userId, status: 'free', start: { $gt: now } });
  const slotsCreated = await generateSlotsForDoctor(userId, { now });

  return { windows: profile.weeklyAvailability, slotsCreated };
}

// The first free time of each doctor, for a whole page of doctors in ONE query. (Asking once per
// doctor would be 20 queries for a page of 20: the "N+1 queries" problem.) The (doctorId, start)
// index lets MongoDB jump straight to these doctors. Someone with nothing free is not in the map.
export async function nextFreeStarts(
  doctorIds: Types.ObjectId[],
  now: Date = new Date(),
): Promise<Map<string, Date>> {
  const rows = await Slot.aggregate<{ _id: Types.ObjectId; start: Date }>([
    { $match: { doctorId: { $in: doctorIds }, status: 'free', start: { $gt: now } } },
    { $group: { _id: '$doctorId', start: { $min: '$start' } } },
  ]);
  return new Map(rows.map((row) => [row._id.toString(), row.start]));
}

// What a patient sees: the free future slots of one doctor between two clinic dates.
export async function listFreeSlots(
  doctorId: string,
  query: SlotQueryInput,
  now: Date = new Date(),
) {
  if (!(await isActiveDoctor(doctorId))) {
    throw new AppError(404, 'DOCTOR_NOT_FOUND', 'No doctor with this id');
  }

  // The schema already checked both are real dates, so parsing cannot fail here.
  const from = query.from ? parseClinicDate(query.from)! : clinicDateOf(now);
  const to = query.to ? parseClinicDate(query.to)! : addClinicDays(from, 6);

  const span = daysBetween(from, to);
  if (span < 0) {
    throw new AppError(400, 'INVALID_DATE_RANGE', '"from" must not be after "to"');
  }
  if (span >= MAX_LIST_DAYS) {
    throw new AppError(
      400,
      'INVALID_DATE_RANGE',
      `Ask for at most ${MAX_LIST_DAYS} days at a time`,
    );
  }

  const rows = await Slot.find({
    doctorId,
    status: 'free',
    // From the start of the first day up to (not including) the start of the day after the last.
    start: {
      $gte: clinicTimeToUtc(from, 0),
      $lt: clinicTimeToUtc(addClinicDays(to, 1), 0),
      $gt: now, // never offer a time that has already passed
    },
  })
    .sort({ start: 1 })
    .lean();

  return {
    doctorId,
    timezone: CLINIC_TIMEZONE,
    from: formatClinicDate(from),
    to: formatClinicDate(to),
    slots: rows.map((row) => ({
      id: row._id.toString(),
      start: row.start.toISOString(),
      end: row.end.toISOString(),
    })),
  };
}
