import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { App } from '../../src/App';
import { createQueryClient } from '../../src/lib/query-client';
import type { User } from '../../src/stores/auth';
import { answer, failure } from './fake-api';

// Opens the whole app at an address, as if somebody typed it into the browser. The app then asks
// the API "am I logged in?", and `as` decides the answer. Returns a pretend person who can click
// and type.
export function openApp(path: string, { as }: { as?: User } = {}) {
  answer('POST /auth/refresh', () =>
    as ? { user: as, accessToken: 'token-1' } : failure(401, 'UNAUTHORIZED', 'Please log in'),
  );
  render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}
