import { CLINIC_TIMEZONE } from './clinic-time';

// Moments and names as people read them, in Indian time. Only emails need this: the web app gets
// the plain UTC moment and does the same itself (apps/web/src/lib).
const day = new Intl.DateTimeFormat('en-GB', {
  timeZone: CLINIC_TIMEZONE,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});
const time = new Intl.DateTimeFormat('en-US', {
  timeZone: CLINIC_TIMEZONE,
  hour: 'numeric',
  minute: '2-digit',
});

// "Thursday, 24 December"
export function formatDay(moment: Date): string {
  const part = new Map(day.formatToParts(moment).map(({ type, value }) => [type, value]));
  return `${part.get('weekday')}, ${part.get('day')} ${part.get('month')}`;
}

// "11:00 am"
export function formatTime(moment: Date): string {
  return time.format(moment).replace(/\s/g, ' ').toLowerCase();
}

// Names are stored without a title.
export const doctorName = (name: string) => (/^dr\.?\s/i.test(name) ? name : `Dr. ${name}`);
