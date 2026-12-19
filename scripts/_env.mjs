// Loads .env (or the file given with --env=...) from the repository root.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = process.argv.find((a) => a.startsWith('--env='))?.slice(6) ?? '.env';
dotenv.config({ path: path.join(root, file) });

// The test file must never point at real data: every database it names has to end in _test.
if (file === '.env.test') {
  const dbOf = (url) => (url ?? '').split('/').pop().split('?')[0];
  const wrong = [['DB_NAME', process.env.DB_NAME ?? ''], ...['DATABASE_URL_ADMIN', 'DATABASE_URL'].map((k) => [k, dbOf(process.env[k])])]
    .filter(([, name]) => !name.endsWith('_test'));
  if (wrong.length) {
    console.error('Stopped: .env.test must use a database whose name ends in _test, e.g. wfp_test. Nothing was changed.');
    for (const [k, name] of wrong) console.error(`  ${k} points at "${name}"`);
    process.exit(1);
  }
}

export { root };
export const need = (k) => {
  if (!process.env[k]) { console.error(`Missing ${k} in ${file}`); process.exit(1); }
  return process.env[k];
};
