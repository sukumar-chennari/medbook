import type { Types } from 'mongoose';
import { User } from '../models/user';

// invited = the account exists, but the doctor has not chosen a password yet
// active  = works here: can log in, is shown to patients, can be booked
// off     = switched off by an admin (left, or on a long break)
export const DOCTOR_STATUSES = ['active', 'invited', 'off'] as const;
export type DoctorStatus = (typeof DOCTOR_STATUSES)[number];

interface SwitchFields {
  active?: boolean | null;
  inviteExpiresAt?: Date | null;
}

export function doctorStatus(user: SwitchFields): DoctorStatus {
  if (user.active === false) return 'off';
  return user.inviteExpiresAt ? 'invited' : 'active';
}

// The same rules as database filters. It says "not false" instead of "true" because accounts made
// before the switch existed have no `active` field, and they are active.
const FILTERS = {
  active: { active: { $ne: false }, inviteExpiresAt: { $exists: false } },
  invited: { active: { $ne: false }, inviteExpiresAt: { $exists: true } },
  off: { active: false },
};

export async function doctorIds(status?: DoctorStatus): Promise<Types.ObjectId[]> {
  const filter = { role: 'doctor' as const, ...(status ? FILTERS[status] : {}) };
  return (await User.distinct('_id', filter)) as Types.ObjectId[];
}

export async function isActiveDoctor(id: string | Types.ObjectId): Promise<boolean> {
  return (await User.exists({ _id: id, role: 'doctor', ...FILTERS.active })) !== null;
}
