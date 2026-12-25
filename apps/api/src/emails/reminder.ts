import { clinicDateOf, daysBetween } from '../lib/clinic-time';
import { doctorName, formatDay, formatTime } from '../lib/clinic-time-text';
import type { Email } from '../lib/mailer';
import { layout } from './layout';

// Says who and when, never what for: no reason and no speciality. An email can be read on a locked
// phone or by whoever shares the mailbox. The subject does not even name the doctor.
export function reminderEmail({
  patient,
  doctor,
  start,
  webUrl,
  now,
}: {
  patient: { name: string; email: string };
  doctor: { name: string };
  start: Date;
  webUrl: string;
  now: Date;
}): Email {
  const day = formatDay(start);
  const time = formatTime(start);
  // Worked out when it is sent: a reminder that was delayed must not say "tomorrow" on the day itself.
  const daysAway = daysBetween(clinicDateOf(now), clinicDateOf(start));
  const when = ['today', 'tomorrow'][daysAway] ?? `on ${day}`;

  return {
    to: { name: patient.name, address: patient.email },
    subject: `Your visit ${when} at ${time}`,
    ...layout({
      preview: `${day}, ${time}.`,
      title: `Your visit is ${when}`,
      intro: `Hello ${patient.name}, a short reminder so you don't miss it.`,
      card: { label: day, big: time, small: doctorName(doctor.name) },
      button: { label: 'See my visits', url: `${webUrl}/appointments` },
      outro:
        "Can't come? Please move or cancel the visit in MedBook before it starts, so somebody " +
        'else can have the time.',
    }),
  };
}
