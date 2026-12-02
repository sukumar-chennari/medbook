import type { Types } from 'mongoose';
import { DoctorProfile } from '../src/models/doctor-profile';
import { User } from '../src/models/user';
import { clearTestDb, DB_START_TIMEOUT_MS, startTestDb, stopTestDb } from './helpers/db';

beforeAll(async () => {
  await startTestDb();
  await Promise.all([User.init(), DoctorProfile.init()]);
}, DB_START_TIMEOUT_MS);

afterEach(clearTestDb);
afterAll(stopTestDb);

async function aDoctorUser() {
  return User.create({
    name: 'Anika Rao',
    email: 'anika@example.com',
    passwordHash: 'not-a-real-hash',
    role: 'doctor',
  });
}

const profile = (
  userId: Types.ObjectId,
  overrides: Partial<{
    name: string;
    speciality: string;
    consultationFee: number;
    bio: string;
  }> = {},
) => ({
  userId,
  name: 'Anika Rao',
  speciality: 'Cardiology',
  consultationFee: 800,
  ...overrides,
});

describe('DoctorProfile model', () => {
  it('saves a valid profile and trims spaces', async () => {
    const user = await aDoctorUser();

    const saved = await DoctorProfile.create(
      profile(user._id, { name: '  Anika Rao  ', speciality: ' Cardiology ' }),
    );

    expect(saved.name).toBe('Anika Rao');
    expect(saved.speciality).toBe('Cardiology');
    expect(saved.bio).toBe('');
  });

  it('allows only one profile per doctor, enforced by the database', async () => {
    const user = await aDoctorUser();
    await DoctorProfile.create(profile(user._id));

    await expect(DoctorProfile.create(profile(user._id))).rejects.toMatchObject({ code: 11000 });
  });

  it('requires a speciality and a name', async () => {
    const user = await aDoctorUser();

    await expect(DoctorProfile.create(profile(user._id, { speciality: '' }))).rejects.toThrow(
      /speciality/,
    );
    await expect(DoctorProfile.create(profile(user._id, { name: '' }))).rejects.toThrow(/name/);
  });

  it.each([
    ['a negative fee', -1],
    ['a fee with decimals', 499.5],
  ])('rejects %s', async (_label, fee) => {
    const user = await aDoctorUser();

    await expect(DoctorProfile.create(profile(user._id, { consultationFee: fee }))).rejects.toThrow(
      /consultationFee/,
    );
  });

  it('starts with no availability, and stores a valid week', async () => {
    const user = await aDoctorUser();
    const saved = await DoctorProfile.create(profile(user._id));
    expect(saved.weeklyAvailability).toHaveLength(0);

    saved.weeklyAvailability.push({ dayOfWeek: 1, startTime: '10:00', endTime: '13:00' });
    await saved.save();

    expect((await DoctorProfile.findById(saved._id))?.weeklyAvailability).toHaveLength(1);
  });

  it.each([
    ['a day above 6', { dayOfWeek: 7, startTime: '10:00', endTime: '11:00' }],
    ['a negative day', { dayOfWeek: -1, startTime: '10:00', endTime: '11:00' }],
    ['a start time off the half hour', { dayOfWeek: 1, startTime: '10:15', endTime: '11:00' }],
    ['an end time that is not a clock time', { dayOfWeek: 1, startTime: '10:00', endTime: '99' }],
  ])('rejects %s in the weekly availability', async (_label, window) => {
    const user = await aDoctorUser();

    await expect(
      DoctorProfile.create({ ...profile(user._id), weeklyAvailability: [window] }),
    ).rejects.toThrow(/weeklyAvailability/);
  });

  it('allows a free consultation (fee 0)', async () => {
    const user = await aDoctorUser();

    const saved = await DoctorProfile.create(profile(user._id, { consultationFee: 0 }));

    expect(saved.consultationFee).toBe(0);
  });
});
