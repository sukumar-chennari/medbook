import { randomUUID } from 'node:crypto';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import pino from 'pino';
import {
  createReminderQueue,
  createReminderWorker,
  openReminderQueue,
  planMissingReminders,
} from '../src/jobs/reminders';
import { Appointment } from '../src/models/appointment';
import { HOUR, makePatient, makeVisit } from './helpers/admin';
import { clearTestDb, DB_START_TIMEOUT_MS, startTestDb, stopTestDb } from './helpers/db';
import { makeDoctor } from './helpers/doctors';
import { createFakeDoorbell } from './helpers/fake-doorbell';
import { createFakeMailer } from './helpers/fake-mailer';

// The whole way through a REAL Redis: plan, wait, pick up, send. Like the rate limiter tests, these
// run in Docker (`make test`) and on GitHub, and are skipped where there is no Redis.
const url = process.env.TEST_REDIS_URL;
const withRedis = url ? describe : describe.skip;

withRedis('reminders (real Redis)', () => {
  const prefix = `reminder-test-${randomUUID()}`; // our own corner, so we never meet other jobs
  const logger = pino({ level: 'silent' });
  const mailer = createFakeMailer();
  let redis: Redis;
  let jobs: Queue; // only to look inside
  let planner: ReturnType<typeof createReminderQueue>;
  let worker: ReturnType<typeof createReminderWorker>;

  beforeAll(async () => {
    await startTestDb();
    await Appointment.init();
    redis = new Redis(url!, { maxRetriesPerRequest: null });
    jobs = new Queue('reminders', { connection: redis, prefix });
    planner = createReminderQueue(url!, logger, { prefix, retryAfterMs: 100 });
    worker = createReminderWorker(redis, logger, {
      prefix,
      mailer,
      doorbell: createFakeDoorbell(),
      webUrl: 'http://localhost',
    });
    await jobs.waitUntilReady();
    await worker.waitUntilReady();
  }, DB_START_TIMEOUT_MS);

  afterEach(async () => {
    mailer.sent = [];
    mailer.down = false;
    await jobs.obliterate({ force: true });
    await clearTestDb();
  });

  afterAll(async () => {
    await worker?.close();
    await planner?.close();
    await jobs?.close();
    const keys = await redis.keys(`${prefix}*`);
    if (keys.length > 0) await redis.del(...keys);
    await redis.quit();
    await stopTestDb();
  });

  // A visit whose "one day before" reminder is due in a moment.
  async function visitDueIn(ms: number) {
    return makeVisit({
      doctorId: await makeDoctor(),
      patientId: await makePatient(),
      startsInMs: 24 * HOUR + ms,
      reason: 'chest pain',
    });
  }
  async function until(check: () => boolean | Promise<boolean>) {
    const giveUpAt = Date.now() + 15_000;
    while (!(await check())) {
      if (Date.now() > giveUpAt) throw new Error('waited too long');
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  const waiting = async () => (await jobs.getDelayed()).map((job) => job.id).sort();

  it('sends the first one when it is due, not before, and keeps the second one waiting', async () => {
    const visit = await visitDueIn(1_000);

    await planner.plan(visit);
    expect(await waiting()).toEqual([`${visit.id}-day`, `${visit.id}-hour`]);
    expect(mailer.sent).toHaveLength(0);

    await until(() => mailer.sent.length > 0);
    expect(Date.now()).toBeGreaterThanOrEqual(visit.start.getTime() - 24 * HOUR);
    await until(async () => (await waiting()).length === 1);
    expect(await waiting()).toEqual([`${visit.id}-hour`]);
  });

  it('keeps only the id in Redis: no name, no email, no reason', async () => {
    const visit = await visitDueIn(HOUR);
    await planner.plan(visit);

    const stored = await redis.hgetall(`${prefix}:reminders:${visit.id}-day`);

    expect(JSON.parse(stored.data)).toEqual({ appointmentId: visit.id });
    expect(JSON.stringify(stored)).not.toMatch(/example\.com|chest pain|Patient/);
  });

  it('plans only what is still ahead', async () => {
    const thisAfternoon = await visitDueIn(-21 * HOUR); // starts in 3 hours
    const veryShortly = await visitDueIn(-23.5 * HOUR); // starts in half an hour

    await planner.plan(thisAfternoon);
    await planner.plan(veryShortly);
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(await waiting()).toEqual([`${thisAfternoon.id}-hour`]);
    expect(mailer.sent).toHaveLength(0); // no "one day before" email right after booking
  });

  it('sends one email even if the visit was planned twice', async () => {
    const visit = await visitDueIn(500);
    await Promise.all([planner.plan(visit), planner.plan(visit)]);
    expect(await waiting()).toHaveLength(2);

    await until(() => mailer.sent.length > 0);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(mailer.sent).toHaveLength(1);
  });

  it('tries again by itself after the mail server was down', async () => {
    mailer.down = true;
    const visit = await visitDueIn(100);
    await planner.plan(visit);

    await until(async () => ((await jobs.getJob(`${visit.id}-day`))?.attemptsMade ?? 0) >= 2);
    expect(mailer.sent).toHaveLength(0);
    mailer.down = false;

    await until(() => mailer.sent.length === 1);
  });

  it('says nothing about a visit that was cancelled in the meantime', async () => {
    const visit = await visitDueIn(500);
    await planner.plan(visit);
    await Appointment.updateOne({ _id: visit._id }, { status: 'cancelled' });

    await until(async () => (await jobs.getJob(`${visit.id}-day`)) === undefined);
    expect(mailer.sent).toHaveLength(0);
  });

  describe('the nightly check', () => {
    let queue: ReturnType<typeof openReminderQueue>;
    beforeAll(() => void (queue = openReminderQueue(redis, { prefix, retryAfterMs: 100 })));
    afterAll(() => queue.close());

    it('adds only the notes that are missing', async () => {
      const complete = await visitDueIn(HOUR);
      await planner.plan(complete);
      const forgotten = await visitDueIn(HOUR);
      const halfForgotten = await visitDueIn(HOUR);
      await planner.plan(halfForgotten);
      await (await jobs.getJob(`${halfForgotten.id}-hour`))!.remove();

      expect(await planMissingReminders(queue)).toBe(3);

      const all = [complete, forgotten, halfForgotten];
      const ids = all.flatMap(({ id }) => [`${id}-day`, `${id}-hour`]);
      expect(await waiting()).toEqual(ids.sort());
      expect(await planMissingReminders(queue)).toBe(0); // nothing left to do
    });

    it('adds a note that works like any other: on time, and again if sending fails', async () => {
      mailer.down = true;
      const visit = await visitDueIn(500);
      await planMissingReminders(queue);

      const job = await jobs.getJob(`${visit.id}-day`);
      expect(job!.delay).toBeGreaterThan(0);
      await until(async () => ((await jobs.getJob(job!.id!))?.attemptsMade ?? 0) >= 2);
      mailer.down = false;
      await until(() => mailer.sent.length === 1);
    });

    it('does not send one again that was already sent', async () => {
      const visit = await visitDueIn(300);
      await planner.plan(visit);
      await until(() => mailer.sent.length === 1);
      await until(async () => (await jobs.getJob(`${visit.id}-day`)) === undefined);

      expect(await planMissingReminders(queue)).toBe(0);
    });

    it('leaves out visits that are cancelled, or already over', async () => {
      const cancelled = await visitDueIn(HOUR);
      await Appointment.updateOne({ _id: cancelled._id }, { status: 'cancelled' });
      await visitDueIn(-26 * HOUR);

      expect(await planMissingReminders(queue)).toBe(0);
      expect(await waiting()).toEqual([]);
    });
  });
});
