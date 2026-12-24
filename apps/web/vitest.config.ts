import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Only for the tests. Not in vite.config.ts, so that running and building the app never needs the
// test tools.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom', // a pretend browser page inside Node, so no real browser is needed
    include: ['tests/**/*.test.{ts,tsx}'],
    setupFiles: ['./tests/setup.ts'],
    // Limits for a slow computer, see `asyncUtilTimeout` in tests/setup.ts.
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // The computer running the tests is "in New York". The screens must still show Indian time.
    env: { TZ: 'America/New_York' },
  },
});
