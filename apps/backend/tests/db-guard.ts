// Refuses to run tests against anything but a *_test database, so tests can never touch real data.
import '../src/config/env';

const url = process.env.DATABASE_URL ?? '';
const name = url.split('/').pop()?.split('?')[0] ?? '';
if (!name.endsWith('_test')) {
  throw new Error(`Tests must use a database whose name ends in _test (got "${name}"). Check .env.test.`);
}
