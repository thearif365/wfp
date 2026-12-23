/**
 * Backup and restore rehearsal (Phase 10): the README's "Restore the whole database" done for real, on two scratch databases.
 *
 *   pnpm --filter @wfp/backend rehearse            run it, then remove the scratch databases and folders
 *   pnpm --filter @wfp/backend rehearse -- --keep  leave them, to look at
 *   pnpm --filter @wfp/backend rehearse -- --big   also the speed test's company (2,000 people, a year), for how long it all takes
 *
 * The old server: a new database, migrated, with the policies and the demo company; then the daily backup run (one file per
 * company and the whole database). The new computer: an empty database, as `pnpm db:setup` leaves it, and only the backups folder,
 * as if brought from the copy kept elsewhere. On it the README's steps 2 to 4, as written. Then every table and every stored file is
 * compared with the old server, the program is started on the copy and used, and a company backup is made, spoilt and put back.
 *
 * Only scratch databases whose names end in _test, made and removed here; folders in the temp folder. Everybody in them is made up.
 */
import '../tests/db-guard';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { findPgDump } from '../src/modules/backups/database-backups';

const keep = process.argv.includes('--keep'), big = process.argv.includes('--big');
const OLD = 'wfp_rehearse_old_test', NEW = 'wfp_rehearse_new_test';
const ADMIN = process.env.DATABASE_URL_ADMIN!, APP = process.env.DATABASE_URL!;
const backend = process.cwd(), repo = path.resolve(backend, '../..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'wfp-rehearsal-'));
const place = (who: 'old' | 'new') => ({ files: path.join(work, who, 'files'), backups: path.join(work, who, 'backups') });
const urlOf = (base: string, db: string) => { const u = new URL(base); u.pathname = `/${db}`; return u.toString(); };
/** Never shows a connection string, whatever a tool printed. */
const clean = (s: string) => s.replace(/postgres(ql)?:\/\/\S+/gi, '<database>');
const PASSWORD = 'Rehearse#2026';

const control = new PrismaClient({ datasources: { db: { url: ADMIN } } });
const steps: { what: string; ms: number; note: string }[] = [];
async function step<T>(what: string, fn: () => Promise<T>, note: (r: T) => string = () => ''): Promise<T> {
  const t0 = performance.now();
  const r = await fn();
  const ms = Math.round(performance.now() - t0);
  steps.push({ what, ms, note: note(r) });
  console.log(`${String(ms).padStart(7)} ms  ${what}${note(r) ? `: ${note(r)}` : ''}`);
  return r;
}

function envFor(db: string, who: 'old' | 'new'): NodeJS.ProcessEnv {
  return {
    ...process.env, NODE_ENV: 'test', DATABASE_URL_ADMIN: urlOf(ADMIN, db), DATABASE_URL: urlOf(APP, db), FILES_DIR: place(who).files, BACKUP_DIR: place(who).backups,
    SEED_DEMO: 'true', SEED_DEMO_PASSWORD: PASSWORD, SEED_PLATFORM_LOGIN: 'rehearsal.owner', SEED_PLATFORM_PASSWORD: `${PASSWORD}!`,
  };
}
function run(cmd: string, args: string[], env: NodeJS.ProcessEnv): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { cwd: backend, env, windowsHide: true });
    let out = '', err = '';
    p.stdout.on('data', (c) => { out += String(c); });
    p.stderr.on('data', (c) => { err += String(c); });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`${path.basename(cmd)} ${args.slice(0, 2).join(' ')} stopped (${code}):\n${clean(`${err}\n${out}`).trim().slice(-1500)}`))));
  });
}
const node = (args: string[], env: NodeJS.ProcessEnv) => run(process.execPath, args, env);
const prisma = (db: string, who: 'old' | 'new') => node([path.join(backend, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy', '--schema', path.join(repo, 'database/schema.prisma')], envFor(db, who));
const policies = (db: string, who: 'old' | 'new') => node([path.join(repo, 'scripts/apply-policies.mjs'), '--env=.env.test'], envFor(db, who));
const tsx = (file: string, args: string[], db: string, who: 'old' | 'new') => node([path.join(backend, 'node_modules/tsx/dist/cli.mjs'), file, ...args], envFor(db, who));
const appStep = async (args: string[], db: string, who: 'old' | 'new') => JSON.parse((await tsx('tests-ops/rehearse-app.ts', args, db, who)).trim().split('\n').at(-1)!);

async function fresh(db: string) {
  await control.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`);
  await control.$executeRawUnsafe(`CREATE DATABASE ${db}`);
  // As scripts/db-setup.mjs leaves it: only the two roles of the program may connect.
  await control.$executeRawUnsafe(`REVOKE ALL ON DATABASE ${db} FROM PUBLIC`);
  await control.$executeRawUnsafe(`GRANT CONNECT ON DATABASE ${db} TO wfp_app, wfp_migrator`);
}
async function drop(db: string) { await control.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`); }

/** Every table: how many rows, and one fingerprint of all of them (the md5 of each row, sorted). For one company: its rows only. */
async function fingerprint(db: string, tenantId?: string, leaveOut: Record<string, string> = {}): Promise<Map<string, string>> {
  const c = new PrismaClient({ datasources: { db: { url: urlOf(ADMIN, db) } } });
  try {
    const tables = await c.$queryRaw<{ name: string; tenant: boolean }[]>`
      SELECT t.table_name AS name, EXISTS (SELECT 1 FROM information_schema.columns k WHERE k.table_schema = 'public' AND k.table_name = t.table_name AND k.column_name = 'tenant_id') AS tenant
        FROM information_schema.tables t WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE' ORDER BY 1`;
    const out = new Map<string, string>();
    for (const t of tables) {
      if (!/^[a-z_]+$/.test(t.name)) throw new Error(`odd table name ${t.name}`);
      if (tenantId && !t.tenant && t.name !== 'companies') continue;
      const only = [...(!tenantId ? [] : [t.name === 'companies' ? `t.id = '${tenantId}'::uuid` : `t.tenant_id = '${tenantId}'::uuid`]), ...(leaveOut[t.name] ? [`NOT (${leaveOut[t.name]})`] : [])];
      const where = only.length ? `WHERE ${only.join(' AND ')}` : '';
      const [r] = await c.$queryRawUnsafe<{ n: number; h: string }[]>(`SELECT count(*)::int AS n, coalesce(md5(string_agg(md5(t::text), '' ORDER BY md5(t::text))), '') AS h FROM ${t.name} t ${where}`);
      out.set(t.name, `${r!.n} ${r!.h}`);
    }
    return out;
  } finally { await c.$disconnect(); }
}
const rowsIn = (f: Map<string, string>) => [...f.values()].reduce((s, v) => s + Number(v.split(' ')[0]), 0);
const differences = (a: Map<string, string>, b: Map<string, string>) => [...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k) !== b.get(k))
  .map((k) => `${k} (${a.get(k)?.split(' ')[0] ?? 'missing'} rows before, ${b.get(k)?.split(' ')[0] ?? 'missing'} after)`);

/** Every file under a folder, by its path inside it, with the SHA-256 of its content. */
function filesIn(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (d: string) => { for (const e of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p); else out.set(path.relative(dir, p), createHash('sha256').update(fs.readFileSync(p)).digest('hex'));
  } };
  walk(dir);
  return out;
}

interface RunOut { companies: number; failed: string[]; database: string | null; databaseError: string | null }
interface CheckOut { screens: Record<string, number>; files: number; sameFiles: number; broken: string[] }

async function main() {
  const failures: string[] = [];
  const expect = (ok: boolean, what: string) => { if (!ok) failures.push(what); console.log(`${ok ? '  ok  ' : '  FAIL'}  ${what}`); };
  console.log(`Rehearsal in ${work}\n\n— The old server —`);
  await step('a new database', () => fresh(OLD));
  await step('migrations', () => prisma(OLD, 'old'));
  await step('policies', () => policies(OLD, 'old'));
  await step('demo company', () => tsx('src/db/seed.ts', [], OLD, 'old'));
  if (big) await step("the speed test's company: 2,000 people, a year of attendance", () => appStep(['big'], OLD, 'old'));
  const run1 = await step('the daily backup run (every company, then the whole database)', (): Promise<RunOut> => appStep(['backup'], OLD, 'old'),
    (r) => `${r.companies} companies, database copy ${r.database ?? `missing: ${r.databaseError}`}`);
  expect(!run1.failed.length && !!run1.database, 'the daily run made a file for every company and a copy of the whole database');
  if (!run1.database) throw new Error(`No copy of the whole database: ${run1.databaseError}`);
  const dump = run1.database;
  // The run writes when it ran, and logs it, after the copy is made: those two rows are not in the copy.
  const before = await fingerprint(OLD, undefined, { platform_settings: `t.key = 'backupLastRun'`, audit_logs: `t.action = 'backup' AND t.entity = 'platform'` });
  const dumpFile = path.join(place('old').backups, 'database', dump);
  console.log(`         ${rowsIn(before).toLocaleString('en')} rows in ${before.size} tables; database copy ${(fs.statSync(dumpFile).size / 1024).toFixed(0)} KB`);

  console.log('\n— The new computer: README, "Restore the whole database" —');
  await step('1. an empty database, as pnpm db:setup leaves it', () => fresh(NEW));
  await step('   the backups folder brought from the copy kept elsewhere', async () => fs.cpSync(place('old').backups, place('new').backups, { recursive: true }));
  const pgRestore = path.join(path.dirname(findPgDump() ?? 'pg_dump'), process.platform === 'win32' ? 'pg_restore.exe' : 'pg_restore');
  const u = new URL(ADMIN);
  await step('2. pg_restore --clean --if-exists --no-owner --single-transaction', () => run(pgRestore,
    ['--clean', '--if-exists', '--no-owner', '--single-transaction', '-h', u.hostname, '-p', u.port || '5432', '-U', decodeURIComponent(u.username), '-d', NEW, path.join(place('new').backups, 'database', dump)],
    { ...process.env, PGPASSWORD: decodeURIComponent(u.password) }));
  await step('3. photos and documents: backups\\companies\\<company>\\files to files\\<company>', async () => {
    const companies = path.join(place('new').backups, 'companies');
    for (const id of fs.existsSync(companies) ? fs.readdirSync(companies) : []) {
      const from = path.join(companies, id, 'files');
      if (fs.existsSync(from)) fs.cpSync(from, path.join(place('new').files, id), { recursive: true });
    }
  });
  await step('4. pnpm db:deploy', () => prisma(NEW, 'new'));
  await step('   pnpm db:policies', () => policies(NEW, 'new'));

  console.log('\n— Is it the same? —');
  const after = await fingerprint(NEW);
  const diff = differences(before, after);
  expect(!diff.length, `every table the same, row by row (${rowsIn(after).toLocaleString('en')} rows)${diff.length ? `; different: ${diff.join(', ')}` : ''}`);
  const filesBefore = filesIn(place('old').files), filesAfter = filesIn(place('new').files);
  const lost = [...filesBefore].filter(([p, h]) => filesAfter.get(p) !== h).map(([p]) => p);
  expect(!lost.length && filesBefore.size > 0, `every photo and document back, byte for byte (${filesAfter.size} files)${lost.length ? `; missing or different: ${lost.join(', ')}` : ''}`);

  console.log('\n— The program on the copy —');
  const check = await step('sign in, open the main screens, every document', (): Promise<CheckOut> => appStep(['check'], NEW, 'new'),
    (r) => `${Object.keys(r.screens).length} screens, ${r.files} documents`);
  expect(!check.broken.length && check.sameFiles === check.files, `the documents it sends are the ones stored (${check.sameFiles} of ${check.files})${check.broken.length ? `; not: ${check.broken.join(', ')}` : ''}`);
  expect(check.screens.labor > 0 && check.screens['payroll runs'] > 0, `the screens show the company (${Object.entries(check.screens).map(([k, v]) => `${k} ${v}`).join(', ')})`);
  const rls = await rlsHolds(NEW);
  expect(rls.ok, `the API role still cannot read a company without signing in, nor change the audit log (${rls.note})`);

  // One company, on its Backups page: made by its owner, things go wrong, put back by its owner.
  const roundTrip = async (code: string, login: string) => {
    console.log(`\n— One company (${code}), on its Backups page —`);
    const made = await step('the owner makes a backup', () => appStep(['company-backup', login], NEW, 'new'), (r: { name: string; rows: number }) => `${r.name}, ${r.rows.toLocaleString('en')} rows`);
    const c = new PrismaClient({ datasources: { db: { url: urlOf(ADMIN, NEW) } } });
    const company = await c.company.findUniqueOrThrow({ where: { code } });
    const kept = await fingerprint(NEW, company.id);
    const people = () => c.user.findMany({ where: { tenantId: company.id }, select: { loginId: true, role: true, isActive: true }, orderBy: { loginId: 'asc' } });
    const details = () => c.company.findUniqueOrThrow({ where: { id: company.id }, select: { name: true, address: true, phone: true, email: true } });
    const usersThen = await people(), companyThen = await details();
    await step('then things go wrong: sites and people renamed, attendance remarks changed, notifications deleted, a document file lost', async () => {
      await c.$executeRaw`UPDATE sites SET name = name || ' (changed)' WHERE tenant_id = ${company.id}::uuid`;
      await c.$executeRaw`UPDATE employees SET name = name || ' (changed)' WHERE tenant_id = ${company.id}::uuid`;
      await c.$executeRaw`UPDATE attendance_entries SET remarks = 'changed' WHERE tenant_id = ${company.id}::uuid`;
      await c.$executeRaw`DELETE FROM notifications WHERE tenant_id = ${company.id}::uuid`;
      const doc = await c.employeeFile.findFirst({ where: { tenantId: company.id, kind: { not: 'photo' } } });
      if (doc) fs.rmSync(path.join(place('new').files, company.id, doc.sha256), { force: true });
    });
    const back = await step('the owner puts the backup back', () => appStep(['company-restore', made.name, login], NEW, 'new'));
    const restored = await fingerprint(NEW, company.id);
    // By design (backups.service.ts): the audit log is only added to; notifications are emptied, as they point at replaced records;
    // users are merged, which signs everybody out; the company keeps the status and modules the platform owner gave it.
    const byDesign = ['audit_logs', 'notifications', 'notification_deliveries', 'offline_sends', 'users', 'companies'];
    const changed = differences(kept, restored), unexpected = changed.filter((d) => !byDesign.some((e) => d.startsWith(`${e} `)));
    expect(!unexpected.length, `every company table is as it was when the backup was made${unexpected.length ? `; different: ${unexpected.join(', ')}` : ''} (by design not: ${changed.filter((d) => !unexpected.includes(d)).map((d) => d.split(' ')[0]).join(', ') || 'nothing'})`);
    const usersNow = await people(), companyNow = await details();
    await c.$disconnect();
    expect(JSON.stringify(usersNow) === JSON.stringify(usersThen) && JSON.stringify(companyNow) === JSON.stringify(companyThen), `the same people with the same roles (${usersNow.length}), and the same company details`);
    const filesNow = filesIn(path.join(place('new').files, company.id)), filesThen = filesIn(path.join(place('old').files, company.id));
    expect([...filesThen].every(([p, h]) => filesNow.get(p) === h), `its photos and documents are all there again (${filesNow.size}); restore said: ${JSON.stringify(back).slice(0, 160)}`);
  };
  await roundTrip('DEMO', 'demo.admin');
  const again = await step('everybody signs in again', (): Promise<CheckOut> => appStep(['check'], NEW, 'new'), (r) => `${r.sameFiles} of ${r.files} documents`);
  expect(!again.broken.length, 'after the restore the program works and sends every document');
  if (big) { await appStep(['big-owner'], NEW, 'new'); await roundTrip('T_PERF', 'perf.owner'); }

  console.log(`\n${failures.length ? `${failures.length} FAILED:\n  ${failures.join('\n  ')}` : 'Everything came back.'}`);
  return failures.length;
}

/** As the API role, on the restored copy: no company rows without a company set, and audit rows cannot be changed. */
async function rlsHolds(db: string) {
  const c = new PrismaClient({ datasources: { db: { url: urlOf(APP, db) } } });
  try {
    const [seen] = await c.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM employees`;
    const changed = await c.$executeRaw`UPDATE audit_logs SET action = action`.then(() => 'changed', (e: Error) => (/permission denied/i.test(e.message) ? 'refused' : `error: ${e.message.slice(0, 80)}`));
    return { ok: seen!.n === 0 && changed === 'refused', note: `${seen!.n} people seen, audit change ${changed}` };
  } finally { await c.$disconnect(); }
}

main().then(async (failed) => {
  if (!keep) { await drop(OLD); await drop(NEW); fs.rmSync(work, { recursive: true, force: true }); }
  await control.$disconnect();
  process.exit(failed ? 1 : 0);
}, async (e) => {
  console.error(clean(String(e?.stack ?? e)));
  if (!keep) { await drop(OLD).catch(() => undefined); await drop(NEW).catch(() => undefined); fs.rmSync(work, { recursive: true, force: true }); }
  await control.$disconnect();
  process.exit(2);
});
