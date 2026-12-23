// The clinic works in Indian time, so the screens always show Indian time, even if the person
// looking is in another country. The API sends moments in UTC; these helpers only format them.
const CLINIC_TIMEZONE = 'Asia/Kolkata';

// 'en-CA' happens to format dates as YYYY-MM-DD, which is what the API expects.
const isoDate = new Intl.DateTimeFormat('en-CA', { timeZone: CLINIC_TIMEZONE });
const dayLabel = new Intl.DateTimeFormat('en-IN', {
  timeZone: CLINIC_TIMEZONE,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});
const timeLabel = new Intl.DateTimeFormat('en-IN', {
  timeZone: CLINIC_TIMEZONE,
  hour: 'numeric',
  minute: '2-digit',
});

export const clinicToday = () => isoDate.format(new Date());

// "2026-12-30" + 3 days = "2027-01-02". Plain calendar arithmetic, done in UTC so that the
// computer's own timezone cannot shift the date.
export function addDays(date: string, days: number): string {
  const moment = new Date(`${date}T00:00:00Z`);
  moment.setUTCDate(moment.getUTCDate() + days);
  return moment.toISOString().slice(0, 10);
}

export const formatDay = (moment: string) => dayLabel.format(new Date(moment));
export const formatTime = (moment: string) => timeLabel.format(new Date(moment));
