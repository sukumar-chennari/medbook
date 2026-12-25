import { Emitter } from '@socket.io/redis-emitter';
import type { Logger } from '../lib/logger';
import { createRedis } from '../lib/redis';

// LIVE UPDATES, in three parts:
//
//   1. doorbell.ts  the API or the worker rings: "something changed for these people"
//   2. Redis        carries the ring to every copy of the API
//   3. server.ts    each copy passes it on to the browsers that are connected to it
//
// Why through Redis? The worker has no browsers connected to it, and with two copies of the API the
// person may be connected to the other one.

// The name of the ring. It has no content on purpose: the browser then asks the normal endpoints,
// which check who is asking. So nothing private travels here, and there is one set of rules.
export const RING = 'changed';
export const roomOf = (userId: string) => `user:${userId}`;

export interface Doorbell {
  ring(userIds: string[]): void;
}

export function createDoorbell(redisUrl: string, logger: Logger): Doorbell & { close(): void } {
  // Its own connection that does not save rings for later: when Redis is back after ten minutes,
  // an old ring helps nobody. The browser looks by itself now and then.
  const redis = createRedis(redisUrl, logger, { enableOfflineQueue: false });
  const emitter = new Emitter({
    // The Emitter sends and never looks at the answer. If Redis is away, that is an error nobody
    // handles, and Node stops the whole program for it. So we handle it here.
    publish: (channel: string, message: Buffer) =>
      redis
        .publish(channel, message)
        .catch((err: Error) => logger.warn({ err: err.message }, 'live update not sent')),
  });

  return {
    ring(userIds) {
      if (userIds.length === 0) return; // careful: to([]) means "everybody"
      emitter.to(userIds.map(roomOf)).emit(RING);
    },
    close: () => redis.disconnect(), // also stops it from trying again, if Redis is away
  };
}
