import { randomUUID } from 'node:crypto';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import pino from 'pino';
import { createNightlyWorker } from '../src/jobs/nightly';
import { Appointment } from '../src/models/appointment';
import { DoctorProfile } from '../src/models/doctor-profile';
import { Slot } from '../src/models/slot';
import { User } from '../src/models/user';
import { generateSlotsForDoctor } from '../src/services/slot.service';
import { HOUR, makePatient, makeVisit } from './helpers/admin';
import { clearTestDb, DB_START_TIMEOUT_MS, startTestDb, stopTestDb } from './helpers/db';
import { makeDoctor } from './helpers/doctors';

// The nightly jobs through a REAL Redis (`make test` and GitHub).
const url = process.env.TEST_REDIS_URL;
const withRedis = url ? describe : describe.skip;

withRedis('nightly jobs (real Redis)', () => {
  const prefix = `nightly-test-${randomUUID()}`; // our own corner, so we never meet other jobs
  const lines: { msg: string; task: string; count?: number; attempt?: number }[] = [];
  const logger = pino({}, { write: (line: string) => void lines.push(JSON.parse(line)) });
  let redis: Redis;
  let jobs: Queue; // only to look inside
  let reminders: Queue;
  const workers: ReturnType<typeof createNightlyWorker>[] = [];

  beforeAll(async () => {
    await startTestDb();
    await Promise.all([User.init(), DoctorProfile.init(), Slot.init(), Appointment.init()]);
    redis = new Redis(url!, { maxRetriesPerRequest: null });
    jobs = new Queue('nightly', { connection: redis, prefix });
    reminders = new Queue('reminders', { connection: redis, prefix });
  }, DB_START_TIMEOUT_MS);

  afterEach(async () => {
    jest.restoreAllMocks();
    await Promise.all(workers.splice(0).map((worker) => worker.close()));
    lines.length = 0;
    await jobs.obliterate({ force: true });
    await reminders.obliterate({ force: true });
    await clearTestDb();
  });

  afterAll(async () => {
    await jobs?.close();
    await reminders?.close();
    const keys = await redis.keys(`${prefix}*`);
    if (keys.length > 0) await redis.del(...keys);
    await redis.quit();
    await stopTestDb();
  });

  // Starts the worker the way src/worker.ts does.
  async function start() {
    const worker = createNightlyWorker(redis, logger, { prefix, retryAfterMs: 100 });
    workers.push(worker);
    await worker.schedule();
  }
  const done = () => lines.filter((line) => line.msg === 'nightly task done');
  async function untilDone(count: number) {
    const giveUpAt = Date.now() + 15_000;
    while (done().length < count) {
      if (Date.now() > giveUpAt) throw new Error(`waited too long: ${JSON.stringify(lines)}`);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }

  it('does all three tasks when the worker starts', async () => {
    const doctorId = await makeDoctor();
    const everyDay = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
      dayOfWeek,
      startTime: '10:00',
      endTime: '11:00',
    }));
    await DoctorProfile.updateOne({ userId: doctorId }, { weeklyAvailability: everyDay });
    await generateSlotsForDoctor(doctorId);
    // Nobody ran the jobs for a while, and a server stopped in the middle of a booking.
    const [stuck, ...rest] = await Slot.find({ doctorId }).sort({ start: 1 });
    await Slot.deleteMany({ _id: { $in: rest.slice(-5).map((slot) => slot._id) } });
    await Slot.updateOne(
      { _id: stuck._id },
      { status: 'booked', updatedAt: new Date(Date.now() - HOUR) },
      { timestamps: false },
    );
    const visit = await makeVisit({
      doctorId,
      patientId: await makePatient(),
      startsInMs: 48 * HOUR,
    });

    await start();
    await untilDone(3);

    const count = Object.fromEntries(done().map((line) => [line.task, line.count]));
    expect(count).toEqual({ freeTimes: 5, stuckTimes: 1, reminders: 2 });
    expect((await Slot.findById(stuck._id))!.status).toBe('free');
    expect((await reminders.getDelayed()).map((job) => job.id).sort()).toEqual([
      `${visit.id}-day`,
      `${visit.id}-hour`,
    ]);
  });

  it('does them again every night at 3:00 in India', async () => {
    await start();
    await untilDone(3);

    const plan = await jobs.getJobSchedulers();
    expect(plan.map((task) => task.key).sort()).toEqual(['freeTimes', 'reminders', 'stuckTimes']);
    const waiting = await jobs.getDelayed();
    expect(waiting).toHaveLength(3);
    for (const { next } of plan) {
      expect(next! - Date.now()).toBeLessThanOrEqual(24 * HOUR);
      expect(new Date(next!).toISOString()).toMatch(/T21:30:00.000Z$/); // 3:00 is 21:30 in UTC
    }
  });

  // The computer was off at night: starting it does the work, and does not plan everything twice.
  it('does them at every start, and still only once a night', async () => {
    await start();
    await untilDone(3);
    await start();
    await untilDone(6);

    expect(await jobs.getDelayed()).toHaveLength(3);
    expect(await jobs.getJobSchedulersCount()).toBe(3);
  });

  it('tries a task again if it fails, and does the other two anyway', async () => {
    jest
      .spyOn(Appointment, 'distinct')
      .mockRejectedValueOnce(new Error('MongoDB is away') as never);

    await start();
    await untilDone(3);

    const failed = lines.filter((line) => line.msg === 'nightly task failed');
    expect(failed).toEqual([expect.objectContaining({ task: 'stuckTimes', attempt: 1 })]);
    expect(done().at(-1)!.task).toBe('stuckTimes');
    expect(await jobs.getDelayed()).toHaveLength(3); // tomorrow as planned
  });
});
