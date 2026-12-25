import type { Logger } from '../lib/logger';
import type { Doorbell } from '../live/doorbell';
import { Appointment } from '../models/appointment';
import { AUDIENCE, Notification, type NotificationKind } from '../models/notification';
import { doctorsOf, patientsOf } from './appointment.service';

const SHOWN = 30;

// Saves one message for everybody who should hear about it, and rings at their door. Calling it
// again changes nothing (one more ring does no harm).
export async function saveNotification(
  doorbell: Doorbell,
  kind: NotificationKind,
  appointmentId: string,
  previousId?: string,
): Promise<void> {
  const visit = await Appointment.findById(appointmentId).select('patientId doctorId').lean();
  if (!visit) return;

  const people = { patient: visit.patientId, doctor: visit.doctorId };
  await Notification.bulkWrite(
    AUDIENCE[kind].map((who) => ({
      updateOne: {
        filter: { userId: people[who], appointmentId: visit._id, kind },
        // Only when it is new. A message that was already read must not become new again.
        update: { $setOnInsert: { ...(previousId && { previousId }) } },
        upsert: true,
      },
    })),
  );
  // Only now: whoever hears the ring looks at once, and the message has to be there.
  doorbell.ring(AUDIENCE[kind].map((who) => people[who].toString()));
}

// The same for a request that already did its work. The visit IS booked or cancelled, so a missing
// message must not turn the answer into an error. Only ids go into the log.
export async function notify(
  { log, doorbell }: { log: Pick<Logger, 'error'>; doorbell: Doorbell },
  kind: NotificationKind,
  appointmentId: string,
  previousId?: string,
): Promise<void> {
  try {
    await saveNotification(doorbell, kind, appointmentId, previousId);
  } catch (err) {
    log.error({ err: (err as Error).message, kind, appointmentId }, 'notification not saved');
  }
}

// The newest messages of one person, with what the screen needs to write the sentence. Like the
// list of visits: a patient sees the doctor, a doctor sees the patient, and never the reason.
export async function listNotifications(
  { id: userId, role }: { id: string; role: 'patient' | 'doctor' },
  now: Date = new Date(),
) {
  const rows = await Notification.find({ userId })
    .sort({ createdAt: -1, _id: -1 })
    .limit(SHOWN)
    .lean();
  const visits = await Appointment.find({
    _id: {
      $in: rows.flatMap(({ appointmentId, previousId }) =>
        previousId ? [appointmentId, previousId] : [appointmentId],
      ),
    },
  }).lean();
  const visitWith = new Map(visits.map((visit) => [visit._id.toString(), visit]));
  const [doctorOf, patientOf] = await Promise.all([doctorsOf(visits), patientsOf(visits)]);

  // "Your visit is tomorrow" is only true for a while. Once the visit has started or was cancelled,
  // or the "one hour before" message is there, that reminder is not shown any more.
  const soon = new Set(
    rows.filter((row) => row.kind === 'hourBefore').map((row) => row.appointmentId.toString()),
  );
  const notifications = rows.flatMap((row) => {
    const visit = visitWith.get(row.appointmentId.toString());
    if (!visit) return [];
    const isReminder = row.kind === 'dayBefore' || row.kind === 'hourBefore';
    if (isReminder && (visit.status !== 'booked' || visit.start <= now)) return [];
    if (row.kind === 'dayBefore' && soon.has(visit._id.toString())) return [];

    const previous = row.previousId && visitWith.get(row.previousId.toString());
    return [
      {
        id: row._id.toString(),
        kind: row.kind,
        read: Boolean(row.readAt),
        createdAt: row.createdAt,
        visit: {
          id: visit._id.toString(),
          start: visit.start,
          ...(role === 'patient' ? { doctor: doctorOf(visit) } : { patient: patientOf(visit) }),
        },
        ...(previous && { previousStart: previous.start }),
      },
    ];
  });

  // Counted from the list itself, so the number on the bell and the list can never disagree.
  return { unread: notifications.filter((n) => !n.read).length, notifications };
}

// The browser names the messages it has shown. A message that arrived a second ago stays new, and
// somebody else's id simply matches nothing.
export async function markRead(userId: string, ids: string[], now: Date = new Date()) {
  await Notification.updateMany(
    { _id: { $in: ids }, userId, readAt: { $exists: false } },
    { $set: { readAt: now } },
  );
}
