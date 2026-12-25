import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import jwt from 'jsonwebtoken';
import pino from 'pino';
import type { Server } from 'socket.io';
import { io as connect, type Socket } from 'socket.io-client';
import { createDoorbell, RING, roomOf } from '../src/live/doorbell';
import { createLiveServer } from '../src/live/server';
import { testAuthConfig } from './helpers/config';

// A real server and real connections, just without Redis (see live.redis.test.ts for that part).
let http: HttpServer;
let live: Server;
let url: string;
const browsers: Socket[] = [];
let doorbell: ReturnType<typeof createDoorbell> | undefined;

beforeEach(async () => {
  http = createServer();
  live = createLiveServer(http, { auth: testAuthConfig });
  await new Promise<void>((ready) => http.listen(0, ready));
  url = `http://localhost:${(http.address() as AddressInfo).port}`;
});
afterEach(async () => {
  browsers.splice(0).forEach((browser) => browser.close());
  doorbell?.close(); // here, so that a failed test does not leave it trying forever
  await live.close();
});

const tokenOf = (userId: string, { secret = testAuthConfig.accessSecret, seconds = 900 } = {}) =>
  jwt.sign({ role: 'patient' }, secret, { subject: userId, expiresIn: seconds });

// Opens a connection and waits for the answer: "connected", or why not.
async function open(token: unknown) {
  const browser = connect(url, { transports: ['websocket'], auth: { token }, reconnection: false });
  browsers.push(browser);
  const rings: unknown[][] = [];
  browser.on(RING, (...content: unknown[]) => rings.push(content));
  const answer = await new Promise<string>((resolve) => {
    browser.on('connect', () => resolve('connected'));
    browser.on('connect_error', (err) => resolve(err.message));
  });
  return { browser, rings, answer };
}
const aMoment = () => new Promise((resolve) => setTimeout(resolve, 100));

describe('who may connect', () => {
  it('somebody with a valid token', async () => {
    expect((await open(tokenOf('asha'))).answer).toBe('connected');
  });

  it.each([
    ['no token', undefined, 'Access token is invalid'],
    ['nonsense', 'nonsense', 'Access token is invalid'],
    ['something that is not even text', { $gt: '' }, 'Access token is invalid'],
    ['a forged one', tokenOf('asha', { secret: 'x'.repeat(32) }), 'Access token is invalid'],
    ['an old one', tokenOf('asha', { seconds: -1 }), 'Access token has expired'],
  ])('not with %s', async (_name, token, why) => {
    expect((await open(token)).answer).toBe(why);
    expect(live.of('/').sockets.size).toBe(0);
  });

  it('only over a WebSocket', async () => {
    expect((await fetch(`${url}/socket.io/?EIO=4&transport=polling`)).status).toBe(400);
  });
});

describe('a live connection', () => {
  it('hears the rings for its own person, without any content', async () => {
    const [phone, laptop, stranger] = await Promise.all(
      ['asha', 'asha', 'ravi'].map((who) => open(tokenOf(who))),
    );

    live.to(roomOf('asha')).emit(RING);
    await aMoment();

    expect([phone.rings, laptop.rings, stranger.rings]).toEqual([[[]], [[]], []]);
  });

  it('ends when the token runs out', async () => {
    const { browser } = await open(tokenOf('asha', { seconds: 1 }));

    const why = await new Promise((resolve) => browser.on('disconnect', resolve));

    expect(why).toBe('io server disconnect');
  });

  it('ends when somebody sends more than a token', async () => {
    const { browser } = await open(tokenOf('asha'));
    const ended = new Promise((resolve) => browser.on('disconnect', resolve));

    browser.emit('anything', 'x'.repeat(5_000));

    expect(await ended).toBe('transport close');
  });
});

describe('ringing', () => {
  it('while Redis is away is written in the log, and is no reason to crash', async () => {
    const lines: string[] = [];
    const logger = pino({ level: 'warn' }, { write: (line: string) => void lines.push(line) });
    doorbell = createDoorbell('redis://127.0.0.1:1', logger);

    doorbell.ring(['asha']);
    await aMoment();

    expect(lines.join('')).toContain('live update not sent');
    expect(lines.join('')).not.toContain('asha');
  });
});
