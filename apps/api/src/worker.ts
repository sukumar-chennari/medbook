import { writeFileSync } from 'node:fs';
import { loadWorkerEnv } from './config/env';
import { createNightlyWorker } from './jobs/nightly';
import { createReminderWorker } from './jobs/reminders';
import { createLogger } from './lib/logger';
import { createMailer } from './lib/mailer';
import { connectMongo, disconnectMongo, pingMongo } from './lib/mongo';
import { createRedis, pingRedis } from './lib/redis';
import { createDoorbell } from './live/doorbell';

// The second program in this folder. It answers no requests: it waits for jobs in Redis and does
// them. It runs in its own container, so a slow mail server never slows a booking down.

const HEARTBEAT_FILE = '/tmp/worker-healthy';

async function main(): Promise<void> {
  const env = loadWorkerEnv();
  const logger = createLogger(env.LOG_LEVEL, env.NODE_ENV);

  await connectMongo(env.MONGO_URI);
  // null = never give up on a command. Waiting for the next job can take hours, and BullMQ insists.
  const redis = createRedis(env.REDIS_URL, logger, { maxRetriesPerRequest: null });

  // No browser is connected to the worker. It rings, and the API passes that on.
  const doorbell = createDoorbell(env.REDIS_URL, logger);

  const reminders = createReminderWorker(redis, logger, {
    doorbell,
    mailer: createMailer(env.SMTP_URL, env.MAIL_FROM),
    webUrl: env.CORS_ORIGIN,
  });
  const nightly = createNightlyWorker(redis, logger);

  // The worker has no web address, so Docker's health check looks at the age of this file.
  // It is only refreshed while MongoDB and Redis answer.
  const beat = async () => {
    const answers = await Promise.all([pingMongo(), pingRedis(redis)]);
    if (answers.every(Boolean)) writeFileSync(HEARTBEAT_FILE, '');
  };
  void beat();
  const heartbeat = setInterval(() => void beat(), 15_000);

  logger.info('worker started, waiting for jobs');

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'worker shutting down');
    clearInterval(heartbeat);
    // Safety net. A job that is cut off here is picked up again later.
    setTimeout(() => process.exit(1), 9_000).unref();
    // Lets the emails that are being sent, and a nightly task that is running, finish first.
    await Promise.all([reminders.close(), nightly.close()]);
    doorbell.close();
    await Promise.allSettled([disconnectMongo(), redis.quit()]);
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  // Last, because it waits for Redis. Reminders and shutting down must work in the meantime.
  await nightly.schedule();
}

main().catch((err) => {
  console.error('fatal: failed to start worker', err);
  process.exit(1);
});
