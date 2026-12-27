import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Redis } from 'ioredis';
import pino from 'pino';
import { io as connect, type Socket } from 'socket.io-client';
import { createDoorbell, RING } from '../src/live/doorbell';
import { createLiveServer } from '../src/live/server';
import { signAccessToken } from '../src/services/token.service';
import { testAuthConfig } from './helpers/config';

// The whole way of a ring through a REAL Redis: from a program without browsers (the worker) to
// browsers that are connected to two different copies of the API. Runs in Docker and on GitHub.
const url = process.env.TEST_REDIS_URL;
const withRedis = url ? describe : describe.skip;

withRedis('live updates (real Redis)', () => {
  const cleanUp: (() => unknown)[] = [];
  afterEach(async () => {
    for (const close of cleanUp.splice(0).reverse()) await close();
  });

  async function startCopy(): Promise<string> {
    const http = createServer();
    const [commands, listener] = [new Redis(url!), new Redis(url!)];
    const live = createLiveServer(http, { auth: testAuthConfig, redis: { commands, listener } });
    await new Promise<void>((ready) => http.listen(0, ready));
    cleanUp.push(async () => {
      await live.close();
      await Promise.all([commands.quit(), listener.quit()]);
    });
    return `http://localhost:${(http.address() as AddressInfo).port}`;
  }

  async function openBrowser(address: string, id: string) {
    const token = signAccessToken({ id, role: 'patient' }, testAuthConfig);
    const browser: Socket = connect(address, { transports: ['websocket'], auth: { token } });
    cleanUp.push(() => browser.close());
    const rings: unknown[][] = [];
    browser.on(RING, (...content: unknown[]) => rings.push(content));
    await new Promise<void>((ready) => browser.on('connect', ready));
    return () => rings;
  }

  async function startWorker() {
    const doorbell = createDoorbell(url!, pino({ level: 'silent' }));
    cleanUp.push(() => doorbell.close());
    await new Promise((resolve) => setTimeout(resolve, 300)); // connected to Redis
    return doorbell;
  }

  it('reaches each person once, whichever copy they are connected to', async () => {
    const [first, second] = await Promise.all([startCopy(), startCopy()]);
    const asha = await openBrowser(first, 'asha');
    const anika = await openBrowser(second, 'anika');
    const stranger = await openBrowser(second, 'ravi');
    const doorbell = await startWorker();

    doorbell.ring(['asha', 'anika']);
    await new Promise((resolve) => setTimeout(resolve, 300));

    // One ring each, and it has no content.
    expect([asha(), anika(), stranger()]).toEqual([[[]], [[]], []]);
  });

  it('reaches nobody when there is nobody to tell', async () => {
    const asha = await openBrowser(await startCopy(), 'asha');
    const doorbell = await startWorker();

    doorbell.ring([]);
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(asha()).toEqual([]);
  });
});
