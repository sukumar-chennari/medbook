import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  admin,
  answer,
  API,
  doctor,
  failure,
  NOW,
  pageOf,
  patient,
  visit,
  type Call,
} from './helpers/fake-api';
import { liveAddress } from '../src/lib/useDoorbell';
import { sockets } from './helpers/fake-socket';
import { openApp } from './helpers/open-app';

// The live connection: the server rings, and the app looks what is new.

let unread: number;
let looks: Call[];
beforeEach(() => {
  unread = 0;
  looks = answer('GET /notifications', () => ({ unread, notifications: [] }));
});
const bell = (name: string) => screen.findByRole('button', { name });
const socket = async () => {
  await waitFor(() => expect(sockets.length).toBeGreaterThan(0));
  return sockets[sockets.length - 1];
};

describe('the live connection', () => {
  it('is opened with the access token of the person', async () => {
    answer('GET /appointments', () => pageOf('appointments', []));
    openApp('/appointments', { as: patient });

    expect(await socket()).toMatchObject({
      url: API,
      options: { path: '/socket.io', auth: { token: 'token-1' }, transports: ['websocket'] },
    });
    expect(sockets).toHaveLength(1);
  });

  it('finds the API on a laptop and on the live site, where it is under /api', () => {
    expect(liveAddress('http://localhost:4000', 'http://localhost:5173/')).toEqual({
      origin: 'http://localhost:4000',
      path: '/socket.io',
    });
    expect(liveAddress('/api', 'https://medbook.example/appointments')).toEqual({
      origin: 'https://medbook.example',
      path: '/api/socket.io',
    });
  });

  it('is not opened for a visitor', async () => {
    openApp('/login');
    await screen.findByRole('heading', { name: 'Log in' });
    expect(sockets).toHaveLength(0);
  });

  it('is not opened for an admin, who has no bell', async () => {
    answer('GET /admin/stats', () => failure(400, 'BROKEN', 'No numbers'));
    openApp('/admin', { as: admin });
    await screen.findByRole('button', { name: /Account and theme/ });
    expect(sockets).toHaveLength(0);
  });

  it('brings a new message and a new visit to the screen at once', async () => {
    const visits = [visit(24, '11:00', { doctor: undefined, patient: { id: 'p1', name: 'Asha' } })];
    answer('GET /appointments', () => pageOf('appointments', visits));
    openApp('/appointments', { as: doctor });
    await screen.findByText('Asha');
    await bell('Notifications');

    visits.push(visit(24, '12:00', { doctor: undefined, patient: { id: 'p2', name: 'Ravi' } }));
    unread = 1;
    (await socket()).fire('changed');

    await bell('Notifications, 1 new');
    expect(await screen.findByText('Ravi')).toBeInTheDocument();
  });

  it('looks after every connect, because nobody could ring before', async () => {
    answer('GET /appointments', () => pageOf('appointments', []));
    openApp('/appointments', { as: patient });
    await bell('Notifications');

    unread = 2;
    (await socket()).fire('connect');

    await bell('Notifications, 2 new');
  });

  it('asks every minute without a connection, and seldom with one', async () => {
    // The interval timer stands still too, so here it is vi.waitFor: the usual one needs that timer.
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: new Date(NOW) });
    answer('GET /appointments', () => pageOf('appointments', []));
    openApp('/appointments', { as: patient });
    await screen.findByText('Nothing here yet'); // the first answer is there
    expect(looks).toHaveLength(1);
    const connection = await socket();

    connection.fire('connect');
    await vi.waitFor(() => expect(looks).toHaveLength(2));
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    expect(looks).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(61_000);
    await vi.waitFor(() => expect(looks).toHaveLength(3));

    connection.fire('disconnect'); // the network is gone; Socket.IO tries again by itself
    expect(looks).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(61_000);
    await vi.waitFor(() => expect(looks).toHaveLength(4));
  });

  it.each(['disconnect', 'connect_error'])(
    'comes back with a new token when the old one ran out (%s)',
    async (event) => {
      answer('GET /appointments', () => pageOf('appointments', []));
      openApp('/appointments', { as: patient });
      await screen.findByText('Nothing here yet');
      const old = await socket();
      old.fire('connect');
      await waitFor(() => expect(looks).toHaveLength(2));
      answer('GET /notifications', ({ token }) =>
        token === 'Bearer token-2'
          ? { unread: 3, notifications: [] }
          : failure(401, 'TOKEN_EXPIRED', 'Access token has expired'),
      );
      answer('POST /auth/refresh', () => ({ user: patient, accessToken: 'token-2' }));

      old.fire(event, { active: false }); // the API said no

      await bell('Notifications, 3 new');
      await waitFor(() => expect(sockets).toHaveLength(2));
      expect(sockets[1].options.auth.token).toBe('token-2');
      expect(old.closed).toBe(true);
    },
  );

  it('is closed after logging out', async () => {
    answer('GET /appointments', () => pageOf('appointments', []));
    answer('POST /auth/logout', () => ({}));
    const person = openApp('/appointments', { as: patient });
    const connection = await socket();
    await screen.findByText('Nothing here yet');

    await person.click(await screen.findByRole('button', { name: /Account and theme/ }));
    await person.click(screen.getByText('Log out'));

    await screen.findByRole('heading', { name: 'Log in' });
    expect(connection.closed).toBe(true);
    expect(sockets).toHaveLength(1);
    expect(looks).toHaveLength(1); // and nobody asks for messages any more
  });
});
