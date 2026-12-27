import { createApp } from './app';
import { loadEnv } from './config/env';
import { defaultRateLimits } from './config/rate-limits';
import { createReminderQueue } from './jobs/reminders';
import { createLogger } from './lib/logger';
import { createMailer } from './lib/mailer';
import { connectMongo, disconnectMongo, pingMongo } from './lib/mongo';
import { RedisRateLimitStore } from './lib/rate-limit-store';
import { createRedis, pingRedis } from './lib/redis';
import { createDoorbell } from './live/doorbell';
import { createLiveServer } from './live/server';

async function main(): Promise<void> {
  const env = loadEnv();
  const logger = createLogger(env.LOG_LEVEL, env.NODE_ENV);

  await connectMongo(env.MONGO_URI);
  logger.info('mongo connected');
  const redis = createRedis(env.REDIS_URL, logger);
  // The rate limiter gets its OWN connection that never queues commands while Redis is
  // unreachable. With the default queue, a login made during an outage waits for Redis to
  // come back, and its count is added late, when it no longer means anything. Without the
  // queue the call fails at once and the limiter fails open immediately.
  const limiterRedis = createRedis(env.REDIS_URL, logger, { enableOfflineQueue: false });

  // The API only plans reminders. Sending them is the job of src/worker.ts.
  const reminders = createReminderQueue(env.REDIS_URL, logger);

  // Rings when something changed for somebody (live/doorbell.ts explains the way of a ring).
  const doorbell = createDoorbell(env.REDIS_URL, logger);

  const auth = {
    accessSecret: env.JWT_ACCESS_SECRET,
    accessTtlMinutes: env.ACCESS_TOKEN_TTL_MINUTES,
    refreshTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
    secureCookies: env.NODE_ENV === 'production',
    publicPath: env.PUBLIC_PATH,
  };
  const app = createApp({
    logger,
    corsOrigin: env.CORS_ORIGIN,
    healthChecks: { mongo: pingMongo, redis: () => pingRedis(redis) },
    auth,
    rateLimitStore: new RedisRateLimitStore(limiterRedis),
    rateLimits: defaultRateLimits,
    mailer: createMailer(env.SMTP_URL, env.MAIL_FROM),
    reminders,
    doorbell,
    trustProxyHops: env.TRUST_PROXY_HOPS,
  });

  const server = app.listen(env.PORT, () => logger.info({ port: env.PORT }, 'api listening'));

  // The live connections use the same port as the API. null = never give up listening to Redis:
  // after an outage the rings come in again by themselves.
  const listener = createRedis(env.REDIS_URL, logger, { maxRetriesPerRequest: null });
  const live = createLiveServer(server, { auth, redis: { commands: redis, listener } });

  // Docker stops containers by sending SIGTERM. We finish current requests and
  // close connections cleanly instead of being killed mid-request.
  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'shutting down');
    setTimeout(() => process.exit(1), 10_000).unref(); // safety net
    // Hangs up on every browser and then closes the server too. (Closing only the server would wait
    // for the browsers to leave, and they never do.) They connect again by themselves.
    await live.close();
    doorbell.close();
    await Promise.allSettled([
      reminders.close(),
      disconnectMongo(),
      redis.quit(),
      listener.quit(),
      limiterRedis.quit(),
    ]);
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('fatal: failed to start api', err);
  process.exit(1);
});
