import { Queue, Worker } from 'bullmq';
import type { Redis } from 'ioredis';
import { reminderEmail } from '../emails/reminder';
import type { Logger } from '../lib/logger';
import type { Mailer } from '../lib/mailer';
import type { Doorbell } from '../live/doorbell';
import { createRedis } from '../lib/redis';
import { Appointment } from '../models/appointment';
import { User } from '../models/user';
import { saveNotification } from '../services/notification.service';

// REMINDERS, in four parts:
//
//   1. createReminderQueue   the API writes "remind them at 10:00 tomorrow" into Redis
//   2. createReminderWorker  another program (src/worker.ts) picks the note up when it is time
//   3. sendReminder          looks the visit up again, and sends the email if it still makes sense
//   4. planMissingReminders  once a night: adds the notes that part 1 could not write
//
// Why not a timer inside the API? A timer lives in memory: restart the API and it is gone.
// A note in Redis is still there.

const QUEUE = 'reminders';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const WEEK_IN_SECONDS = 7 * 24 * 60 * 60;

// The two reminders, and how long before the visit each one goes out.
const LEAD = { day: 24 * HOUR, hour: HOUR };
export type ReminderKind = keyof typeof LEAD;

// All that waits in Redis. No name, no email, no time: those are looked up when the email goes out,
// so nothing private lies around and nothing can be out of date.
interface ReminderData {
  appointmentId: string;
}

export interface ReminderPlanner {
  plan(appointment: { id: string; start: Date }): Promise<void>;
}

// Only tests change these: their own corner of Redis, and no minute of waiting.
interface QueueOptions {
  prefix?: string;
  retryAfterMs?: number;
}

type ReminderQueue = Queue<ReminderData, void, ReminderKind>;

export function openReminderQueue(
  connection: Redis,
  { prefix, retryAfterMs = MINUTE }: QueueOptions = {},
): ReminderQueue {
  const queue: ReminderQueue = new Queue(QUEUE, {
    connection,
    prefix,
    defaultJobOptions: {
      // If sending fails: again after 1, 2, 4 and 8 minutes.
      attempts: 5,
      backoff: { type: 'exponential', delay: retryAfterMs },
      removeOnComplete: true,
      removeOnFail: { age: WEEK_IN_SECONDS }, // long enough to look at what went wrong
    },
  });
  // createRedis already logs connection problems. Without a listener they would be printed twice.
  queue.on('error', () => undefined);
  return queue;
}

// The notes for one visit. Booked for this afternoon? Then the "one day before" moment has already
// passed, and only the other one is left.
function notesFor({ id, start }: { id: string; start: Date }, now: Date) {
  return (['day', 'hour'] as const)
    .map((kind) => ({
      name: kind,
      data: { appointmentId: id },
      opts: {
        // Two jobs cannot have the same id, so planning twice does not send two emails.
        jobId: `${id}-${kind}`,
        delay: start.getTime() - LEAD[kind] - now.getTime(),
      },
    }))
    .filter((note) => note.opts.delay > 0);
}

// ---------- 1. Planning (the API) ----------

export function createReminderQueue(
  redisUrl: string,
  logger: Logger,
  options: QueueOptions = {},
): ReminderPlanner & { close(): Promise<void> } {
  // Its own connection that gives up quickly. A patient is waiting for the answer to a booking.
  const redis = createRedis(redisUrl, logger, { enableOfflineQueue: false, commandTimeout: 2_000 });
  const queue = openReminderQueue(redis, options);

  return {
    // Never throws. The visit is already booked, and a missing reminder is no reason to tell the
    // patient that the booking failed.
    async plan(visit) {
      const notes = notesFor(visit, new Date());
      if (notes.length === 0) return;

      try {
        // BullMQ would wait until Redis is back, however long that takes.
        if (redis.status !== 'ready') throw new Error('Redis is not reachable');
        await queue.addBulk(notes);
      } catch (err) {
        // The nightly check adds them (part 4).
        logger.error(
          { err: (err as Error).message, appointmentId: visit.id },
          'reminders not planned',
        );
      }
    },
    async close() {
      await queue.close();
      redis.disconnect();
    },
  };
}

// ---------- 2. Picking them up (the worker) ----------

interface SendDeps {
  mailer: Mailer;
  doorbell: Doorbell;
  webUrl: string;
}

export function createReminderWorker(
  redis: Redis,
  logger: Logger,
  { prefix, ...deps }: SendDeps & { prefix?: string },
) {
  const worker = new Worker<ReminderData, void, ReminderKind>(
    QUEUE,
    async ({ name: kind, data: { appointmentId } }) => {
      const sent = await sendReminder(appointmentId, kind, deps);
      logger.info({ appointmentId, kind }, sent ? 'reminder sent' : 'reminder not needed any more');
    },
    { connection: redis, prefix, concurrency: 5 },
  );
  worker.on('error', (err) => logger.error({ err: err.message }, 'reminder worker error'));
  worker.on('failed', (job, err) =>
    logger.error(
      {
        err: err.message,
        appointmentId: job?.data.appointmentId,
        kind: job?.name,
        attempt: job?.attemptsMade,
      },
      'reminder failed',
    ),
  );
  return worker;
}

// ---------- 3. Sending one ----------

// Says whether an email went out. If it throws, BullMQ tries again later.
//
// Cancelling or moving a visit does not have to find and remove its reminders. They wake up, see
// that the visit is not booked any more, and stay silent. One check here covers every way a visit
// can end, also the ones we have not built yet.
export async function sendReminder(
  appointmentId: string,
  kind: ReminderKind,
  { mailer, doorbell, webUrl }: SendDeps,
  now: Date = new Date(),
): Promise<boolean> {
  const visit = await Appointment.findById(appointmentId).lean();
  if (visit?.status !== 'booked') return false;

  // The worker may have been off for hours. Too late is worse than nothing, and if the
  // "one hour before" reminder is due as well, that one is enough.
  const timeLeft = visit.start.getTime() - now.getTime();
  if (timeLeft <= 0 || (kind === 'day' && timeLeft <= LEAD.hour)) return false;

  const [patient, doctor] = await Promise.all([
    User.findById(visit.patientId).lean(),
    User.findById(visit.doctorId).lean(),
  ]);
  if (!patient || !doctor) return false;

  // The bell first, then the email. If the mail server is down this runs again, and the message
  // behind the bell is simply already there.
  await saveNotification(doorbell, kind === 'day' ? 'dayBefore' : 'hourBefore', appointmentId);
  await mailer.send(reminderEmail({ patient, doctor, start: visit.start, webUrl, now }));
  return true;
}

// ---------- 4. Once a night: is one missing? ----------

// If Redis was away when somebody booked, their visit has no notes. This compares the visits in
// MongoDB with the notes in Redis and adds what is missing. Answers how many that were.
//
// It cannot send a reminder twice: once one is sent its moment has passed, and only moments that
// are still ahead count here.
export async function planMissingReminders(
  queue: ReminderQueue,
  now: Date = new Date(),
): Promise<number> {
  const visits = await Appointment.find({ status: 'booked', start: { $gt: now } })
    .select('start')
    .lean();
  const notes = visits.flatMap(({ _id, start }) => notesFor({ id: _id.toString(), start }, now));

  const states = await Promise.all(notes.map((note) => queue.getJobState(note.opts.jobId)));
  const missing = notes.filter((_, i) => states[i] === 'unknown'); // = Redis has no such note
  if (missing.length > 0) await queue.addBulk(missing);
  return missing.length;
}
