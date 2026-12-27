import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from 'vitest';
import { useAuthStore } from '../src/stores/auth';
import { NOW, server, unanswered } from './helpers/fake-api';
import { sockets } from './helpers/fake-socket';

vi.mock('socket.io-client', () => import('./helpers/fake-socket'));

// Runs before every test file: what all tests need, and a clean start for each one.

// How long `findBy...` keeps looking before it gives up. The usual 1 second is too short on a busy
// computer, and then a good test fails now and then. It is a limit, not a wait: a test goes on as
// soon as it finds what it looks for.
configure({ asyncUtilTimeout: 15_000 });

// The requests that are on their way right now.
const onTheWay = new Set<Promise<unknown>>();

beforeAll(() => {
  server.listen();
  const send = globalThis.fetch;
  globalThis.fetch = (...request) => {
    const answer = send(...request);
    onTheWay.add(answer);
    void answer.catch(() => undefined).finally(() => onTheWay.delete(answer));
    return answer;
  };

  // Three things jsdom does not have. The pretend screen is 1280 pixels (80rem) wide.
  window.scrollTo = () => undefined;
  window.matchMedia = (query) =>
    ({
      matches: 80 >= Number(/min-width: (\d+)rem/.exec(query)?.[1]),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }) as unknown as MediaQueryList;
  addPopovers();
});

// A small copy of the browser's popover: a button opens and closes its panel, and the panel says so
// with a "toggle" event. (jsdom does hide a closed panel, but it has no way to open one.)
function addPopovers() {
  const open = new WeakSet<Element>();
  const toggle = (panel: HTMLElement, show: boolean) => {
    if (open.has(panel) === show) return;
    if (show) open.add(panel);
    else open.delete(panel);
    panel.style.display = show ? 'block' : '';
    const newState = show ? 'open' : 'closed';
    panel.dispatchEvent(Object.assign(new Event('toggle'), { newState }));
  };
  HTMLElement.prototype.hidePopover = function () {
    toggle(this, false);
  };
  document.addEventListener('click', ({ target }) => {
    const button = (target as Element).closest('[popovertarget]');
    const panel = button && document.getElementById(button.getAttribute('popovertarget')!);
    if (panel) toggle(panel, !open.has(panel));
  });
}

beforeEach(() => {
  // "Today" is always the same Thursday, so the tests give the same result on any day.
  // Only the date is fake: timers keep running, because the screens wait for real answers.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) });
});

afterEach(async () => {
  cleanup(); // take the page away
  // A test can be done before all its requests are. Let them finish, or they end up in the next test.
  do {
    await Promise.allSettled(onTheWay);
    await new Promise((done) => setTimeout(done)); // one answer may start another request
  } while (onTheWay.size > 0);
  sockets.length = 0;
  server.resetHandlers(); // forget the answers this test prepared
  useAuthStore.setState({ status: 'loading', user: null, accessToken: null });
  vi.useRealTimers();
  expect(unanswered.splice(0), 'requests this test prepared no answer for').toEqual([]);
});

afterAll(() => server.close());
