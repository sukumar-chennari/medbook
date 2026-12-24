import { api } from '../../lib/api';

export interface Doctor {
  id: string;
  name: string;
  speciality: string;
  bio: string;
  consultationFee: number;
  nextFreeAt: string | null; // first free slot, or null when nothing is free
}

export interface DoctorList {
  doctors: Doctor[];
  page: number;
  limit: number;
  total: number;
}

export interface DoctorSearch {
  q?: string;
  speciality?: string;
  page: number;
  limit: number;
}

export function searchDoctors({ q, speciality, page, limit }: DoctorSearch) {
  const query = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (q) query.set('q', q);
  if (speciality) query.set('speciality', speciality);
  return api<DoctorList>(`/doctors?${query.toString()}`);
}

export function getDoctor(id: string) {
  return api<{ doctor: Doctor }>(`/doctors/${encodeURIComponent(id)}`);
}

export interface Slot {
  id: string;
  start: string;
  end: string;
}

export function listSlots(doctorId: string, from: string, to: string) {
  const query = new URLSearchParams({ from, to });
  return api<{ slots: Slot[] }>(`/doctors/${encodeURIComponent(doctorId)}/slots?${query}`);
}
