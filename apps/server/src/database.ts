import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import pg from 'pg';

/**
 * The server's own PostgreSQL. The program files come in the kit (runtime\pgsql: initdb, pg_ctl, postgres); the data
 * lives in data\pgdata. It listens on 127.0.0.1 only: other computers reach the data through the API, never the database.
 *
 * Same two roles as a developer's copy (scripts/db-setup.mjs): wfp_migrator owns the tables and runs updates, policies
 * and the starting data; wfp_app is what the API uses and cannot bypass row-level security.
 */
export interface DbSecrets { superPassword: string; migratorPassword: string; appPassword: string }
/** 'wfp' on a server. The kit's own test names a throw-away one (WFP_KIT_DB_NAME=wfp_kit_test). */
export const DB_NAME = (() => {
  const n = process.env.WFP_KIT_DB_NAME || 'wfp';
  if (!/^[a-z_][a-z0-9_]*$/.test(n)) throw new Error('WFP_KIT_DB_NAME: lowercase letters, digits, underscores.');
  return n;
})();
export const MIGRATOR = 'wfp_migrator';
export const APP_ROLE = 'wfp_app';

export const newSecret = (bytes = 24) => crypto.randomBytes(bytes).toString('base64url');
export const newDbSecrets = (): DbSecrets => ({ superPassword: newSecret(), migratorPassword: newSecret(), appPassword: newSecret() });

const exe = (bin: string, name: string) => path.join(bin, process.platform === 'win32' ? `${name}.exe` : name);
const url = (user: string, password: string, port: number, db = DB_NAME) => `postgresql://${user}:${encodeURIComponent(password)}@127.0.0.1:${port}/${db}`;

export const appUrl = (s: DbSecrets, port: number) => url(APP_ROLE, s.appPassword, port);
export const migratorUrl = (s: DbSecrets, port: number) => url(MIGRATOR, s.migratorPassword, port);
const superUrl = (s: DbSecrets, port: number, db = 'postgres') => url('postgres', s.superPassword, port, db);

/** True when something already listens on the port (another PostgreSQL, another program, …). */
export function portInUse(port: number, host = '127.0.0.1'): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(true));
    s.once('listening', () => s.close(() => resolve(false)));
    s.listen(port, host);
  });
}

export const isInitialised = (dataDir: string) => fs.existsSync(path.join(dataDir, 'PG_VERSION'));

/** Creates the database cluster (once). The superuser password is set here and kept only in config\database.env. */
export function initCluster(bin: string, dataDir: string, s: DbSecrets) {
  fs.mkdirSync(path.dirname(dataDir), { recursive: true });
  const pwFile = path.join(path.dirname(dataDir), `.pw-${process.pid}`);
  fs.writeFileSync(pwFile, s.superPassword, { mode: 0o600 });
  try {
    const r = spawnSync(exe(bin, 'initdb'), ['-D', dataDir, '-U', 'postgres', `--pwfile=${pwFile}`, '-E', 'UTF8', '--locale=C', '-A', 'scram-sha-256'], { encoding: 'utf8', windowsHide: true });
    if (r.status !== 0) throw new Error(`The database could not be created: ${(r.stderr || r.stdout || r.error?.message || '').trim().split('\n').pop()}`);
  } finally {
    fs.rmSync(pwFile, { force: true });
  }
}

async function withClient<T>(connectionString: string, fn: (c: pg.Client) => Promise<T>) {
  const c = new pg.Client({ connectionString });
  await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}

/** The two roles and the database, as scripts/db-setup.mjs does for a developer. Safe to re-run. */
export async function ensureRolesAndDatabase(s: DbSecrets, port: number) {
  await withClient(superUrl(s, port), async (c) => {
    const lit = (v: string) => `'${v.replace(/'/g, "''")}'`;
    const role = async (name: string, password: string, opts: string) => {
      const { rowCount } = await c.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [name]);
      await c.query(`${rowCount ? 'ALTER' : 'CREATE'} ROLE ${name} LOGIN PASSWORD ${lit(password)} ${opts}`);
    };
    await role(MIGRATOR, s.migratorPassword, 'NOSUPERUSER CREATEDB BYPASSRLS');
    await role(APP_ROLE, s.appPassword, 'NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE');
    if (!(await c.query('SELECT 1 FROM pg_database WHERE datname = $1', [DB_NAME])).rowCount) await c.query(`CREATE DATABASE ${DB_NAME} OWNER ${MIGRATOR}`);
    await c.query(`REVOKE ALL ON DATABASE ${DB_NAME} FROM PUBLIC`);
    await c.query(`GRANT CONNECT ON DATABASE ${DB_NAME} TO ${APP_ROLE}, ${MIGRATOR}`);
  });
}

/** Migration folders in order (database/migrations/<stamp>_<name>/migration.sql). */
export function listMigrations(dir: string) {
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(dir, d.name, 'migration.sql')))
    .map((d) => d.name).sort()
    .map((name) => {
      const sql = fs.readFileSync(path.join(dir, name, 'migration.sql'), 'utf8');
      return { name, sql, checksum: crypto.createHash('sha256').update(sql).digest('hex') };
    });
}

/**
 * Applies the migrations not applied yet, each in its own transaction, and records them in Prisma's own table
 * (_prisma_migrations), so `prisma migrate deploy` and this runner agree on what is done.
 */
export async function migrate(connectionString: string, migrationsDir: string) {
  return withClient(connectionString, async (c) => {
    await c.query(`CREATE TABLE IF NOT EXISTS _prisma_migrations (
      id VARCHAR(36) PRIMARY KEY NOT NULL, checksum VARCHAR(64) NOT NULL, finished_at TIMESTAMPTZ, migration_name VARCHAR(255) NOT NULL,
      logs TEXT, rolled_back_at TIMESTAMPTZ, started_at TIMESTAMPTZ NOT NULL DEFAULT now(), applied_steps_count INTEGER NOT NULL DEFAULT 0)`);
    const done = new Set((await c.query<{ migration_name: string }>('SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL')).rows.map((r) => r.migration_name));
    const applied: string[] = [];
    for (const m of listMigrations(migrationsDir)) {
      if (done.has(m.name)) continue;
      await c.query('BEGIN');
      try {
        await c.query(m.sql);
        await c.query('INSERT INTO _prisma_migrations (id, checksum, migration_name, finished_at, applied_steps_count) VALUES ($1, $2, $3, now(), 1)', [crypto.randomUUID(), m.checksum, m.name]);
        await c.query('COMMIT');
      } catch (e) {
        await c.query('ROLLBACK');
        throw new Error(`Database update ${m.name} failed: ${(e as Error).message}`);
      }
      applied.push(m.name);
    }
    return applied;
  });
}

/** Row-level security, grants and guards (database/policies/*.sql in name order; every file is safe to re-run). */
export async function applyPolicies(connectionString: string, policiesDir: string) {
  await withClient(connectionString, async (c) => {
    for (const f of fs.readdirSync(policiesDir).filter((x) => x.endsWith('.sql')).sort()) await c.query(fs.readFileSync(path.join(policiesDir, f), 'utf8'));
  });
}
