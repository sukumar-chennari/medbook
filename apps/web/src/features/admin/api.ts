import { api } from '../../lib/api';
import type { AppointmentStatus } from '../appointments/api';

export type DoctorStatus = 'active' | 'invited' | 'off';

export interface AdminDoctor {
  id: string;
  name: string;
  email: string;
  speciality: string;
  bio: string;
  consultationFee: number;
  status: DoctorStatus;
  inviteExpiresAt: string | null;
  upcomingVisits: number;
  nextFreeAt: string | null;
}

export interface DoctorPage {
  doctors: AdminDoctor[];
  page: number;
  limit: number;
  total: number;
}

export interface Invite {
  token: string;
  expiresAt: string;
  emailed: boolean; // false = the email did not go out, so the admin has to send the link
}

export interface DoctorDetails {
  name: string;
  speciality: string;
  bio: string;
  consultationFee: number;
}

export interface Stats {
  doctors: Record<DoctorStatus, number>;
  patients: number;
  days: { date: string; visits: number; free: number }[];
}

export interface Visit {
  id: string;
  start: string;
  end: string;
  status: AppointmentStatus;
  doctor: { id: string; name: string; speciality: string };
  patient: { id: string; name: string };
}

// { q: 'rao', status: '' } -> "q=rao". Empty values are left out.
function queryOf(values: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) if (value) query.set(key, String(value));
  return query.toString();
}

export const getStats = () => api<Stats>('/admin/stats');

export const listDoctors = (params: { q?: string; status?: string; page: number; limit: number }) =>
  api<DoctorPage>(`/admin/doctors?${queryOf(params)}`);

export const getDoctor = (id: string) =>
  api<{ doctor: AdminDoctor }>(`/admin/doctors/${encodeURIComponent(id)}`);

export const createDoctor = (input: DoctorDetails & { email: string }) =>
  api<{ doctor: AdminDoctor; invite: Invite }>('/admin/doctors', { method: 'POST', body: input });

export const updateDoctor = (id: string, changes: DoctorDetails) =>
  api<{ doctor: AdminDoctor }>(`/admin/doctors/${id}`, { method: 'PATCH', body: changes });

export const renewInvite = (id: string) =>
  api<{ doctor: AdminDoctor; invite: Invite }>(`/admin/doctors/${id}/invite`, { method: 'POST' });

export const setDoctorActive = (id: string, active: boolean) =>
  api<{ doctor: AdminDoctor }>(`/admin/doctors/${id}/${active ? 'activate' : 'deactivate'}`, {
    method: 'POST',
  });

// Every doctor, for the filter on the visits page. The API gives at most 50 at a time.
export async function listAllDoctors(): Promise<AdminDoctor[]> {
  const first = await listDoctors({ page: 1, limit: 50 });
  const otherPages = Array.from({ length: Math.ceil(first.total / 50) - 1 }, (_, i) =>
    listDoctors({ page: i + 2, limit: 50 }),
  );
  return [first, ...(await Promise.all(otherPages))].flatMap((page) => page.doctors);
}

export const listVisits = (params: {
  doctorId?: string;
  from?: string;
  to?: string;
  status?: AppointmentStatus;
  page: number;
  limit: number;
}) =>
  api<{ appointments: Visit[]; page: number; limit: number; total: number }>(
    `/admin/appointments?${queryOf(params)}`,
  );

export const cancelVisit = (id: string) =>
  api(`/admin/appointments/${id}/cancel`, { method: 'POST' });
