import { spawn } from 'node:child_process';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { todayIn } from '@wfp/shared';
import { env } from '../../config/env';
import { withContext } from '../../db/prisma';
import { audit } from '../../services/audit';
import { getPlatformSettings } from '../../services/settings';
import { badRequest, notFound } from '../../utils/errors';
import { logger } from '../../utils/logger';
import { backupRoot, deleteBackup, listBackups, writeBackup } from './backups.service';
import { copyOutside } from './outside-copy';

/**
 * Platform backups (Phase 9): a full copy of the whole database with pg_dump (every company, users, themes,
 * settings and the audit log), plus the daily run that also makes one file per company and removes old daily copies.
 * pg_dump connects as the table owner (DATABASE_URL_ADMIN): the application role cannot see across companies.
 * A full copy is put back with pg_restore by hand (README: "Restore the whole database"), never from the web page.
 */

export const databaseDir = () => path.join(backupRoot(), 'database');
const NAME_RE = /^database-(\d{8}-\d{6})-(manual|auto)\.dump$/;
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const isoOfStamp = (t: string) => `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}T${t.slice(9, 11)}:${t.slice(11, 13)}:${t.slice(13, 15)}Z`;
/** Key in platform_settings (not a registry setting: nobody edits it). */
export const LAST_RUN_KEY = 'backupLastRun';

export function checkDumpName(name: string) {
  if (!NAME_RE.test(name)) throw notFound('Backup');
  return name;
}

/** pg_dump: PG_DUMP_PATH, else the newest PostgreSQL under Program Files, else whatever is on PATH. */
export function findPgDump(): string | null {
  if (env.PG_DUMP_PATH) return fsSync.existsSync(env.PG_DUMP_PATH) ? env.PG_DUMP_PATH : null;
  if (process.platform === 'win32') {
    const base = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'PostgreSQL');
    const versions = (() => { try { return fsSync.readdirSync(base); } catch { return []; } })()
      .filter((v) => fsSync.existsSync(path.join(base, v, 'bin', 'pg_dump.exe')))
      .sort((a, b) => Number.parseFloat(b) - Number.parseFloat(a));
    if (versions.length) return path.join(base, versions[0], 'bin', 'pg_dump.exe');
    return null;
  }
  return 'pg_dump';
}

export interface DumpInfo { name: string; kind: 'manual' | 'auto'; createdAt: string; size: number }

export async function listDumps(): Promise<DumpInfo[]> {
  const names = await fs.readdir(databaseDir()).catch(() => [] as string[]);
  const out: DumpInfo[] = [];
  for (const name of names) {
    const m = NAME_RE.exec(name);
    if (!m) continue;
    const st = await fs.stat(path.join(databaseDir(), name)).catch(() => null);
    if (st?.isFile()) out.push({ name, kind: m[2] as DumpInfo['kind'], createdAt: isoOfStamp(m[1]), size: st.size });
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export const dumpPath = (name: string) => path.join(databaseDir(), checkDumpName(name));

export async function deleteDump(name: string) {
  await fs.unlink(dumpPath(name)).catch(() => { throw notFound('Backup'); });
}

/** Runs pg_dump (custom format). The password goes in PGPASSWORD, never on the command line. */
export async function dumpDatabase(kind: 'manual' | 'auto'): Promise<DumpInfo> {
  const exe = findPgDump();
  if (!exe) throw badRequest('pg_dump was not found. Install PostgreSQL client tools or set PG_DUMP_PATH in the .env file.');
  if (!env.DATABASE_URL_ADMIN) throw badRequest('DATABASE_URL_ADMIN is not set in the .env file, so the whole database cannot be copied.');
  const url = new URL(env.DATABASE_URL_ADMIN);
  const dir = databaseDir();
  await fs.mkdir(dir, { recursive: true });
  const createdAt = new Date();
  const name = `database-${stamp(createdAt)}-${kind}.dump`;
  const tmp = path.join(dir, `${name}.part`);
  const args = ['-Fc', '--no-owner', '-h', url.hostname, '-p', url.port || '5432', '-U', decodeURIComponent(url.username), '-d', decodeURIComponent(url.pathname.slice(1)), '-f', tmp];
  await new Promise<void>((resolve, reject) => {
    const p = spawn(exe, args, { env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password) }, windowsHide: true });
    let err = '';
    p.stderr.on('data', (c) => { err += String(c); });
    p.on('error', (e) => reject(badRequest(`pg_dump could not start: ${e.message}`)));
    p.on('close', (code) => (code === 0 ? resolve() : reject(badRequest(`pg_dump stopped with an error: ${err.trim().slice(0, 300) || `code ${code}`}`))));
  }).catch(async (e) => { await fs.unlink(tmp).catch(() => undefined); throw e; });
  await fs.rename(tmp, path.join(dir, name));
  const st = await fs.stat(path.join(dir, name));
  return { name, kind, createdAt: createdAt.toISOString(), size: st.size };
}

/** Per company: how many backups and the newest one (platform page). */
export async function companySummaries(userId: string) {
  const companies = await withContext({ userId, platform: true }, (tx) =>
    tx.company.findMany({ orderBy: { name: 'asc' }, select: { id: true, code: true, name: true, status: true } }));
  return Promise.all(companies.map(async (c) => {
    const files = await listBackups(c.id);
    return { ...c, count: files.length, last: files[0] ?? null };
  }));
}

export interface RunResult {
  at: string; companies: number; failed: string[]; database: string | null; databaseError: string | null; removed: number;
  /** The outside copy (BACKUP_COPY_DIR): where to, how many files, or why it failed. Absent when no second folder is set. */
  copy?: { dir: string; copied: number; removed: number } | { dir: string; error: string };
}

/** Read on every call so tests can point it elsewhere. */
export const copyDir = () => process.env.BACKUP_COPY_DIR || env.BACKUP_COPY_DIR || '';

/** Deletes daily ('auto') copies older than keepDays. Hand-made and safety copies are never removed by themselves. */
export async function prune(keepDays: number, companyIds: string[]) {
  if (!(keepDays > 0)) return 0;
  const cutoff = Date.now() - keepDays * 86_400_000;
  let removed = 0;
  for (const id of companyIds) {
    for (const b of await listBackups(id)) {
      if (b.kind === 'auto' && Date.parse(b.createdAt) < cutoff) { await deleteBackup(id, b.name, true).catch(() => undefined); removed += 1; }
    }
  }
  for (const d of await listDumps()) {
    if (d.kind === 'auto' && Date.parse(d.createdAt) < cutoff) { await deleteDump(d.name).catch(() => undefined); removed += 1; }
  }
  return removed;
}

let running = false;
export const isRunning = () => running;

/**
 * The daily run (also "Back up everything now"): one file per company, then the full database copy, then old
 * daily copies are removed. userId is the platform owner who pressed the button, or '' for the scheduler.
 */
export async function runAll(userId: string, opts: { database?: boolean } = {}): Promise<RunResult> {
  if (running) throw badRequest('A backup is already running. Try again in a minute.');
  running = true;
  try {
    const at = new Date().toISOString();
    const ctx = { userId, platform: true };
    const companies = await withContext(ctx, (tx) => tx.company.findMany({ select: { id: true, code: true } }));
    const failed: string[] = [];
    for (const c of companies) {
      try { await writeBackup(ctx, c.id, 'auto'); }
      catch (e) { failed.push(c.code); logger.error({ err: e, company: c.code }, 'company backup failed'); }
    }
    let database: string | null = null;
    let databaseError: string | null = null;
    if (opts.database !== false) {
      try { database = (await dumpDatabase('auto')).name; }
      catch (e) { databaseError = (e as Error).message; logger.error({ err: e }, 'database backup failed'); }
    }
    const settings = await withContext(ctx, (tx) => getPlatformSettings(tx));
    const removed = await prune(Number(settings.backupKeepDays) || 0, companies.map((c) => c.id));
    const result: RunResult = { at, companies: companies.length - failed.length, failed, database, databaseError, removed };
    if (copyDir()) {
      try { result.copy = await copyOutside(backupRoot(), path.resolve(copyDir()), Number(settings.backupKeepDays) || 0); }
      catch (e) { result.copy = { dir: path.resolve(copyDir()), error: (e as Error).message }; logger.error({ err: e }, 'outside copy failed'); }
    }
    await withContext(ctx, async (tx) => {
      await tx.platformSetting.upsert({ where: { key: LAST_RUN_KEY }, create: { key: LAST_RUN_KEY, value: result as object }, update: { value: result as object } });
      await audit(tx, ctx, { action: 'backup', entity: 'platform', after: result });
    });
    return result;
  } finally {
    running = false;
  }
}

export async function lastRun(userId: string): Promise<RunResult | null> {
  const row = await withContext({ userId, platform: true }, (tx) => tx.platformSetting.findUnique({ where: { key: LAST_RUN_KEY } }));
  return (row?.value as unknown as RunResult) ?? null;
}

/** Local "HH:MM" and day in a time zone. */
function localNow(timeZone: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).map((p) => [p.type, p.value]));
  return { day: todayIn(timeZone), hm: `${parts.hour}:${parts.minute}` };
}

/** Is the daily backup due now? Due once per local day, at or after backupTime. */
export function isDue(settings: Record<string, unknown>, last: RunResult | null, now = localNow(String(settings.timezone || 'Asia/Karachi'))) {
  if (!settings.backupDaily) return false;
  const time = String(settings.backupTime || '02:00');
  if (now.hm < time) return false;
  if (!last?.at) return true;
  const tz = String(settings.timezone || 'Asia/Karachi');
  return todayIn(tz, new Date(last.at)) !== now.day;
}

/** Checks every minute in the running API. Not started in tests. */
export function startBackupScheduler() {
  const tick = async () => {
    if (running) return;
    try {
      const settings = await withContext({ userId: '', platform: true }, (tx) => getPlatformSettings(tx));
      if (!isDue(settings, await lastRun(''))) return;
      logger.info('daily backup starting');
      const r = await runAll('');
      logger.info({ result: r }, 'daily backup finished');
    } catch (e) {
      logger.error({ err: e }, 'daily backup check failed');
    }
  };
  const timer = setInterval(tick, 60_000);
  timer.unref();
  setTimeout(tick, 15_000).unref();
  return timer;
}

