import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import { useAuthStore } from '../src/stores/auth';
import { NOW, server } from './helpers/fake-api';

// Runs before every test file: what all tests need, and a clean start for each one.

// How long `findBy...` keeps looking before it gives up. The usual 1 second is too short on a busy
// computer, and then a good test fails now and then. It is a limit, not a wait: a test goes on as
// soon as it finds what it looks for.
configure({ asyncUtilTimeout: 5_000 });

beforeAll(() => {
  // A request no test prepared an answer for is a mistake: report it, never go to a real server.
  server.listen({ onUnhandledFrame: 'error' });

  // Two things jsdom does not have. The pretend screen is 1280 pixels (80rem) wide.
  window.scrollTo = () => undefined;
  window.matchMedia = (query) =>
    ({
      matches: 80 >= Number(/min-width: (\d+)rem/.exec(query)?.[1]),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }) as unknown as MediaQueryList;
});

beforeEach(() => {
  // "Today" is always the same Thursday, so the tests give the same result on any day.
  // Only the date is fake: timers keep running, because the screens wait for real answers.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) });
});

afterEach(() => {
  cleanup(); // take the page away
  server.resetHandlers(); // forget the answers this test prepared
  useAuthStore.setState({ status: 'loading', user: null, accessToken: null });
  vi.useRealTimers();
});

afterAll(() => server.close());
