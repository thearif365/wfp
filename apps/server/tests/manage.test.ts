import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { portInUse } from '../src/database';
import { readEnvFile } from '../src/settings';

/**
 * manage.js for real, in a temporary install folder laid out like a release (folders linked to the repository):
 * init, the database started (pg_ctl here; a Windows service on a server), db-setup with an owner, the API started
 * from its settings file, a sign-in, a whole-database backup with its outside copy, then db-update and setup again.
 * A throw-away PostgreSQL in the temporary folder, with a database named wfp_kit_test: nothing of this computer's own.
 * Needs `pnpm build` and the kit built (`node scripts/build.mjs`), and PostgreSQL installed (initdb, pg_ctl, pg_dump).
 * WFP_KIT_RELEASE=<unzipped release folder>: the same test on the release's own program files (its trimmed packages).
 */
const kit = path.resolve(__dirname, '..');
const repo = path.resolve(kit, '..', '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wfp-server-'));
const install = path.join(tmp, 'WorkforcePayroll');
const copyDir = path.join(tmp, 'second-disk');
const env = { SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP, PATH: process.env.PATH, WFP_KIT_DB_NAME: 'wfp_kit_test' };

function pgHome() {
  if (process.env.PG_HOME) return process.env.PG_HOME;
  const base = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'PostgreSQL');
  const v = (fs.existsSync(base) ? fs.readdirSync(base) : [])
    .filter((d) => fs.existsSync(path.join(base, d, 'bin', 'initdb.exe')) && fs.existsSync(path.join(base, d, 'bin', 'pg_dump.exe')))
    .sort((a, b) => Number.parseFloat(a) - Number.parseFloat(b)).pop();
  return v ? path.join(base, v) : '';
}
const release = process.env.WFP_KIT_RELEASE ? path.resolve(process.env.WFP_KIT_RELEASE) : '';
const pg = release ? path.join(release, 'runtime', 'pgsql') : pgHome();
const pgData = path.join(install, 'data', 'pgdata');
let api: ChildProcess | null = null;
let port = 0;
let dbPort = 0;
const OWNER = { login: 'KitAdmin', password: 'Kit#2026pass' };

function manage(args: string[], extra: Record<string, string> = {}) {
  const r = spawnSync(process.execPath, [path.join(install, 'app', 'manage.js'), ...args, '--install-dir', install], { env: { ...env, ...extra }, encoding: 'utf8' });
  const last = r.stdout.trim().split('\n').pop() || '{}';
  return { ...JSON.parse(last), stderr: r.stderr, status: r.status };
}

async function freePort(from: number) {
  for (let p = from; p < from + 200; p++) if (!(await portInUse(p))) return p;
  throw new Error('no free port');
}

const signIn = (password: string, ip: string, loginId = OWNER.login.toLowerCase()) => fetch(`http://127.0.0.1:${port}/api/v1/auth/login`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify({ loginId, password }),
});

beforeAll(async () => {
  if (!pg) throw new Error('PostgreSQL not found: install it, or set PG_HOME to its folder.');
  const link = (target: string, at: string) => { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.symlinkSync(target, at, 'junction'); };
  if (release) {
    link(path.join(release, 'app'), path.join(install, 'app'));
    link(path.join(release, 'runtime'), path.join(install, 'runtime'));
    fs.copyFileSync(path.join(release, 'version.json'), path.join(install, 'version.json'));
    port = await freePort(4810);
    dbPort = await freePort(55600);
    return;
  }
  for (const f of [path.join(kit, 'dist', 'manage.js'), path.join(repo, 'apps', 'backend', 'dist', 'server.js'), path.join(repo, 'apps', 'backend', 'dist', 'db', 'seed.js')]) {
    if (!fs.existsSync(f)) throw new Error(`Build first (pnpm build, then node scripts/build.mjs in apps/server): ${f} is missing`);
  }
  link(path.join(repo, 'apps', 'backend'), path.join(install, 'app', 'backend'));
  link(path.join(repo, 'database'), path.join(install, 'app', 'database'));
  link(pg, path.join(install, 'runtime', 'pgsql'));
  fs.mkdirSync(path.join(install, 'app', 'web'), { recursive: true });
  fs.writeFileSync(path.join(install, 'app', 'web', 'index.html'), '<!doctype html><title>server kit test</title>');
  fs.copyFileSync(path.join(kit, 'dist', 'manage.js'), path.join(install, 'app', 'manage.js'));
  fs.writeFileSync(path.join(install, 'version.json'), JSON.stringify({ product: 'Kit test', version: '0.0.0' }));
  port = await freePort(4810);
  dbPort = await freePort(55600);
});

afterAll(async () => {
  if (api) { api.kill(); await new Promise((r) => setTimeout(r, 500)); }
  if (pg) spawnSync(path.join(pg, 'bin', 'pg_ctl.exe'), ['stop', '-D', pgData, '-m', 'fast', '-w'], { stdio: 'ignore' });
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('server kit: manage.js', () => {
  it('refuses a second backup folder inside the backups folder before writing anything', () => {
    const r = manage(['init', '--port', String(port), '--db-port', String(dbPort), '--backup-copy-dir', path.join(install, 'backups', 'copy')]);
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/outside the backups folder/) });
    expect(fs.existsSync(path.join(install, 'config', 'server.env'))).toBe(false);
  });

  it('init writes the settings, creates the database folder and the service definitions', () => {
    const r = manage(['init', '--port', String(port), '--db-port', String(dbPort), '--access', 'caddy', '--domain', 'payroll.example.com', '--backup-copy-dir', copyDir]);
    expect(r).toMatchObject({ ok: true, created: true, initialised: true, port, dbPort, backupCopyDir: copyDir });
    expect(fs.existsSync(path.join(pgData, 'PG_VERSION'))).toBe(true);
    expect(fs.readFileSync(path.join(pgData, 'postgresql.conf'), 'utf8')).toContain(`port = ${dbPort}`);
    expect(fs.readFileSync(path.join(install, 'tools', 'WFPAPI.xml'), 'utf8')).toContain(release ? '(program)</name>' : '<name>Kit test (program)</name>');
    expect(fs.readFileSync(path.join(install, 'config', 'Caddyfile'), 'utf8')).toContain(`reverse_proxy 127.0.0.1:${port}`);
    expect(fs.existsSync(path.join(install, 'data', 'files'))).toBe(true);
    // nothing secret on the screen
    const db = readEnvFile(path.join(install, 'config', 'database.env'));
    expect(r.stderr + JSON.stringify(r)).not.toContain(db.MIGRATOR_PASSWORD);
  });

  it('init again keeps the settings (same passwords)', () => {
    const before = fs.readFileSync(path.join(install, 'config', 'server.env'), 'utf8');
    expect(manage(['init'])).toMatchObject({ ok: true, created: false, initialised: false });
    expect(fs.readFileSync(path.join(install, 'config', 'server.env'), 'utf8')).toBe(before);
  });

  it('refuses a short owner password before touching the database', () => {
    const r = manage(['db-setup'], { WFP_OWNER_LOGIN: 'admin', WFP_OWNER_PASSWORD: 'short7c' });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/at least 8 characters/);
  });

  it('db-setup creates the database with the owner, and the API runs from its settings file', async () => {
    const st = spawnSync(path.join(pg, 'bin', 'pg_ctl.exe'), ['start', '-D', pgData, '-w', '-l', path.join(install, 'logs', 'pg.log')], { stdio: 'ignore' });
    expect(st.status).toBe(0);
    const r = manage(['db-setup'], { WFP_OWNER_LOGIN: OWNER.login, WFP_OWNER_PASSWORD: OWNER.password });
    const log = path.join(install, 'logs', 'setup.log');
    expect(r.ok, `${r.error}\n${fs.existsSync(log) ? fs.readFileSync(log, 'utf8').slice(-1500) : ''}`).toBe(true);
    expect(r.applied.length).toBe(fs.readdirSync(path.join(repo, 'database', 'migrations')).filter((d) => d !== 'migration_lock.toml').length);
    // the live install starts with no demo company
    expect(fs.readFileSync(log, 'utf8')).not.toMatch(/Demo Construction/);

    api = spawn(process.execPath, [path.join(install, 'app', 'backend', 'dist', 'server.js')],
      { cwd: path.join(install, 'app', 'backend'), env: { ...env, WFP_ENV_FILE: path.join(install, 'config', 'server.env') }, stdio: 'ignore' });
    expect(manage(['wait', '--timeout', '60'])).toMatchObject({ ok: true, port });
    expect(await (await fetch(`http://127.0.0.1:${port}/dashboard`)).text()).toContain(release ? '<div id="root">' : 'server kit test');
    expect((await signIn(OWNER.password, '192.0.2.10')).status).toBe(200);
  });

  it('sign-in limits count each person behind a local proxy separately', async () => {
    // an unknown User ID: a real one would be locked after a few wrong passwords (423), which is right too
    for (let i = 0; i < 20; i++) await signIn('wrong-password', '203.0.113.7', 'nobody');
    expect((await signIn('wrong-password', '203.0.113.7', 'nobody')).status).toBe(429);
    expect((await signIn('wrong-password', '198.51.100.9', 'nobody')).status).not.toBe(429);
  });

  it('backup writes a whole-database copy the program can list, and copies it to the second folder', () => {
    const r = manage(['backup']);
    expect(r.ok, r.error).toBe(true);
    expect(path.basename(r.file)).toMatch(/^database-\d{8}-\d{6}-manual\.dump$/);
    expect(path.dirname(r.file)).toBe(path.join(readEnvFile(path.join(install, 'config', 'server.env')).BACKUP_DIR, 'database'));
    expect(r.size).toBeGreaterThan(10_000);
    expect(fs.statSync(r.copied).size).toBe(r.size);
    expect(path.dirname(r.copied)).toBe(path.join(copyDir, 'database'));
  });

  it('db-update applies nothing new and keeps the owner and the password', async () => {
    const r = manage(['db-update']);
    expect(r).toMatchObject({ ok: true, applied: [] });
    expect(fs.readFileSync(path.join(install, 'logs', 'setup.log'), 'utf8')).not.toMatch(/Set SEED_PLATFORM_PASSWORD/);
    expect((await signIn(OWNER.password, '192.0.2.11')).status).toBe(200);
  });

  it('setup again can remove the second folder, and keeps the passwords', () => {
    const before = readEnvFile(path.join(install, 'config', 'server.env'));
    expect(manage(['init', '--backup-copy-dir', 'none'])).toMatchObject({ ok: true, created: false, backupCopyDir: null });
    const after = readEnvFile(path.join(install, 'config', 'server.env'));
    expect(after.BACKUP_COPY_DIR).toBeUndefined();
    expect(after.JWT_SECRET).toBe(before.JWT_SECRET);
    expect(after.DATABASE_URL).toBe(before.DATABASE_URL);
  });
});
