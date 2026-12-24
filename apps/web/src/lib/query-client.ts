import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './api';

// In its own file so that the tests use exactly the same rules as the real app.
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000, // treat data as fresh for 30 s, so going back to a page is instant
        // Retrying a 4xx (bad input, not allowed) can never help. Retry only network/server hiccups.
        retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2,
      },
    },
  });
}
