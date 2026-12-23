import { defineConfig } from 'vitest/config';

// local.test starts a real PostgreSQL (this computer's install) in a temp folder, with a throw-away database name.
export default defineConfig({ test: { testTimeout: 180_000, hookTimeout: 180_000, include: ['tests/**/*.test.ts'], env: { WFP_KIT_DB_NAME: 'wfp_desktop_test' } } });
