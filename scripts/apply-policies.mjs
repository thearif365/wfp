// Applies database/policies/*.sql in name order as the table owner. Every file is safe to re-run.
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { root, need } from './_env.mjs';

const dir = path.join(root, 'database', 'policies');
const client = new pg.Client({ connectionString: need('DATABASE_URL_ADMIN') });
await client.connect();
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
  await client.query(fs.readFileSync(path.join(dir, f), 'utf8'));
  console.log(`applied ${f}`);
}
await client.end();
console.log('Policies active.');
