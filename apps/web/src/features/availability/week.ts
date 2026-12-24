import type { AvailabilityWindow } from './api';

// Plain functions about a doctor's week, with no React in them, so they are easy to test.

export const DAYS = [
  // Shown Monday first; the numbers are what the API expects.
  { number: 1, name: 'Monday' },
  { number: 2, name: 'Tuesday' },
  { number: 3, name: 'Wednesday' },
  { number: 4, name: 'Thursday' },
  { number: 5, name: 'Friday' },
  { number: 6, name: 'Saturday' },
  { number: 0, name: 'Sunday' },
];

export const MAX_BLOCKS_PER_DAY = 3;

// "00:00", "00:30", ... "23:30": the only times the API accepts.
export const TIMES = Array.from({ length: 48 }, (_, i) => toClock(i * 30));

export function toClock(minutes: number): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

export function toMinutes(clock: string): number {
  const [hours, minutes] = clock.split(':').map(Number);
  return hours * 60 + minutes;
}

// What is wrong with this block, or null if it is fine. Zero-padded "HH:mm" strings
// compare correctly as text. The API checks the same two rules again.
export function problemWith(
  block: AvailabilityWindow,
  others: AvailabilityWindow[],
): string | null {
  if (block.startTime >= block.endTime) return 'The end must be after the start';
  const overlaps = others.some(
    (other) =>
      other !== block &&
      other.dayOfWeek === block.dayOfWeek &&
      block.startTime < other.endTime &&
      other.startTime < block.endTime,
  );
  return overlaps ? 'This overlaps another block on the same day' : null;
}

// The days a copy is offered for first: the ones without hours. Not Sunday, because most clinics
// are closed then, and opening it should be a choice.
export function daysToFill(week: AvailabilityWindow[]): number[] {
  const free = (day: number) => !week.some((w) => w.dayOfWeek === day);
  return DAYS.map((day) => day.number).filter((day) => day !== 0 && free(day));
}

// The week after giving the days in `to` the same hours as `from`. What those days had is replaced,
// not added to, so a copy can never overlap with older hours.
export function copyDay<T extends AvailabilityWindow>(
  week: T[],
  from: number,
  to: number[],
  create: (window: AvailabilityWindow) => T,
): T[] {
  const source = week.filter((w) => w.dayOfWeek === from);
  const copies = to.flatMap((dayOfWeek) =>
    source.map(({ startTime, endTime }) => create({ dayOfWeek, startTime, endTime })),
  );
  return [...week.filter((w) => !to.includes(w.dayOfWeek)), ...copies];
}

// A comparable text form of a week, so we can tell whether anything really changed.
export function fingerprint(windows: AvailabilityWindow[]): string {
  return windows
    .map((w) => `${w.dayOfWeek} ${w.startTime}-${w.endTime}`)
    .sort()
    .join('|');
}

// "13:30" -> "1:30 pm", the way times are written everywhere else in the app.
export function clockLabel(clock: string): string {
  const minutes = toMinutes(clock);
  const hour = Math.floor(minutes / 60);
  const pad = String(minutes % 60).padStart(2, '0');
  return `${hour % 12 === 0 ? 12 : hour % 12}:${pad} ${hour < 12 ? 'am' : 'pm'}`;
}

// Working minutes in the week, counting only blocks that make sense.
export function workingMinutes(windows: AvailabilityWindow[]): number {
  return windows
    .filter((w) => problemWith(w, windows) === null)
    .reduce((sum, w) => sum + toMinutes(w.endTime) - toMinutes(w.startTime), 0);
}
