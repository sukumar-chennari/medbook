import { loadWorkerEnv } from '../config/env';
import { nightlyTasks, type NightlyTask } from '../jobs/nightly';
import { createLogger } from '../lib/logger';
import { connectMongo, disconnectMongo } from '../lib/mongo';
import { createRedis } from '../lib/redis';

// Does the nightly tasks right now and shows what they changed (`make nightly`). The worker does
// them by itself every night, so this is only for trying them out, or when you cannot wait.
const LABELS: Record<NightlyTask, string> = {
  freeTimes: 'free times added',
  stuckTimes: 'stuck times repaired',
  reminders: 'missing reminders added',
};

async function main(): Promise<void> {
  const env = loadWorkerEnv();
  const redis = createRedis(env.REDIS_URL, createLogger(env.LOG_LEVEL, env.NODE_ENV));
  const tasks = nightlyTasks(redis);
  await connectMongo(env.MONGO_URI);
  try {
    for (const [task, run] of Object.entries(tasks.run)) {
      console.log(`${LABELS[task as NightlyTask]}: ${await run()}`);
    }
  } finally {
    await tasks.close();
    redis.disconnect();
    await disconnectMongo();
  }
}

main().catch((err) => {
  console.error('nightly tasks failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
