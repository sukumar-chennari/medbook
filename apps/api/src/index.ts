import { createApp } from './app';
import { loadEnv } from './config/env';
import { defaultRateLimits } from './config/rate-limits';
import { createReminderQueue } from './jobs/reminders';
import { createLogger } from './lib/logger';
import { createMailer } from './lib/mailer';
import { connectMongo, disconnectMongo, pingMongo } from './lib/mongo';
import { RedisRateLimitStore } from './lib/rate-limit-store';
import { createRedis, pingRedis } from './lib/redis';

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

  const app = createApp({
    logger,
    corsOrigin: env.CORS_ORIGIN,
    healthChecks: { mongo: pingMongo, redis: () => pingRedis(redis) },
    auth: {
      accessSecret: env.JWT_ACCESS_SECRET,
      accessTtlMinutes: env.ACCESS_TOKEN_TTL_MINUTES,
      refreshTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
      secureCookies: env.NODE_ENV === 'production',
    },
    rateLimitStore: new RedisRateLimitStore(limiterRedis),
    rateLimits: defaultRateLimits,
    mailer: createMailer(env.SMTP_URL, env.MAIL_FROM),
    reminders,
    trustProxyHops: env.TRUST_PROXY_HOPS,
  });

  const server = app.listen(env.PORT, () => logger.info({ port: env.PORT }, 'api listening'));

  // Docker stops containers by sending SIGTERM. We finish current requests and
  // close connections cleanly instead of being killed mid-request.
  const shutdown = (signal: string) => {
    logger.info({ signal }, 'shutting down');
    server.close(async () => {
      await Promise.allSettled([
        reminders.close(),
        disconnectMongo(),
        redis.quit(),
        limiterRedis.quit(),
      ]);
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref(); // safety net
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('fatal: failed to start api', err);
  process.exit(1);
});
