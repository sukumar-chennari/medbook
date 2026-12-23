import { api } from '../../lib/api';

export type AppointmentStatus = 'booked' | 'cancelled' | 'completed';

export interface Appointment {
  id: string;
  doctorId: string;
  start: string;
  end: string;
  status: AppointmentStatus;
  reason: string;
  // A patient gets `doctor`; a doctor gets `patient`.
  doctor?: { id: string; name: string; speciality: string };
  patient?: { id: string; name: string };
}

export interface AppointmentPage {
  page: number;
  limit: number;
  total: number;
  appointments: Appointment[];
}

export interface ListParams {
  from?: string;
  to?: string;
  status?: AppointmentStatus;
  page: number;
  limit: number;
}

export function listAppointments({ from, to, status, page, limit }: ListParams) {
  const query = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (from) query.set('from', from);
  if (to) query.set('to', to);
  if (status) query.set('status', status);
  return api<AppointmentPage>(`/appointments?${query}`);
}

export function bookAppointment(input: { slotId: string; reason: string }) {
  return api<{ appointment: Appointment }>('/appointments', { method: 'POST', body: input });
}

export function cancelAppointment(id: string) {
  return api(`/appointments/${id}/cancel`, { method: 'POST' });
}

export function rescheduleAppointment(id: string, slotId: string) {
  return api(`/appointments/${id}/reschedule`, { method: 'POST', body: { slotId } });
}
