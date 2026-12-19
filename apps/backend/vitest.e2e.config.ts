import { defineConfig } from 'vitest/config';

// Click-through tests: a real browser (Edge or Chrome already on the PC) drives the built web app, served by the API
// on a free port, against the test database from .env.test. Needs `pnpm build` first. Run: pnpm --filter @wfp/backend test:e2e
export default defineConfig({
  test: {
    environment: 'node',
    env: { NODE_ENV: 'test' },
    include: ['tests-e2e/**/*.e2e.ts'],
    setupFiles: ['./tests/db-guard.ts'],
    fileParallelism: false,
    testTimeout: 60000,
    hookTimeout: 120000,
  },
});
