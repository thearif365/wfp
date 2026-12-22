import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/** Writes dist/sw.js (from sw/sw.js) with every file of the build, so the app opens on a phone without internet. */
function offlineApp(): Plugin {
  return {
    name: 'wfp-offline-app',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle).filter((f) => f !== 'index.html' && !f.endsWith('.map')).map((f) => `/${f}`).sort();
      for (const extra of ['/icon-192.png', '/icon-512.png', '/apple-touch-icon.png']) files.push(extra);
      const version = createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 12);
      const source = readFileSync(r('./sw/sw.js'), 'utf8').replace("'__VERSION__'", JSON.stringify(version)).replace('__FILES__', JSON.stringify(files));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

// The web app talks to the API through the /api proxy (no CORS problems in development).
export default defineConfig({
  plugins: [react(), offlineApp()],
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
