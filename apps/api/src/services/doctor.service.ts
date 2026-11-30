import { AppError } from '../lib/errors';
import { DoctorProfile } from '../models/doctor-profile';
import type { DoctorSearchInput } from '../schemas/doctors';

// The doctor's "id" in our API is the id of their USER account (not of the profile).
// Slots and appointments will point at the same id, so there is only one kind of doctor id.
interface ProfileRow {
  userId: { toString(): string };
  name: string;
  speciality: string;
  bio?: string;
  consultationFee: number;
}

// Only fields that are safe and useful to show. Never the doctor's email.
function toPublicDoctor(row: ProfileRow) {
  return {
    id: row.userId.toString(),
    name: row.name,
    speciality: row.speciality,
    bio: row.bio ?? '',
    consultationFee: row.consultationFee,
  };
}

// Search text is user input. In a regular expression, characters like ( * + have special
// meaning, so "(" would crash the query and "(a+)+$" can freeze it (a "regex denial of
// service"). Escaping makes every character mean just itself.
function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const contains = (text: string) => ({ $regex: escapeRegex(text), $options: 'i' }); // i = ignore case

export async function searchDoctors({ q, speciality, page, limit }: DoctorSearchInput) {
  const filters: Record<string, unknown>[] = [];
  // q matches the name OR the speciality, so "cardio" and "rao" both work from one search box.
  if (q) filters.push({ $or: [{ name: contains(q) }, { speciality: contains(q) }] });
  if (speciality) filters.push({ speciality: contains(speciality) });
  const filter = filters.length > 0 ? { $and: filters } : {};

  const [rows, total] = await Promise.all([
    DoctorProfile.find(filter)
      .sort({ name: 1, _id: 1 }) // _id breaks ties, so pages never repeat or skip a doctor
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    DoctorProfile.countDocuments(filter),
  ]);

  return { doctors: rows.map(toPublicDoctor), page, limit, total };
}

export async function getDoctor(id: string) {
  const row = await DoctorProfile.findOne({ userId: id }).lean();
  if (!row) throw new AppError(404, 'DOCTOR_NOT_FOUND', 'No doctor with this id');
  return toPublicDoctor(row);
}
