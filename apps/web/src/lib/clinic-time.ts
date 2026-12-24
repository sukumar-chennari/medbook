// The clinic works in Indian time, so the screens always show Indian time, even if the person
// looking is in another country. The API sends moments in UTC; these helpers only format them.
const timeZone = 'Asia/Kolkata';

// 'en-CA' happens to format dates as YYYY-MM-DD, which is what the API expects.
const isoDate = new Intl.DateTimeFormat('en-CA', { timeZone });
const time = new Intl.DateTimeFormat('en-IN', { timeZone, hour: 'numeric', minute: '2-digit' });
const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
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

// The same moment as people read it ("5:30 pm") and as a sortable clock ("17:30").
export const formatTime = (moment: string) => time.format(new Date(moment));
export const clinicClock = (moment: string) => clock.format(new Date(moment));
export const formatLongDay = (moment: string) => longDay.format(new Date(moment));

// "2026-12-24" -> "Thursday, 24 December"
export const longDayOf = (date: string) => formatLongDay(`${date}T12:00:00+05:30`);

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

// Whole days from one date to another: "2026-12-24" to "2026-12-27" = 3.
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

// The shortest clear name for a day: "Today", "Tomorrow", "Sat" within a week, else "4 Jan".
export function shortDay(date: string, today: string = clinicToday()): string {
  const days = daysBetween(today, date);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  const { weekday, day, month } = dateParts(date);
  return days > 1 && days < 7 ? weekday : `${day} ${month}`;
}

// How far away a day is: "today", "tomorrow", "in 5 days".
export function daysAway(date: string, today: string = clinicToday()): string {
  const days = daysBetween(today, date);
  if (days === 0) return 'today';
  return days === 1 ? 'tomorrow' : `in ${days} days`;
}
