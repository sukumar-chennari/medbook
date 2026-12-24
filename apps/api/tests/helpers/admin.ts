import { Types } from 'mongoose';
import request from 'supertest';
import { Appointment } from '../../src/models/appointment';
import { Slot } from '../../src/models/slot';
import { User, type UserRole } from '../../src/models/user';
import { signAccessToken } from '../../src/services/token.service';
import { testAuthConfig } from './config';
import type { buildApp } from './session';

export const HOUR = 3_600_000;

export const tokenFor = (id: string, role: UserRole) =>
  signAccessToken({ id, role }, testAuthConfig);

// The admin in the tests. The routes only read the token, so no account is needed.
export const adminId = new Types.ObjectId().toString();

// api('post', '/admin/doctors', body): a request by the admin (or by whoever `token` is).
export function client(app: ReturnType<typeof buildApp>, token = tokenFor(adminId, 'admin')) {
  return (method: 'get' | 'post' | 'patch' | 'put', path: string, body?: object) => {
    const http = request(app);
    const req = http[method](path).set({ Authorization: `Bearer ${token}` });
    return body ? req.send(body) : req;
  };
}

let counter = 0;
export async function makePatient(name = 'Asha Patient') {
  const user = await User.create({
    name,
    email: `patient${++counter}@example.com`,
    passwordHash: 'not-a-real-hash',
  });
  return user.id as string;
}

export async function makeFreeSlot(doctorId: string, startsInMs = 24 * HOUR) {
  const start = new Date(Date.now() + startsInMs + ++counter); // never two at the same moment
  return Slot.create({ doctorId, start, end: new Date(start.getTime() + HOUR / 2) });
}

// A booked slot with its appointment.
export async function makeVisit(options: {
  doctorId: string;
  patientId?: string;
  startsInMs?: number;
  reason?: string;
  status?: 'booked' | 'cancelled' | 'completed';
}) {
  const slot = await makeFreeSlot(options.doctorId, options.startsInMs);
  await Slot.updateOne({ _id: slot._id }, { status: 'booked' });
  return Appointment.create({
    doctorId: options.doctorId,
    patientId: options.patientId ?? new Types.ObjectId(),
    slotId: slot._id,
    start: slot.start,
    end: slot.end,
    status: options.status ?? 'booked',
    reason: options.reason ?? '',
  });
}
