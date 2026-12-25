import { clinicDateOf, daysBetween } from './clinic-time';

// "5 minutes ago", "yesterday", "in 40 minutes": the browser knows how to write these.
const words = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

// How long ago something happened. Older than a day counts in calendar days, because at 9 in the
// morning "yesterday" is what people call last evening.
export function timeAgo(moment: string, now: Date = new Date()): string {
  const minutes = Math.floor((now.getTime() - Date.parse(moment)) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return words.format(-minutes, 'minute');
  const days = daysBetween(clinicDateOf(moment), clinicDateOf(now.toISOString()));
  return days === 0 ? words.format(-Math.floor(minutes / 60), 'hour') : words.format(-days, 'day');
}

// How soon something starts, for a moment that is about an hour away: "in 40 minutes".
export function minutesUntil(moment: string, now: Date = new Date()): string {
  const minutes = Math.round((Date.parse(moment) - now.getTime()) / 60_000);
  return minutes < 1 ? 'now' : words.format(minutes, 'minute');
}
