import fs from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { toScreenSize } from '@wfp/shared';
import { env, repoRoot } from '../../config/env';
import { unlockPayroll, withContext, type DbCtx, type Tx } from '../../db/prisma';
import { audit } from '../../services/audit';
import { provisionCompany } from '../../services/company-setup';
import { companyFiles, copyMissing, sweepFiles } from '../../services/files';
import { badRequest, notFound } from '../../utils/errors';

/**
 * Company backups (Phase 9). One file per company: every row of every company table as JSON, gzipped.
 * Read and written as the application role inside the company's context, so row-level security
 * still guards both directions: a file can only ever touch the company it belongs to.
 * Photos and documents are not in it: their content is copied beside it, to companies/<id>/files, where every backup of the
 * company shares it (a file never changes, so each is copied once). A restore brings back what is missing from there.
 * Audit logs are never in a file and never replaced (they are append-only).
 */

export const BACKUP_FORMAT = 'workforce-payroll-company';
export const BACKUP_VERSION = 1;
export type BackupKind = 'manual' | 'auto' | 'safety';
export const BACKUP_KINDS: BackupKind[] = ['manual', 'auto', 'safety'];

/**
 * Tables with tenant_id that are not copied: audit_logs is append-only; users are merged, not replaced. Notifications point at
 * records a restore replaces: a restore empties them instead.
 */
const NOT_REPLACED = new Set(['audit_logs', 'users', 'notifications', 'notification_deliveries', 'offline_sends']);
/** Company profile fields restored from the file. Status and modules stay as the platform owner set them. */
const PROFILE = ['name', 'address', 'phone', 'email'] as const;

export interface BackupFile {
  format: string;
  version: number;
  createdAt: string;
  kind: BackupKind;
  company: { id: string; code: string; name: string; address: string | null; phone: string | null; email: string | null };
  users: Record<string, unknown>[];
  columns: Record<string, string[]>;
  tables: Record<string, Record<string, unknown>[]>;
}

// ---------- where files live ----------

/** Read on every call so tests (and a changed setting) can point it elsewhere. */
export const backupRoot = () => path.resolve(process.env.BACKUP_DIR || env.BACKUP_DIR || path.join(repoRoot, 'backups'));
export const companyDir = (companyId: string) => path.join(backupRoot(), 'companies', companyId);

const NAME_RE = /^([A-Za-z0-9_-]{1,40})-(\d{8}-\d{6})-(manual|auto|safety)\.json\.gz$/;
/** Refuses anything that is not one of our own file names (no paths, no other files). */
export function checkName(name: string) {
  if (!NAME_RE.test(name)) throw notFound('Backup');
  return name;
}

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const safeCode = (code: string) => code.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 40) || 'company';

export interface BackupInfo { name: string; kind: BackupKind; createdAt: string; size: number }

export async function listBackups(companyId: string): Promise<BackupInfo[]> {
  const dir = companyDir(companyId);
  const names = await fs.readdir(dir).catch(() => [] as string[]);
  const out: BackupInfo[] = [];
  for (const name of names) {
    const m = NAME_RE.exec(name);
    if (!m) continue;
    const st = await fs.stat(path.join(dir, name)).catch(() => null);
    if (!st?.isFile()) continue;
    const t = m[2];
    const createdAt = `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}T${t.slice(9, 11)}:${t.slice(11, 13)}:${t.slice(13, 15)}Z`;
    out.push({ name, kind: m[3] as BackupKind, createdAt, size: st.size });
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.name.localeCompare(a.name));
}

export async function readBackupBytes(companyId: string, name: string) {
  return fs.readFile(path.join(companyDir(companyId), checkName(name))).catch(() => { throw notFound('Backup'); });
}

export async function deleteBackup(companyId: string, name: string, allowAuto = false) {
  const m = NAME_RE.exec(checkName(name))!;
  if (m[3] === 'auto' && !allowAuto) throw badRequest('Daily backups are removed by themselves after the days the platform owner set.');
  await fs.unlink(path.join(companyDir(companyId), name)).catch(() => { throw notFound('Backup'); });
}

// ---------- table discovery ----------

interface TableInfo { name: string; columns: string[]; textCols: Set<string> }

/** Company tables (tenant_id present) in an order where parents come before children. */
export async function companyTables(tx: Tx): Promise<TableInfo[]> {
  const cols = await tx.$queryRawUnsafe<{ table_name: string; column_name: string; data_type: string }[]>(
    `SELECT c.table_name, c.column_name, c.data_type
       FROM information_schema.columns c
       JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
      WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE'
        AND c.is_generated = 'NEVER' AND coalesce(c.identity_generation, '') <> 'ALWAYS'
        AND c.table_name IN (SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'tenant_id')
      ORDER BY c.table_name, c.ordinal_position`);
  const byTable = new Map<string, TableInfo>();
  for (const c of cols) {
    if (NOT_REPLACED.has(c.table_name)) continue;
    const t = byTable.get(c.table_name) ?? { name: c.table_name, columns: [], textCols: new Set<string>() };
    t.columns.push(c.column_name);
    // Exact numbers travel as text so nothing is rounded on the way through JavaScript.
    if (['numeric', 'bigint', 'money'].includes(c.data_type)) t.textCols.add(c.column_name);
    byTable.set(c.table_name, t);
  }
  const fks = await tx.$queryRawUnsafe<{ child: string; parent: string }[]>(
    `SELECT conrelid::regclass::text AS child, confrelid::regclass::text AS parent
       FROM pg_constraint WHERE contype = 'f' AND connamespace = 'public'::regnamespace`);
  const parents = new Map<string, Set<string>>();
  for (const f of fks) {
    const child = f.child.replace(/"/g, ''), parent = f.parent.replace(/"/g, '');
    if (child === parent || !byTable.has(child) || !byTable.has(parent)) continue;
    if (!parents.has(child)) parents.set(child, new Set());
    parents.get(child)!.add(parent);
  }
  const order: TableInfo[] = [];
  const seen = new Set<string>();
  const visit = (name: string, trail: Set<string>) => {
    if (seen.has(name) || trail.has(name)) return;
    trail.add(name);
    for (const p of [...(parents.get(name) ?? [])].sort()) visit(p, trail);
    seen.add(name);
    order.push(byTable.get(name)!);
  };
  for (const name of [...byTable.keys()].sort()) visit(name, new Set());
  return order;
}

const q = (ident: string) => `"${ident.replace(/"/g, '""')}"`;

// ---------- make a backup ----------

/** Reads the whole company inside a transaction whose context is already that company. */
export async function exportCompany(tx: Tx, companyId: string, kind: BackupKind): Promise<BackupFile> {
  const company = await tx.company.findUnique({ where: { id: companyId } });
  if (!company) throw notFound('Company');
  const tables = await companyTables(tx);
  const out: BackupFile = {
    format: BACKUP_FORMAT, version: BACKUP_VERSION, createdAt: new Date().toISOString(), kind,
    company: { id: company.id, code: company.code, name: company.name, address: company.address, phone: company.phone, email: company.email },
    users: [], columns: {}, tables: {},
  };
  for (const t of tables) {
    const select = t.columns.map((c) => (t.textCols.has(c) ? `${q(c)}::text AS ${q(c)}` : q(c))).join(', ');
    const [row] = await tx.$queryRawUnsafe<{ rows: Record<string, unknown>[] }[]>(
      `SELECT coalesce(json_agg(r), '[]'::json) AS rows FROM (SELECT ${select} FROM ${q(t.name)} WHERE tenant_id = $1::uuid) r`, companyId);
    out.columns[t.name] = t.columns;
    out.tables[t.name] = row.rows;
  }
  out.users = (await tx.user.findMany({ where: { tenantId: companyId } })).map((u) => ({
    id: u.id, loginId: u.loginId, name: u.name, passwordHash: u.passwordHash, role: u.role, themeKey: u.themeKey, screenSize: u.screenSize, isActive: u.isActive, newSites: u.newSites, notificationsOff: u.notificationsOff,
    mobile: u.mobile, pinHash: u.pinHash,
  }));
  return out;
}

/** Where backups keep the content of photos and documents. */
export const backupFiles = (companyId: string) => path.join(companyDir(companyId), 'files');
const hashesIn = (b: BackupFile) => (b.tables.employee_files ?? []).map((r) => String(r.sha256));

const encode = (b: BackupFile) => gzipSync(Buffer.from(JSON.stringify(b), 'utf8'));

/** Makes a backup file for one company and saves it. ctx acts inside the company (owner, or platform owner/scheduler). */
export async function writeBackup(ctx: DbCtx, companyId: string, kind: BackupKind) {
  const file = await withContext({ ...ctx, tenantId: companyId }, (tx) => exportCompany(tx, companyId, kind), { timeout: 120_000 });
  const dir = companyDir(companyId);
  await fs.mkdir(dir, { recursive: true });
  const name = `${safeCode(file.company.code)}-${stamp(new Date(file.createdAt))}-${kind}.json.gz`;
  // Write to a temporary name first so a half-written file never looks like a backup.
  const tmp = path.join(dir, `${name}.part`);
  await fs.writeFile(tmp, encode(file));
  await fs.rename(tmp, path.join(dir, name));
  const tables = Object.values(file.tables).reduce((n, r) => n + r.length, 0);
  const filesMissing = await copyMissing(companyFiles(companyId), backupFiles(companyId), hashesIn(file));
  if (kind === 'auto') await sweepFiles(companyId, new Set(hashesIn(file)));
  return { name, rows: tables, createdAt: file.createdAt, filesMissing };
}

// ---------- restore ----------

/** The largest backup that can be opened (unpacked): bigger than any company's records, and about what JavaScript can read as text. */
const MAX_UNPACKED = 500 * 1024 * 1024;

export function decodeBackup(bytes: Buffer, maxUnpacked = MAX_UNPACKED): BackupFile {
  let text: string;
  try {
    // A small file that unpacks to something enormous is refused instead of filling the memory.
    text = (bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes, { maxOutputLength: maxUnpacked }) : bytes).toString('utf8');
  } catch { throw badRequest('This file could not be opened. Pick a backup file made by this program.'); }
  let f: BackupFile;
  try { f = JSON.parse(text); } catch { throw badRequest('This file is not a backup made by this program.'); }
  if (f?.format !== BACKUP_FORMAT || typeof f.version !== 'number' || !f.company?.id || typeof f.tables !== 'object' || typeof f.columns !== 'object' || !Array.isArray(f.users)) {
    throw badRequest('This file is not a backup made by this program.');
  }
  if (f.version > BACKUP_VERSION) throw badRequest('This backup was made by a newer version of the program. Update the program first.');
  const okColumns = Object.values(f.columns).every((c) => Array.isArray(c) && c.every((x) => typeof x === 'string'));
  const okTables = Object.values(f.tables).every((rows) => Array.isArray(rows) && rows.every((r) => !!r && typeof r === 'object' && !Array.isArray(r)));
  if (!okColumns || !okTables || f.users.some((u) => !u || typeof u !== 'object')) throw badRequest('This backup file is damaged.');
  return f;
}

export interface RestoreResult { rows: number; usersRestored: number; usersSwitchedOff: number; usersSkipped: string[]; safetyCopy: string | null; /** Photos and documents whose content is neither here nor in the backups. */ filesMissing: number }

/**
 * Replaces the company's data with the file's. Runs inside one transaction: it all happens or nothing does.
 * The person restoring keeps their own account and stays signed in; everyone else is signed out.
 * Users in the file come back as they were (password, role, on/off); users added since are switched off.
 */
export async function restoreCompany(tx: Tx, ctx: DbCtx, companyId: string, f: BackupFile): Promise<Omit<RestoreResult, 'safetyCopy' | 'filesMissing'>> {
  if (f.company.id !== companyId) throw badRequest(`This backup belongs to another company (${f.company.code}). Pick a backup of this company.`);
  const tables = await companyTables(tx);
  const known = new Map(tables.map((t) => [t.name, t]));
  for (const [name, cols] of Object.entries(f.columns)) {
    const t = known.get(name);
    if (!t || cols.some((c) => !t.columns.includes(c))) throw badRequest('This backup was made by a newer version of the program. Update the program first.');
  }
  for (const [name, rows] of Object.entries(f.tables)) {
    if (!known.has(name) || !Array.isArray(rows)) throw badRequest('This backup file is damaged.');
    if (rows.some((r) => r.tenant_id !== companyId)) throw badRequest('This backup file is damaged: it has rows of another company.');
  }

  const before = await tx.company.findUnique({ where: { id: companyId } });
  if (!before) throw notFound('Company');

  // 1. Empty the company's tables, children first.
  await unlockPayroll(tx);
  await tx.notification.deleteMany({ where: { tenantId: companyId } });
  for (const t of [...tables].reverse()) await tx.$executeRawUnsafe(`DELETE FROM ${q(t.name)} WHERE tenant_id = $1::uuid`, companyId);

  // 2. Users: merged by id. The person restoring is left exactly as they are.
  const current = await tx.user.findMany({ where: { tenantId: companyId } });
  const currentIds = new Set(current.map((u) => u.id));
  const fileIds = new Set<string>();
  let usersRestored = 0;
  const usersSkipped: string[] = [];
  for (const u of f.users as { id: string; loginId: string; name: string; passwordHash: string; role: string; themeKey: string | null; screenSize?: string; isActive: boolean; newSites?: boolean; notificationsOff?: string[]; mobile?: string | null; pinHash?: string | null }[]) {
    fileIds.add(u.id);
    if (u.id === ctx.userId) continue;
    if (!['company_owner', 'user'].includes(u.role)) continue;
    const data = { name: u.name, passwordHash: u.passwordHash, role: u.role, themeKey: u.themeKey ?? null, screenSize: toScreenSize(u.screenSize), isActive: !!u.isActive, newSites: !!u.newSites, notificationsOff: Array.isArray(u.notificationsOff) ? u.notificationsOff.map(String) : [], failedLogins: 0, lockedUntil: null,
      mobile: null as string | null, pinHash: null as string | null };
    // PIN sign-in comes back too, unless someone else (any company) signs in with that mobile number by now. Older files have none.
    if (u.mobile && u.pinHash && u.role === 'user') {
      const pinHolder = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM auth_find_mobile(${u.mobile})`;
      if (!pinHolder.length || pinHolder[0].id === u.id) Object.assign(data, { mobile: u.mobile, pinHash: u.pinHash });
    }
    // Is the User ID now held by someone else (any company)? Checked first: a failed statement would end the transaction.
    const holder = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM auth_find_user(${u.loginId})`;
    const taken = holder.length > 0 && holder[0].id !== u.id;
    if (currentIds.has(u.id)) {
      await tx.user.update({ where: { id: u.id }, data: { ...data, ...(taken ? {} : { loginId: u.loginId }), tokenVersion: { increment: 1 } } });
      usersRestored += 1;
    } else if (taken) {
      usersSkipped.push(u.loginId);
    } else {
      await tx.user.create({ data: { ...data, id: u.id, loginId: u.loginId, tenantId: companyId } });
      usersRestored += 1;
    }
  }
  let usersSwitchedOff = 0;
  for (const u of current) {
    if (u.id === ctx.userId || fileIds.has(u.id)) continue;
    await tx.user.update({ where: { id: u.id }, data: { isActive: false, tokenVersion: { increment: 1 } } });
    usersSwitchedOff += 1;
  }
  const users = new Set((await tx.user.findMany({ where: { tenantId: companyId }, select: { id: true } })).map((u) => u.id));

  // 3. Put the rows back, parents first, using only the columns the file has (new columns take their defaults).
  let rows = 0;
  for (const t of tables) {
    let data = f.tables[t.name] ?? [];
    if (t.name === 'user_sites') data = data.filter((r) => users.has(String(r.user_id)));
    // A user who did not come back: the site keeps their name in its history, without the link.
    if (t.name === 'site_people') data = data.map((r) => (r.user_id && !users.has(String(r.user_id)) ? { ...r, user_id: null } : r));
    if (!data.length) continue;
    const cols = (f.columns[t.name] ?? t.columns).map(q).join(', ');
    for (let i = 0; i < data.length; i += 2000) {
      await tx.$executeRawUnsafe(
        `INSERT INTO ${q(t.name)} (${cols}) SELECT ${cols} FROM json_populate_recordset(NULL::${q(t.name)}, $1::json)`,
        JSON.stringify(data.slice(i, i + 2000)));
    }
    rows += data.length;
  }

  await bringUpToDate(tx, companyId, tables.some((t) => !f.columns[t.name]));

  // 4. Company profile from the file; status and modules stay as they are.
  const profile = Object.fromEntries(PROFILE.map((k) => [k, f.company[k] ?? (k === 'name' ? before.name : null)]));
  await tx.company.update({ where: { id: companyId }, data: profile });

  await audit(tx, ctx, {
    action: 'restore', entity: 'company', recordId: companyId,
    before: { name: before.name },
    after: { backupMadeAt: f.createdAt, kind: f.kind, rows, usersRestored, usersSwitchedOff, usersSkipped },
  });
  return { rows, usersRestored, usersSwitchedOff, usersSkipped };
}

/**
 * A file from an earlier version holds what was true then. What a migration did to the company's rows since must be done to these too:
 * ADD A STEP HERE WHEN A MIGRATION MOVES COMPANY DATA. Tables the file does not know get their starting entries.
 */
async function bringUpToDate(tx: Tx, tenantId: string, older: boolean) {
  if (older) await provisionCompany(tx, tenantId);
  // Migration 20261219195858_rule_approval: two settings on site transfers became rules.
  const old = new Map((await tx.companySetting.findMany({ where: { tenantId, key: { in: ['transferApproval', 'transferOwnApproval'] } } })).map((s) => [s.key, s.value]));
  if (!old.size) return;
  const how = old.get('transferApproval'), row = { tenantId, fromDate: new Date(Date.now() - 86_400_000), status: 'active', reason: 'Moved from the company settings', createdBy: 'System', createdById: '00000000-0000-0000-0000-000000000000' };
  if (how === 'project' || how === 'never') await tx.rule.create({ data: { ...row, key: 'transfer.approval', value: { how }, before: { how: 'always' } } });
  if (old.get('transferOwnApproval') === 'other') await tx.rule.create({ data: { ...row, key: 'own.transfer', value: { yes: false }, before: { yes: true } } });
  await tx.companySetting.deleteMany({ where: { tenantId, key: { in: [...old.keys()] } } });
}

/** Reads the file and checks it is a backup of this company (before anything changes). */
export function checkRestore(companyId: string, bytes: Buffer): BackupFile {
  const f = decodeBackup(bytes);
  if (f.company.id !== companyId) throw badRequest(`This backup belongs to another company (${f.company.code}). Pick a backup of this company.`);
  return f;
}

/** Safety copy first, then the restore in one long transaction. Routes run it through restore-jobs (in the background). */
export async function restoreFromBytes(ctx: DbCtx, companyId: string, bytes: Buffer): Promise<RestoreResult> {
  return restoreFile(ctx, companyId, checkRestore(companyId, bytes));
}

export async function restoreFile(ctx: DbCtx, companyId: string, f: BackupFile): Promise<RestoreResult> {
  const safety = await writeBackup(ctx, companyId, 'safety');
  const r = await withContext({ ...ctx, tenantId: companyId }, (tx) => restoreCompany(tx, ctx, companyId, f), { timeout: 600_000 });
  const filesMissing = await copyMissing(backupFiles(companyId), companyFiles(companyId), hashesIn(f));
  return { ...r, safetyCopy: safety.name, filesMissing };
}
