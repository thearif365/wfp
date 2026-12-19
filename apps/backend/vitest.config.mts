import { defineConfig } from 'vitest/config';

// Tests run against the real PostgreSQL test database from .env.test (never the dev database).
export default defineConfig({
  test: {
    environment: 'node',
    env: { NODE_ENV: 'test' },
    setupFiles: ['./tests/db-guard.ts'],
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
