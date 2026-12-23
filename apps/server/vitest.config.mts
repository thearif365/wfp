import { defineConfig } from 'vitest/config';

// manage.test starts a real PostgreSQL from this computer's install: give it time.
export default defineConfig({ test: { testTimeout: 180_000, hookTimeout: 180_000, include: ['tests/**/*.test.ts'] } });
