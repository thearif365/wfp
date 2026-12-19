import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// The web app talks to the API through the /api proxy (no CORS problems in development).
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      { find: '@wfp/shared', replacement: r('../../packages/shared/src/index.ts') },
      { find: '@', replacement: r('./src') },
    ],
  },
  server: {
    host: '127.0.0.1',
    port: 5283,
    strictPort: true,
    proxy: {
      '/api': { target: process.env.API_URL ?? 'http://localhost:4320', changeOrigin: false },
      '/health': { target: process.env.API_URL ?? 'http://localhost:4320', changeOrigin: false },
    },
  },
  preview: { port: 5283 },
  test: { environment: 'jsdom', setupFiles: ['./src/test/setup.ts'], css: false },
});
