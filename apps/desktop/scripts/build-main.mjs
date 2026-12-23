// Bundles the desktop app's main process and preload into dist/ (electron stays external; pg and @wfp/shared are bundled).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const common = {
  bundle: true, platform: 'node', format: 'cjs', target: 'node22', sourcemap: false, minify: false,
  external: ['electron', 'pg-native'], logLevel: 'warning',
  // @wfp/shared from source, so the desktop build does not depend on its dist being current.
  alias: { '@wfp/shared': path.resolve(root, '../../packages/shared/src/index.ts') },
};
await build({ ...common, entryPoints: [path.join(root, 'src/main.ts')], outfile: path.join(root, 'dist/main.js') });
await build({ ...common, entryPoints: [path.join(root, 'src/preload.ts')], outfile: path.join(root, 'dist/preload.js') });
console.log('desktop: dist/main.js, dist/preload.js');
