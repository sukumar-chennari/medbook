import { api } from '../../lib/api';

export interface AvailabilityWindow {
  dayOfWeek: number; // 0 = Sunday ... 6 = Saturday
  startTime: string; // "10:00", Indian time
  endTime: string;
}

export function getAvailability() {
  return api<{ windows: AvailabilityWindow[] }>('/doctors/me/availability');
}

// Replaces the whole week in one go.
export function saveAvailability(windows: AvailabilityWindow[]) {
  return api<{ windows: AvailabilityWindow[]; slotsCreated: number }>('/doctors/me/availability', {
    method: 'PUT',
    body: { windows },
  });
}
