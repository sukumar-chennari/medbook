import { api } from '../../lib/api';

export type MessageKind =
  | 'booked'
  | 'moved'
  | 'cancelledByPatient'
  | 'cancelledByDoctor'
  | 'cancelledByClinic'
  | 'dayBefore'
  | 'hourBefore';

export interface Message {
  id: string;
  kind: MessageKind;
  read: boolean;
  createdAt: string;
  // A patient gets `doctor`; a doctor gets `patient`.
  visit: {
    id: string;
    start: string;
    doctor?: { id: string; name: string; speciality: string };
    patient?: { id: string; name: string };
  };
  previousStart?: string; // only for "moved"
}

export interface Messages {
  unread: number;
  notifications: Message[];
}

export const listMessages = () => api<Messages>('/notifications');

export const markRead = (ids: string[]) =>
  api('/notifications/read', { method: 'POST', body: { ids } });
