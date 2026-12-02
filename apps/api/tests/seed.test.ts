import argon2 from 'argon2';
import { DoctorProfile } from '../src/models/doctor-profile';
import { User } from '../src/models/user';
import { assertSeedAllowed, SEED_PASSWORD, SEED_PEOPLE, seedDatabase } from '../src/scripts/seed';
import { clearTestDb, DB_START_TIMEOUT_MS, startTestDb, stopTestDb } from './helpers/db';

beforeAll(async () => {
  await startTestDb();
  await Promise.all([User.init(), DoctorProfile.init()]);
}, DB_START_TIMEOUT_MS);

afterEach(clearTestDb);
afterAll(stopTestDb);

const doctorCount = SEED_PEOPLE.filter((p) => p.doctor).length;

describe('seed script', () => {
  it('creates an admin, doctors with profiles, and patients', async () => {
    const result = await seedDatabase();

    expect(result).toEqual({
      usersCreated: SEED_PEOPLE.length,
      usersExisting: 0,
      doctorProfilesCreated: doctorCount,
    });
    expect(await User.countDocuments({ role: 'admin' })).toBe(1);
    expect(await User.countDocuments({ role: 'doctor' })).toBe(doctorCount);
    expect(await User.countDocuments({ role: 'patient' })).toBeGreaterThan(0);
    expect(await DoctorProfile.countDocuments()).toBe(doctorCount);
  });

  it('is safe to run twice: the second run creates nothing', async () => {
    await seedDatabase();

    const second = await seedDatabase();

    expect(second).toEqual({
      usersCreated: 0,
      usersExisting: SEED_PEOPLE.length,
      doctorProfilesCreated: 0,
    });
    expect(await User.countDocuments()).toBe(SEED_PEOPLE.length);
    expect(await DoctorProfile.countDocuments()).toBe(doctorCount);
  });

  it('does not overwrite changes made after the first run', async () => {
    await seedDatabase();
    await DoctorProfile.updateOne({ name: 'Anika Rao' }, { consultationFee: 1234 });

    await seedDatabase();

    expect((await DoctorProfile.findOne({ name: 'Anika Rao' }))?.consultationFee).toBe(1234);
  });

  it('stores a real argon2 hash that matches the documented dev password', async () => {
    await seedDatabase();

    const admin = await User.findOne({ role: 'admin' }).select('+passwordHash');

    expect(admin?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(await argon2.verify(admin!.passwordHash, SEED_PASSWORD)).toBe(true);
  });

  it('links every doctor profile to a doctor account, and copies the name', async () => {
    await seedDatabase();

    for (const row of await DoctorProfile.find()) {
      const user = await User.findById(row.userId);
      expect(user?.role).toBe('doctor');
      expect(user?.name).toBe(row.name);
    }
  });

  it('uses only synthetic data: every email is on the reserved example.com domain', () => {
    for (const person of SEED_PEOPLE) {
      expect(person.email).toMatch(/@example\.com$/);
    }
  });

  it('refuses to run in production', () => {
    expect(() => assertSeedAllowed('production')).toThrow(/production/);
    expect(() => assertSeedAllowed('development')).not.toThrow();
    expect(() => assertSeedAllowed('test')).not.toThrow();
  });
});
