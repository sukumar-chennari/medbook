import { act } from '@testing-library/react';

// Stands in for `socket.io-client` in every test (see setup.ts), so that none can connect to an API
// that happens to run on this computer. A test plays the server with `fire`.
type Listener = (...args: unknown[]) => void;

class FakeSocket {
  active = true; // "I will try again by myself"
  closed = false;
  private listeners: [string, Listener][] = [];
  readonly url: string;
  readonly options: { path: string; auth: { token: string }; transports: string[] };

  constructor(url: string, options: FakeSocket['options']) {
    this.url = url;
    this.options = options;
  }
  on(name: string, listener: Listener) {
    this.listeners.push([name, listener]);
  }
  off() {
    this.listeners = [];
  }
  close() {
    this.closed = true;
    this.active = false;
    this.tell('disconnect'); // the real one says so too, when you hang up yourself
  }
  fire(name: string, { active = true } = {}) {
    this.active = active;
    act(() => this.tell(name));
  }
  private tell(name: string) {
    this.listeners.filter(([n]) => n === name).forEach(([, listener]) => listener());
  }
}

export const sockets: FakeSocket[] = [];

export function io(url: string, options: FakeSocket['options']) {
  const socket = new FakeSocket(url, options);
  sockets.push(socket);
  return socket;
}
