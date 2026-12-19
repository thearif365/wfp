// Creates the two database roles and the database. Safe to re-run (updates passwords).
import pg from 'pg';
import { need } from './_env.mjs';

const dbName = need('DB_NAME');
if (!/^[a-z_][a-z0-9_]*$/.test(dbName)) { console.error('DB_NAME must be lowercase letters, digits, underscores'); process.exit(1); }
const lit = (s) => `'${s.replace(/'/g, "''")}'`;

const su = new pg.Client({ connectionString: need('PG_SUPERUSER_URL') });
await su.connect();

async function role(name, password, opts) {
  const { rowCount } = await su.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [name]);
  await su.query(`${rowCount ? 'ALTER' : 'CREATE'} ROLE ${name} LOGIN PASSWORD ${lit(password)} ${opts}`);
  console.log(`${rowCount ? 'updated' : 'created'} role ${name}`);
}
// Migrator: owns tables, runs migrations/seeds, bypasses RLS. The API never connects with it.
await role('wfp_migrator', need('MIGRATOR_DB_PASSWORD'), 'NOSUPERUSER CREATEDB BYPASSRLS');
// API role: cannot bypass RLS and cannot create anything.
await role('wfp_app', need('APP_DB_PASSWORD'), 'NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE');

const exists = await su.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
if (!exists.rowCount) { await su.query(`CREATE DATABASE ${dbName} OWNER wfp_migrator`); console.log(`created database ${dbName}`); }
await su.query(`REVOKE ALL ON DATABASE ${dbName} FROM PUBLIC`);
await su.query(`GRANT CONNECT ON DATABASE ${dbName} TO wfp_app, wfp_migrator`);
await su.end();
console.log('Database setup complete.');
