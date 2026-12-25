import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import type { AdminDoctor } from '../../src/features/admin/api';
import type { Appointment } from '../../src/features/appointments/api';
import type { Doctor, Slot } from '../../src/features/doctors/api';
import type { User } from '../../src/stores/auth';

// MSW stands between the app and the network: the app calls `fetch` as always, and the answers
// come from here. No API, no database. The data below is made up.

export const API = 'http://localhost:4000';

// A request no test prepared an answer for never reaches a real server. It is written down here,
// and tests/setup.ts then fails the test.
export const unanswered: string[] = [];
export const server = setupServer(
  // The one exception: the bell is on every page, so without other orders it is empty.
  http.get(`${API}/notifications`, () => HttpResponse.json({ unread: 0, notifications: [] })),
  http.all('*', ({ request }) => {
    unanswered.push(`${request.method} ${request.url}`);
    return HttpResponse.error();
  }),
);

// Thursday 24 December 2026, 9:00 in the morning in India.
export const NOW = '2026-12-24T09:00:00+05:30';

export const patient: User = {
  id: 'p1',
  name: 'Asha Patient',
  email: 'asha@example.com',
  role: 'patient',
};
export const doctor: User = {
  id: 'd1',
  name: 'Anika Rao',
  email: 'anika@example.com',
  role: 'doctor',
};
export const admin: User = {
  id: 'a1',
  name: 'Site Admin',
  email: 'admin@example.com',
  role: 'admin',
};

// A half hour on a day in December 2026, given in Indian time: slotAt(24, '11:00').
export function slotAt(day: number, clock: string): Slot {
  const start = new Date(`2026-12-${day}T${clock}:00+05:30`);
  return {
    id: `slot-${day}-${clock}`,
    start: start.toISOString(), // the API always sends UTC
    end: new Date(start.getTime() + 30 * 60_000).toISOString(),
  };
}

export const doctorRao: Doctor = {
  id: doctor.id,
  name: doctor.name,
  speciality: 'Cardiology',
  bio: 'Heart health.',
  consultationFee: 800,
  nextFreeAt: slotAt(24, '11:00').start,
};

export function visit(day: number, clock: string, changes: Partial<Appointment> = {}): Appointment {
  const { start, end } = slotAt(day, clock);
  return {
    id: `visit-${day}-${clock}`,
    doctorId: doctor.id,
    start,
    end,
    status: 'booked',
    reason: '',
    doctor: { id: doctor.id, name: doctor.name, speciality: 'Cardiology' },
    ...changes,
  };
}

export const adminDoctor: AdminDoctor = {
  ...doctorRao,
  email: doctor.email,
  status: 'active',
  inviteExpiresAt: null,
  upcomingVisits: 0,
};

export const pageOf = <T>(name: string, items: T[]) => ({
  page: 1,
  limit: 20,
  total: items.length,
  [name]: items,
});

type Answer = object | HttpResponse<string>;

// The error format every real endpoint uses.
export const failure = (status: number, code: string, message: string) =>
  HttpResponse.json({ error: { code, message } }, { status });

export interface Call {
  body: unknown;
  query: URLSearchParams;
  token: string | null;
}

// Prepares the answer for one endpoint and returns the list of calls it got, so a test can check
// both what the app sent and that it sent nothing:
//   const calls = answer('POST /appointments', () => ({ appointment }));
export function answer(route: string, reply: (call: Call) => Answer | Promise<Answer>): Call[] {
  const [method, path] = route.split(' ');
  const calls: Call[] = [];
  const verb = method.toLowerCase() as 'get' | 'post' | 'put' | 'patch';
  server.use(
    http[verb](`${API}${path}`, async ({ request }) => {
      const text = await request.text();
      const call: Call = {
        body: text ? JSON.parse(text) : undefined,
        query: new URL(request.url).searchParams,
        token: request.headers.get('authorization'),
      };
      calls.push(call);
      const result = await reply(call);
      return result instanceof Response ? result : HttpResponse.json(result);
    }),
  );
  return calls;
}
