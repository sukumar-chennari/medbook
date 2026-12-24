import type { Types } from 'mongoose';
import {
  addClinicDays,
  clinicDateOf,
  clinicTimeToUtc,
  CLINIC_TIMEZONE,
  formatClinicDate,
} from '../lib/clinic-time';
import { AppError, isDuplicateKeyError } from '../lib/errors';
import { Appointment } from '../models/appointment';
import { DoctorProfile } from '../models/doctor-profile';
import { Slot } from '../models/slot';
import { User } from '../models/user';
import type { AdminDoctorListInput, CreateDoctorInput, UpdateDoctorInput } from '../schemas/admin';
import { doctorIds, doctorStatus } from './doctor-status';
import { findProfiles, type ProfileRow } from './doctor.service';
import { generateSlotsForDoctor, nextFreeStarts } from './slot.service';
import { newInvite, revokeAllSessions } from './token.service';

const doctorNotFound = () => new AppError(404, 'DOCTOR_NOT_FOUND', 'No doctor with this id');

// Everything the admin page shows about these doctors. One query per kind of fact for the whole
// page, never one per doctor.
async function toAdminDoctors(rows: ProfileRow[], now: Date = new Date()) {
  const ids = rows.map((row) => row.userId);
  const [users, visits, nextFree] = await Promise.all([
    User.find({ _id: { $in: ids } })
      .select('email active inviteExpiresAt')
      .lean(),
    Appointment.aggregate<{ _id: Types.ObjectId; count: number }>([
      { $match: { doctorId: { $in: ids }, status: 'booked', start: { $gt: now } } },
      { $group: { _id: '$doctorId', count: { $sum: 1 } } },
    ]),
    nextFreeStarts(ids, now),
  ]);
  const userById = new Map(users.map((user) => [user._id.toString(), user]));
  const visitsById = new Map(visits.map((row) => [row._id.toString(), row.count]));

  return rows.map((row) => {
    const id = row.userId.toString();
    const user = userById.get(id);
    const status = doctorStatus(user ?? {});
    return {
      id,
      name: row.name,
      email: user?.email ?? '',
      speciality: row.speciality,
      bio: row.bio ?? '',
      consultationFee: row.consultationFee,
      status,
      inviteExpiresAt: user?.inviteExpiresAt?.toISOString() ?? null,
      // Visits still to come. The number to look at before switching a doctor off.
      upcomingVisits: visitsById.get(id) ?? 0,
      // Free times of a doctor nobody can book are not free times.
      nextFreeAt: (status === 'active' && nextFree.get(id)?.toISOString()) || null,
    };
  });
}

export async function listDoctors({ status, ...query }: AdminDoctorListInput) {
  const { rows, total } = await findProfiles(await doctorIds(status), query);
  return { doctors: await toAdminDoctors(rows), page: query.page, limit: query.limit, total };
}

export async function getDoctorForAdmin(id: string) {
  const row = await DoctorProfile.findOne({ userId: id }).lean();
  if (!row) throw doctorNotFound();
  return (await toAdminDoctors([row]))[0];
}

// A new doctor = an account without a password, a profile, and a link to choose the password.
// The admin never knows the password, so nobody else can ever log in as the doctor (decision 062).
export async function createDoctor({ name, email, ...profile }: CreateDoctorInput) {
  const { token, tokenHash, expiresAt } = newInvite();

  let userId: Types.ObjectId;
  try {
    const user = await User.create({
      name,
      email,
      role: 'doctor',
      inviteTokenHash: tokenHash,
      inviteExpiresAt: expiresAt,
    });
    userId = user._id;
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists');
    }
    throw err;
  }

  try {
    await DoctorProfile.create({ userId, name, ...profile });
  } catch (err) {
    // No transactions (decision 051), so undo by hand. Otherwise the email would stay taken by an
    // account that has no profile.
    await User.deleteOne({ _id: userId }).catch(() => undefined);
    throw err;
  }

  return { doctor: await getDoctorForAdmin(userId.toString()), invite: { token, expiresAt } };
}

// A fresh link, for a doctor who lost the first one or was too late. The old link stops working,
// because its hash is replaced.
export async function renewInvite(doctorId: string) {
  const { token, tokenHash, expiresAt } = newInvite();
  const user = await User.findOneAndUpdate(
    // Only while the doctor has no password. Otherwise this would be a way to take over an account.
    { _id: doctorId, role: 'doctor', active: { $ne: false }, inviteExpiresAt: { $exists: true } },
    { $set: { inviteTokenHash: tokenHash, inviteExpiresAt: expiresAt } },
  );
  if (!user) {
    const doctor = await getDoctorForAdmin(doctorId); // 404 if there is no such doctor
    throw doctor.status === 'off'
      ? new AppError(409, 'DOCTOR_OFF', 'Switch this doctor on before you invite them')
      : new AppError(409, 'ALREADY_JOINED', 'This doctor has already chosen a password');
  }
  return { doctor: await getDoctorForAdmin(doctorId), invite: { token, expiresAt } };
}

export async function updateDoctor(id: string, changes: UpdateDoctorInput) {
  const profile = await DoctorProfile.findOneAndUpdate({ userId: id }, { $set: changes });
  if (!profile) throw doctorNotFound();
  // The name lives in two places on purpose (decision 036), so change both.
  if (changes.name) await User.updateOne({ _id: id }, { $set: { name: changes.name } });
  return getDoctorForAdmin(id);
}

// The switch (decision 063). It is ONE field on the account, and login, search and booking all look
// at it. Booked visits are not touched. Doing it twice changes nothing.
export async function setDoctorActive(id: string, active: boolean) {
  const user = await User.findOneAndUpdate({ _id: id, role: 'doctor' }, { $set: { active } });
  if (!user) throw doctorNotFound();

  if (active) {
    await generateSlotsForDoctor(id); // no slots were made while the doctor was off
  } else {
    await revokeAllSessions(id);
  }
  return getDoctorForAdmin(id);
}

const STATS_DAYS = 7;

// The numbers on top of the admin page: today and the next six days, by Indian date.
export async function getStats(now: Date = new Date()) {
  const today = clinicDateOf(now);
  const from = clinicTimeToUtc(today, 0);
  const until = clinicTimeToUtc(addClinicDays(today, STATS_DAYS), 0);

  // Counts rows per Indian calendar day, inside MongoDB.
  const perDay = {
    $group: {
      _id: { $dateToString: { date: '$start', format: '%Y-%m-%d', timezone: CLINIC_TIMEZONE } },
      count: { $sum: 1 },
    },
  };
  type DayCount = { _id: string; count: number };

  const [active, invited, off, patients] = await Promise.all([
    doctorIds('active'),
    doctorIds('invited'),
    doctorIds('off'),
    User.countDocuments({ role: 'patient' }),
  ]);
  const [visits, free] = await Promise.all([
    Appointment.aggregate<DayCount>([
      { $match: { status: { $ne: 'cancelled' }, start: { $gte: from, $lt: until } } },
      perDay,
    ]),
    Slot.aggregate<DayCount>([
      // Only times that can really still be booked.
      { $match: { doctorId: { $in: active }, status: 'free', start: { $gt: now, $lt: until } } },
      perDay,
    ]),
  ]);
  const visitsOn = new Map(visits.map((row) => [row._id, row.count]));
  const freeOn = new Map(free.map((row) => [row._id, row.count]));

  return {
    timezone: CLINIC_TIMEZONE,
    doctors: { active: active.length, invited: invited.length, off: off.length },
    patients,
    // Every day is listed, also one with nothing on it, so a chart has no gaps.
    days: Array.from({ length: STATS_DAYS }, (_, offset) => {
      const date = formatClinicDate(addClinicDays(today, offset));
      return { date, visits: visitsOn.get(date) ?? 0, free: freeOn.get(date) ?? 0 };
    }),
  };
}
