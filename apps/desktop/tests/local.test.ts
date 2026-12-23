import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appUrl, DB_NAME, migrate, migratorUrl, newDbSecrets, newSecret, portInUse } from '../../server/src/database';
import { installedPostgres, stopCluster } from '../src/cluster';
import { defaults, type DesktopConfig, type FirstRun, type Secrets } from '../src/config';
import { createCompany, dbPaths, startLocal, stopLocal, type AppFiles, type LocalRun } from '../src/local';

/**
 * The whole "this computer keeps the data" start, for real: a new PostgreSQL in a temp folder (the PostgreSQL installed
 * on this computer, as a developer's copy uses), the updates, the policies, the starting data, the platform owner,
 * the company and its Super Administrator, the built API serving a web page, then later starts.
 * Needs the backend built (pnpm build). The database is named wfp_desktop_test (vitest.config.mts).
 */
const repo = path.resolve(__dirname, '../../..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wfp-desktop-'));
const web = path.join(tmp, 'web');
const pgHome = installedPostgres();
const files: AppFiles = {
  pgBin: pgHome ? path.join(pgHome, 'bin') : '',
  backendDir: path.join(repo, 'apps', 'backend'),
  webDir: web,
  migrationsDir: path.join(repo, 'database', 'migrations'),
  policiesDir: path.join(repo, 'database', 'policies'),
  node: process.execPath,
};
const secrets: Secrets = { db: newDbSecrets(), jwtSecret: newSecret(48) };
const logs = path.join(tmp, 'logs');
let config: DesktopConfig;
let run: LocalRun | null = null;
const json = { 'content-type': 'application/json' };
const first: FirstRun = {
  platform: { loginId: 'Desk.Platform', password: 'Platform-123' },
  company: { name: 'Hill Side Builders', code: 'hsb' },
  owner: { name: 'Site Boss', loginId: 'desk.boss', password: 'Boss-12345' },
};
const login = (base: string, loginId: string, password: string) =>
  fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: json, body: JSON.stringify({ loginId, password }) });

async function freePort(from: number) {
  for (let p = from; p < from + 200; p++) if (!(await portInUse(p))) return p;
  throw new Error('no free port');
}

beforeAll(async () => {
  expect(DB_NAME).toMatch(/_test$/);
  if (!pgHome) throw new Error('PostgreSQL is not installed on this computer (or set PG_HOME).');
  if (!fs.existsSync(path.join(files.backendDir, 'dist', 'server.js'))) throw new Error('Build the backend first: pnpm build');
  fs.mkdirSync(web, { recursive: true });
  fs.writeFileSync(path.join(web, 'index.html'), '<!doctype html><title>desktop test</title>');
  const dbPort = await freePort(55400);
  const apiPort = await freePort(4710);
  config = {
    ...defaults(tmp), dataDir: path.join(tmp, 'Data'), backupDir: path.join(tmp, 'Backups'), backupCopyDir: path.join(tmp, 'Copy'),
    dbPort, apiPort, allowNetwork: false,
  };
});

afterAll(async () => {
  await stopLocal(run);
  if (config) stopCluster(dbPaths(files, config, logs));
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('desktop: this computer keeps the data', () => {
  it('first start creates the database, the platform owner, the company and its Super Administrator', async () => {
    const steps: string[] = [];
    const r = await startLocal(files, config, secrets, '1.0.0', logs, (s) => steps.push(s), first);
    run = r.run;
    expect(r.applied).toBe(true);
    expect(steps[0]).toMatch(/Creating the database/);
    expect(steps).toContain('Setting up the company…');
    config.appliedVersion = '1.0.0';

    const base = r.run.api.url;
    expect((await fetch(`${base}/health/ready`)).ok).toBe(true);
    expect(await (await fetch(`${base}/dashboard`)).text()).toContain('desktop test');

    // The platform owner (User IDs are kept in lower case) and the Super Administrator can sign in; no demo login.
    expect((await login(base, 'desk.platform', first.platform.password)).status).toBe(200);
    const boss = await login(base, 'desk.boss', first.owner.password);
    expect(boss.status).toBe(200);
    const token = ((await boss.json()) as { data: { token: string } }).data.token;
    const me = (await (await fetch(`${base}/api/v1/auth/me`, { headers: { authorization: `Bearer ${token}` } })).json()) as { data: { user: { role: string }; company: { code: string; name: string } } };
    expect(me.data.user.role).toBe('company_owner');
    expect(me.data.company).toMatchObject({ code: 'HSB', name: 'Hill Side Builders' });
    expect((await login(base, 'demo.hr', 'anything-123')).status).toBe(401);

    // The company starts empty: the head office only, no people.
    const emps = (await (await fetch(`${base}/api/v1/employees`, { headers: { authorization: `Bearer ${token}` } })).json()) as { data: { total: number } };
    expect(emps.data.total).toBe(0);
    const brand = (await (await fetch(`${base}/api/v1/brand`)).json()) as { data: { name: string } };
    expect(brand.data.name).toBeTruthy();
  });

  it('only one company: making it again with the same code leaves it as it is', async () => {
    expect(await createCompany(run!.api.url, first)).toEqual({ created: false });
  });

  it('the program connects as a role that cannot bypass company isolation', async () => {
    const c = new pg.Client({ connectionString: appUrl(secrets.db, config.dbPort) });
    await c.connect();
    try {
      const role = await c.query<{ rolbypassrls: boolean; rolsuper: boolean }>('SELECT rolbypassrls, rolsuper FROM pg_roles WHERE rolname = current_user');
      expect(role.rows[0]).toEqual({ rolbypassrls: false, rolsuper: false });
      expect((await c.query('SELECT count(*)::int AS n FROM employees')).rows[0].n).toBe(0);
      await expect(c.query('SELECT * FROM _prisma_migrations')).rejects.toThrow(/permission denied/);
    } finally { await c.end(); }
  });

  it('updates already applied are not applied again', async () => {
    expect(await migrate(migratorUrl(secrets.db, config.dbPort), files.migrationsDir)).toEqual([]);
  });

  it('stops and starts again on the same data, skipping the updates', async () => {
    await stopLocal(run);
    run = null;
    const steps: string[] = [];
    const r = await startLocal(files, config, secrets, '1.0.0', logs, (s) => steps.push(s));
    run = r.run;
    expect(r.applied).toBe(false);
    expect(steps.some((s) => /Creating|Updating|company/.test(s))).toBe(false);
    expect((await login(r.run.api.url, 'desk.boss', first.owner.password)).status).toBe(200);
  });

  it('after an app update the updates and starting data run again; both sign-ins are kept', async () => {
    await stopLocal(run);
    run = null;
    const r = await startLocal(files, config, secrets, '1.0.1', logs);
    run = r.run;
    expect(r.applied).toBe(true);
    expect((await login(r.run.api.url, 'desk.platform', first.platform.password)).status).toBe(200);
    expect((await login(r.run.api.url, 'desk.boss', first.owner.password)).status).toBe(200);
    config.appliedVersion = '1.0.1';
  });

  it('a failed start stops the database again', async () => {
    await stopLocal(run);
    run = null;
    const broken = { ...files, backendDir: path.join(tmp, 'no-such-backend') };
    await expect(startLocal(broken, { ...config, appliedVersion: '' }, secrets, '1.0.2', logs)).rejects.toThrow();
    expect(await portInUse(config.dbPort)).toBe(false);
  });
});
