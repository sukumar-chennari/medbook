import { api } from '../../lib/api';

export interface Doctor {
  id: string;
  name: string;
  speciality: string;
  bio: string;
  consultationFee: number;
}

export interface DoctorPage {
  doctors: Doctor[];
  page: number;
  limit: number;
  total: number;
}

export function searchDoctors(params: { q: string; page: number; limit: number }) {
  const query = new URLSearchParams({ page: String(params.page), limit: String(params.limit) });
  if (params.q) query.set('q', params.q);
  return api<DoctorPage>(`/doctors?${query.toString()}`);
}
