import { DoctorProfile } from '../../src/models/doctor-profile';
import { User } from '../../src/models/user';

// Creates a doctor the way the seed script does: a user account with role "doctor" plus a
// profile. Returns the doctor id (the USER id), which is the id the API uses everywhere.
export async function makeDoctor(
  overrides: { name?: string; speciality?: string; consultationFee?: number; bio?: string } = {},
) {
  const name = overrides.name ?? 'Test Doctor';
  const user = await User.create({
    name,
    email: `${name.toLowerCase().replace(/\W+/g, '.')}.${Math.random().toString(36).slice(2, 8)}@example.com`,
    passwordHash: 'not-a-real-hash',
    role: 'doctor',
  });
  await DoctorProfile.create({
    userId: user._id,
    name,
    speciality: overrides.speciality ?? 'General Medicine',
    consultationFee: overrides.consultationFee ?? 500,
    bio: overrides.bio ?? '',
  });
  return user.id as string;
}
