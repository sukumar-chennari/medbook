// The clinic works in Indian time, so the screens always show Indian time, even if the person
// looking is in another country. The API sends moments in UTC; these helpers only format them.
const timeZone = 'Asia/Kolkata';

// 'en-CA' happens to format dates as YYYY-MM-DD, which is what the API expects.
const isoDate = new Intl.DateTimeFormat('en-CA', { timeZone });
const time = new Intl.DateTimeFormat('en-IN', { timeZone, hour: 'numeric', minute: '2-digit' });
const hour = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' });
const longDay = new Intl.DateTimeFormat('en-IN', {
  timeZone,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});
const parts = {
  weekday: new Intl.DateTimeFormat('en-IN', { timeZone, weekday: 'short' }),
  day: new Intl.DateTimeFormat('en-IN', { timeZone, day: 'numeric' }),
  month: new Intl.DateTimeFormat('en-IN', { timeZone, month: 'short' }),
};

export const clinicToday = () => isoDate.format(new Date());

// The Indian calendar date of a moment: "2026-12-24T05:00:00Z" -> "2026-12-24".
export const clinicDateOf = (moment: string) => isoDate.format(new Date(moment));

export const formatTime = (moment: string) => time.format(new Date(moment));
export const formatLongDay = (moment: string) => longDay.format(new Date(moment));
export const clinicHour = (moment: string) => Number(hour.format(new Date(moment)));

// "2026-12-24" -> { weekday: "Thu", day: "24", month: "Dec" }
export function dateParts(date: string) {
  const midday = new Date(`${date}T12:00:00+05:30`);
  return {
    weekday: parts.weekday.format(midday),
    day: parts.day.format(midday),
    month: parts.month.format(midday),
  };
}

// "2026-12-30" + 3 days = "2027-01-02". Plain calendar arithmetic, done in UTC so that the
// computer's own timezone cannot shift the date.
export function addDays(date: string, days: number): string {
  const moment = new Date(`${date}T00:00:00Z`);
  moment.setUTCDate(moment.getUTCDate() + days);
  return moment.toISOString().slice(0, 10);
}

// How a person would say it: "Today", "Tomorrow", "In 5 days", "3 days ago".
export function relativeDay(date: string, today: string = clinicToday()): string {
  const days = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  return days > 0 ? `In ${days} days` : `${-days} days ago`;
}
