// TIME IN THIS PROJECT, in one place.
//
// Rule 1: the database stores every moment in UTC (the world's reference clock).
// Rule 2: the clinic works in Indian time. IST is always UTC+5:30 (India has no daylight saving).
// Rule 3: "Monday 10:00" means 10:00 in INDIA. This file turns it into the exact UTC moment.
//
// Why it matters: at 11 pm on Sunday in UTC it is already 4:30 am MONDAY in India. A doctor who
// works "Monday" must get Monday slots by Indian dates, not UTC dates, or slots land on the wrong day.

export const CLINIC_TIMEZONE = 'Asia/Kolkata';
const CLINIC_OFFSET_MINUTES = 330; // +5 hours 30 minutes
const MINUTE_MS = 60_000;

// Every appointment slot is exactly this long (decision 034).
export const SLOT_MINUTES = 30;

// A clock time on the hour or half hour: "10:00", "10:30", "23:30".
export const CLOCK_PATTERN = /^([01]\d|2[0-3]):(00|30)$/;

// A calendar date in the clinic, without any time. month is 0 to 11 (January = 0), like JavaScript.
export interface ClinicDate {
  year: number;
  month: number;
  day: number;
  dayOfWeek: number; // 0 = Sunday ... 6 = Saturday
}

function fromCalendar(year: number, month: number, day: number): ClinicDate {
  // Date.UTC fixes overflow for us: day 32 of January becomes February 1.
  const normalised = new Date(Date.UTC(year, month, day));
  return {
    year: normalised.getUTCFullYear(),
    month: normalised.getUTCMonth(),
    day: normalised.getUTCDate(),
    dayOfWeek: normalised.getUTCDay(),
  };
}

// "What is the date in the clinic at this exact moment?"
export function clinicDateOf(instant: Date): ClinicDate {
  const shifted = new Date(instant.getTime() + CLINIC_OFFSET_MINUTES * MINUTE_MS);
  return fromCalendar(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate());
}

export function addClinicDays(date: ClinicDate, days: number): ClinicDate {
  return fromCalendar(date.year, date.month, date.day + days);
}

// "10:30 on this clinic date" as the exact UTC moment (10:30 IST is 05:00 UTC).
export function clinicTimeToUtc(date: ClinicDate, minutesAfterMidnight: number): Date {
  return new Date(
    Date.UTC(date.year, date.month, date.day, 0, minutesAfterMidnight - CLINIC_OFFSET_MINUTES),
  );
}

// "10:30" -> 630 (minutes after midnight)
export function parseClock(clock: string): number {
  const [hours, minutes] = clock.split(':').map(Number);
  return hours * 60 + minutes;
}

export function formatClinicDate(date: ClinicDate): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.year}-${pad(date.month + 1)}-${pad(date.day)}`;
}

// "2026-12-07" -> a ClinicDate, or null if it is not a real calendar date
// (so "2026-02-30" and "2026-13-01" are rejected instead of silently becoming March or next year).
export function parseClinicDate(text: string): ClinicDate | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
  const date = fromCalendar(year, month, day);
  return date.year === year && date.month === month && date.day === day ? date : null;
}

// How many days from a to b (negative if b is earlier).
export function daysBetween(a: ClinicDate, b: ClinicDate): number {
  const MS_PER_DAY = 24 * 60 * MINUTE_MS;
  return Math.round(
    (Date.UTC(b.year, b.month, b.day) - Date.UTC(a.year, a.month, a.day)) / MS_PER_DAY,
  );
}
