import fs from 'node:fs';
import path from 'node:path';
import { MODULE_KEYS, normalizeLoginId } from '@wfp/shared';
import {
  appUrl, applyPolicies, ensureRolesAndDatabase, initCluster, isInitialised, migrate, migratorUrl, portInUse,
} from '../../server/src/database';
import { ApiProcess, runSeed, type ApiOptions } from './api';
import { startCluster, stopCluster, type DbPaths } from './cluster';
import type { DesktopConfig, FirstRun, Secrets } from './config';

/** Where the app's own files are (inside the installed app, or the repository when run from source). */
export interface AppFiles {
  pgBin: string;
  backendDir: string;
  webDir: string;
  migrationsDir: string;
  policiesDir: string;
  node: string;
}

export interface LocalRun { api: ApiProcess; db: DbPaths }

export const dbPaths = (files: AppFiles, config: DesktopConfig, logDir: string): DbPaths => ({
  bin: files.pgBin, dataDir: path.join(config.dataDir, 'pgdata'), logFile: path.join(logDir, 'database.log'),
});

/**
 * "This computer keeps the data": database up, updates applied (first start and after each app update), API up.
 * With firstRun (new data only) the platform owner is made, then the company and its Super Administrator, as on a server.
 * report() receives short progress lines for the start-up screen.
 */
export async function startLocal(
  files: AppFiles, config: DesktopConfig, secrets: Secrets, appVersion: string, logDir: string,
  report: (s: string) => void = () => {}, firstRun: FirstRun | null = null,
): Promise<{ run: LocalRun; applied: boolean }> {
  const db = dbPaths(files, config, logDir);
  if (!isInitialised(db.dataDir)) {
    report('Creating the database (first start only)…');
    initCluster(db.bin, db.dataDir, secrets.db);
  }
  // A backup folder on a USB drive that is not plugged in does not stop the app (the main process warns).
  try { fs.mkdirSync(config.backupDir, { recursive: true }); } catch { /* checked again by each backup */ }

  report('Starting the database…');
  const pidFile = path.join(db.dataDir, 'postmaster.pid');
  if (!fs.existsSync(pidFile) && (await portInUse(config.dbPort))) {
    throw new Error(`Port ${config.dbPort} is used by another program. Open Desktop settings and choose another database port.`);
  }
  await startCluster(db, config.dbPort);
  try {
    return await finishStart(files, config, secrets, appVersion, logDir, report, db, firstRun);
  } catch (e) {
    stopCluster(db); // never leave the database running after a failed start
    throw e;
  }
}

async function finishStart(
  files: AppFiles, config: DesktopConfig, secrets: Secrets, appVersion: string, logDir: string,
  report: (s: string) => void, db: DbPaths, firstRun: FirstRun | null,
): Promise<{ run: LocalRun; applied: boolean }> {
  let applied = false;
  if (config.appliedVersion !== appVersion || firstRun) {
    report('Updating the database…');
    await ensureRolesAndDatabase(secrets.db, config.dbPort);
    await migrate(migratorUrl(secrets.db, config.dbPort), files.migrationsDir);
    await applyPolicies(migratorUrl(secrets.db, config.dbPort), files.policiesDir);
    applied = true;
  }

  const host = config.allowNetwork ? '0.0.0.0' : '127.0.0.1';
  if (await portInUse(config.apiPort, host)) {
    throw new Error(`Port ${config.apiPort} is used by another program. Open Desktop settings and choose another program port.`);
  }
  const opts: ApiOptions = {
    backendDir: files.backendDir, webDir: files.webDir, port: config.apiPort, host,
    databaseUrl: appUrl(secrets.db, config.dbPort), adminUrl: migratorUrl(secrets.db, config.dbPort),
    jwtSecret: secrets.jwtSecret, backupDir: config.backupDir, backupCopyDir: config.backupCopyDir,
    filesDir: path.join(config.dataDir, 'files'), pgDump: path.join(files.pgBin, process.platform === 'win32' ? 'pg_dump.exe' : 'pg_dump'),
    logDir, node: files.node,
  };
  if (applied) {
    report('Adding starting data…');
    await runSeed(opts, firstRun ? { loginId: normalizeLoginId(firstRun.platform.loginId), password: firstRun.platform.password } : null);
  }

  report('Starting the program…');
  const api = new ApiProcess(opts);
  await api.start();
  if (firstRun) {
    try {
      report('Setting up the company…');
      await createCompany(api.url, firstRun);
    } catch (e) {
      await api.stop();
      throw e;
    }
  }
  return { run: { api, db }, applied };
}

async function call(url: string, init: { method?: string; token?: string; body?: unknown }) {
  const r = await fetch(url, {
    method: init.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(init.token ? { authorization: `Bearer ${init.token}` } : {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const json = (await r.json().catch(() => ({}))) as { data?: unknown; error?: { message?: string } };
  if (!r.ok) throw new Error(json.error?.message ?? `The program answered ${r.status}.`);
  return json.data;
}

/**
 * The company, made the way the platform owner makes one on a server (Platform settings > Companies), so a desktop's
 * data has the same shape and can later move to a server by backup. It starts empty: no demo people. Every module on.
 * Run again on the same data (a start that stopped half-way), a company with that code is left as it is.
 */
export async function createCompany(base: string, f: FirstRun) {
  const login = (await call(`${base}/api/v1/auth/login`, {
    method: 'POST', body: { loginId: normalizeLoginId(f.platform.loginId), password: f.platform.password },
  })) as { token: string };
  const code = f.company.code.trim().toUpperCase();
  const list = (await call(`${base}/api/v1/platform/companies`, { token: login.token })) as { code: string }[];
  if (list.some((c) => c.code === code)) return { created: false };
  await call(`${base}/api/v1/platform/companies`, {
    method: 'POST', token: login.token,
    body: {
      code, name: f.company.name.trim(), enabledModules: [...MODULE_KEYS],
      owner: { loginId: normalizeLoginId(f.owner.loginId), name: f.owner.name.trim(), password: f.owner.password },
    },
  });
  return { created: true };
}

/** API first (so nothing is half-written), then the database. */
export async function stopLocal(run: LocalRun | null) {
  if (!run) return;
  await run.api.stop();
  stopCluster(run.db);
}
