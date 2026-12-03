import argon2 from 'argon2';
import { loadEnv } from '../config/env';
import { connectMongo, disconnectMongo } from '../lib/mongo';
import { DoctorProfile } from '../models/doctor-profile';
import { Slot } from '../models/slot';
import { User, type UserRole } from '../models/user';
import { generateSlotsForDoctor, type AvailabilityWindow } from '../services/slot.service';

// SYNTHETIC DATA ONLY. Every name below is made up and every email uses example.com, a domain
// reserved for examples that can never belong to a real person. No real patient data, ever.

// The same password for every seeded account, so you can log in while developing.
// It is public (it is right here), so the script refuses to run in production.
export const SEED_PASSWORD = 'seed-password-123';

interface SeedPerson {
  name: string;
  email: string;
  role: UserRole;
  doctor?: { speciality: string; bio: string; consultationFee: number };
}

export const SEED_PEOPLE: SeedPerson[] = [
  { name: 'Site Admin', email: 'admin@example.com', role: 'admin' },
  {
    name: 'Anika Rao',
    email: 'anika.rao@example.com',
    role: 'doctor',
    doctor: {
      speciality: 'Cardiology',
      bio: 'Heart health and blood pressure. 12 years of experience.',
      consultationFee: 800,
    },
  },
  {
    name: 'Vikram Sethi',
    email: 'vikram.sethi@example.com',
    role: 'doctor',
    doctor: {
      speciality: 'Cardiology',
      bio: 'Preventive cardiology and heart rhythm problems.',
      consultationFee: 1000,
    },
  },
  {
    name: 'Meera Nair',
    email: 'meera.nair@example.com',
    role: 'doctor',
    doctor: {
      speciality: 'Dermatology',
      bio: 'Skin, hair and allergy care.',
      consultationFee: 600,
    },
  },
  {
    name: 'Rohan Mehta',
    email: 'rohan.mehta@example.com',
    role: 'doctor',
    doctor: {
      speciality: 'Pediatrics',
      bio: 'Child health, vaccinations and growth checks.',
      consultationFee: 500,
    },
  },
  {
    name: 'Kavya Iyer',
    email: 'kavya.iyer@example.com',
    role: 'doctor',
    doctor: {
      speciality: 'Orthopedics',
      bio: 'Bones, joints and sports injuries.',
      consultationFee: 900,
    },
  },
  {
    name: 'Sameer Khan',
    email: 'sameer.khan@example.com',
    role: 'doctor',
    doctor: {
      speciality: 'General Medicine',
      bio: 'First point of contact for everyday health problems.',
      consultationFee: 400,
    },
  },
  {
    name: 'Divya Menon',
    email: 'divya.menon@example.com',
    role: 'doctor',
    doctor: {
      speciality: 'Gynecology',
      bio: "Women's health, pregnancy care and check-ups.",
      consultationFee: 850,
    },
  },
  {
    name: 'Arjun Reddy',
    email: 'arjun.reddy@example.com',
    role: 'doctor',
    doctor: {
      speciality: 'Neurology',
      bio: 'Headaches, nerves and sleep problems.',
      consultationFee: 1200,
    },
  },
  { name: 'Asha Patient', email: 'asha.patient@example.com', role: 'patient' },
  { name: 'Ravi Patient', email: 'ravi.patient@example.com', role: 'patient' },
  { name: 'Nisha Patient', email: 'nisha.patient@example.com', role: 'patient' },
];

// Everyone works Monday to Friday, 10:00 to 13:00 Indian time (6 slots a day), except a few
// doctors who get a different week so the demo data is not all identical.
const weekdays = [1, 2, 3, 4, 5];
const weekdayMornings: AvailabilityWindow[] = weekdays.map((dayOfWeek) => ({
  dayOfWeek,
  startTime: '10:00',
  endTime: '13:00',
}));

const SPECIAL_WEEKS: Record<string, AvailabilityWindow[]> = {
  // Mornings and afternoons, Monday to Saturday.
  'sameer.khan@example.com': [1, 2, 3, 4, 5, 6].flatMap((dayOfWeek) => [
    { dayOfWeek, startTime: '09:00', endTime: '12:00' },
    { dayOfWeek, startTime: '16:00', endTime: '18:00' },
  ]),
  // Tuesday, Thursday and Saturday only.
  'rohan.mehta@example.com': [2, 4, 6].map((dayOfWeek) => ({
    dayOfWeek,
    startTime: '11:00',
    endTime: '14:00',
  })),
};

function availabilityFor(email: string): AvailabilityWindow[] {
  return SPECIAL_WEEKS[email] ?? weekdayMornings;
}

export interface SeedResult {
  usersCreated: number;
  usersExisting: number;
  doctorProfilesCreated: number;
  slotsCreated: number;
}

// Refuses to run on a real server, so well-known passwords can never end up there.
export function assertSeedAllowed(nodeEnv: string): void {
  if (nodeEnv === 'production') {
    throw new Error('Refusing to seed: NODE_ENV is production. Seed data is for development only.');
  }
}

// Safe to run again and again: anything that already exists is left alone ("idempotent").
export async function seedDatabase(): Promise<SeedResult> {
  const passwordHash = await argon2.hash(SEED_PASSWORD); // one hash is enough for all seed accounts
  const result: SeedResult = {
    usersCreated: 0,
    usersExisting: 0,
    doctorProfilesCreated: 0,
    slotsCreated: 0,
  };

  for (const person of SEED_PEOPLE) {
    let user = await User.findOne({ email: person.email });
    if (user) {
      result.usersExisting += 1;
    } else {
      user = await User.create({
        name: person.name,
        email: person.email,
        passwordHash,
        role: person.role,
      });
      result.usersCreated += 1;
    }

    if (person.doctor) {
      // updateOne with upsert: create the profile only if this doctor has none yet.
      const outcome = await DoctorProfile.updateOne(
        { userId: user._id },
        { $setOnInsert: { name: person.name, ...person.doctor } },
        { upsert: true },
      );
      if (outcome.upsertedCount > 0) result.doctorProfilesCreated += 1;

      // Give the doctor a working week ONLY if they have none. This also upgrades profiles made
      // by an earlier seed (before availability existed), and never overwrites a doctor's own week.
      await DoctorProfile.updateOne(
        { userId: user._id, 'weeklyAvailability.0': { $exists: false } },
        { $set: { weeklyAvailability: availabilityFor(person.email) } },
      );
      // Make the bookable slots for the next 4 weeks. Slots that already exist are left alone.
      result.slotsCreated += await generateSlotsForDoctor(user.id as string);
    }
  }
  return result;
}

async function main(): Promise<void> {
  const env = loadEnv();
  assertSeedAllowed(env.NODE_ENV);
  await connectMongo(env.MONGO_URI);
  try {
    // Make sure the unique indexes exist before inserting.
    await Promise.all([User.init(), DoctorProfile.init(), Slot.init()]);
    const result = await seedDatabase();
    console.log('seed finished:', result);
    console.log(
      `Log in as any seeded account with the password "${SEED_PASSWORD}" (development only).`,
    );
    console.log(
      'Accounts: admin@example.com, anika.rao@example.com (doctor), asha.patient@example.com',
    );
  } finally {
    await disconnectMongo();
  }
}

// Run main() only when this file is started directly (make seed), not when a test imports it.
if (require.main === module) {
  main().catch((err) => {
    console.error('seed failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
