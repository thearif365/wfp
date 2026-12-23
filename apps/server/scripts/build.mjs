// Bundles the server kit's helper into dist/manage.js (pg and @wfp/shared included; runs with plain Node.js).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
await build({
  entryPoints: [path.join(root, 'src/manage.ts')], outfile: path.join(root, 'dist/manage.js'),
  bundle: true, platform: 'node', format: 'cjs', target: 'node20', external: ['pg-native'], logLevel: 'warning',
  alias: { '@wfp/shared': path.resolve(root, '../../packages/shared/src/index.ts') },
});
console.log('server kit: dist/manage.js');
