import { Queue, Worker } from 'bullmq';
import type { Redis } from 'ioredis';
import { CLINIC_TIMEZONE } from '../lib/clinic-time';
import type { Logger } from '../lib/logger';
import { freeStuckSlots } from '../services/appointment.service';
import { generateSlotsForAllDoctors } from '../services/slot.service';
import { openReminderQueue, planMissingReminders } from './reminders';

// NIGHTLY JOBS. Three small tasks that keep the calendar right while everybody sleeps.
//
// Each one looks at how things are and fixes only what is missing or wrong. So it is safe to run
// them at any time and as often as you like: the second time there is nothing left to do.

const QUEUE = 'nightly';
const AT_NIGHT = '0 3 * * *'; // minute 0, hour 3, every day
const MINUTE = 60_000;
const WEEK_IN_SECONDS = 7 * 24 * 60 * 60;

const TASKS = ['freeTimes', 'stuckTimes', 'reminders'] as const;
export type NightlyTask = (typeof TASKS)[number];

interface Options {
  // Only tests change these: their own corner of Redis, and no minute of waiting.
  prefix?: string;
  retryAfterMs?: number;
}

// The work itself. Every task answers how many things it added or repaired.
export function nightlyTasks(redis: Redis, { prefix }: Options = {}) {
  const reminderQueue = openReminderQueue(redis, { prefix });
  const run: Record<NightlyTask, () => Promise<number>> = {
    freeTimes: () => generateSlotsForAllDoctors(), // the calendar always reaches 4 weeks ahead
    stuckTimes: () => freeStuckSlots(), // "booked", but nobody has a visit there
    reminders: () => planMissingReminders(reminderQueue), // booked while Redis was away
  };
  return { run, close: () => reminderQueue.close() };
}

// Puts the tasks on the calendar and does them when it is time.
export function createNightlyWorker(redis: Redis, logger: Logger, options: Options = {}) {
  const { prefix, retryAfterMs = MINUTE } = options;
  const tasks = nightlyTasks(redis, options);
  const queue = new Queue<undefined, number, NightlyTask>(QUEUE, { connection: redis, prefix });

  const worker = new Worker<undefined, number, NightlyTask>(
    QUEUE,
    async ({ name: task }) => {
      const count = await tasks.run[task]();
      logger.info({ task, count }, 'nightly task done');
      return count;
    },
    { connection: redis, prefix }, // one after the other
  );
  queue.on('error', () => undefined); // the same problem is reported by the worker
  worker.on('error', (err) => logger.error({ err: err.message }, 'nightly worker error'));
  worker.on('failed', (job, err) =>
    logger.error(
      { err: err.message, task: job?.name, attempt: job?.attemptsMade },
      'nightly task failed',
    ),
  );

  return {
    // The plan is kept in Redis under the name of the task. So starting again replaces it, and
    // with two workers running a task is still done once a night.
    async schedule() {
      for (const task of TASKS) {
        await queue.upsertJobScheduler(
          task,
          {
            pattern: AT_NIGHT,
            tz: CLINIC_TIMEZONE,
            // Once right now, then every night. Without this, a night when the computer was off
            // would be skipped: starting replaces the plan, also a run that is overdue.
            immediately: true,
          },
          {
            name: task,
            opts: {
              // If it fails: again after 1, 2, 4 and 8 minutes. After that, tomorrow.
              attempts: 5,
              backoff: { type: 'exponential', delay: retryAfterMs },
              removeOnComplete: true,
              removeOnFail: { age: WEEK_IN_SECONDS },
            },
          },
        );
      }
    },
    async close() {
      await worker.close(); // lets the task that is running finish first
      await Promise.all([queue.close(), tasks.close()]);
    },
  };
}
