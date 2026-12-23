import path from 'node:path';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../middleware/auth';
import { h, inCtx, searchOf } from '../../utils/http';
import * as svc from './platform.service';
import { getPlatformSettings } from '../../services/settings';
import { listAudit } from '../settings/settings.service';
import { auditQuery, blankToUndefined } from '../settings/settings.routes';
import * as backups from '../backups/database-backups';
import * as companyBackups from '../backups/backups.service';
import { backupRoot } from '../backups/backups.service';
import { rawBackup, sendRestore } from '../backups/backups.routes';
import { restoreJob } from '../backups/restore-jobs';
import { audit } from '../../services/audit';
import { badRequest } from '../../utils/errors';
import { saveLogo } from '../../services/brand';
import { removeCompanyFiles } from '../../services/files';

/** Platform owner only: companies, platform defaults, themes. */
export const platformRouter = Router();
platformRouter.use(requireAuth, requireRole('platform_owner'));

const text = (max = 120) => z.string().trim().max(max).optional().nullable().transform((v) => v || null);
const code = z.string().trim().min(2, 'Code: at least 2 characters').max(10).regex(/^[A-Za-z0-9_-]+$/, 'Code: letters, digits, - or _ only').transform((s) => s.toUpperCase());

const companySchema = z.object({
  code,
  name: z.string().trim().min(1, 'Name is required').max(120),
  address: text(250), phone: text(40), email: text(120),
  status: z.enum(['active', 'suspended']).optional(),
  isDemo: z.boolean().optional(),
  enabledModules: z.array(z.string()).default([]),
  settings: z.record(z.unknown()).optional(),
});

const newCompanySchema = companySchema.extend({
  owner: z.object({ loginId: z.string().trim().min(1), name: z.string().trim().min(1).max(120), password: z.string() }),
  firstSite: z.object({ code, name: z.string().trim().min(1).max(120) }).optional(),
  /** checklist | copy | empty; left out = the platform setting newCompanyStart. copy needs copyFrom (a company id). */
  start: z.enum(['checklist', 'copy', 'empty']).optional(),
  copyFrom: z.string().uuid().optional(),
});

platformRouter.get('/companies', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => svc.listCompanies(tx, req.ctx!, searchOf(req))) });
}));
platformRouter.post('/companies', h(async (req, res) => {
  const body = newCompanySchema.parse(req.body);
  res.status(201).json({ data: await inCtx(req, (tx) => svc.createCompany(tx, req.ctx!, body)) });
}));
platformRouter.put('/companies/:id', h(async (req, res) => {
  const body = companySchema.parse(req.body);
  res.json({ data: await inCtx(req, (tx) => svc.updateCompany(tx, req.ctx!, req.params.id, body)) });
}));
platformRouter.delete('/companies/:id', h(async (req, res) => {
  await inCtx(req, (tx) => svc.deleteCompany(tx, req.ctx!, req.params.id));
  await removeCompanyFiles(req.params.id);
  res.json({ data: { ok: true } });
}));
platformRouter.put('/companies/:id/owner-password', h(async (req, res) => {
  const { password, phoneCodeOff } = z.object({ password: z.string(), phoneCodeOff: z.boolean().default(false) }).parse(req.body);
  res.json({ data: await inCtx(req, (tx) => svc.resetOwnerPassword(tx, req.ctx!, req.params.id, password, phoneCodeOff)) });
}));

platformRouter.get('/settings', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => svc.readPlatformSettings(tx)) });
}));
platformRouter.put('/settings', h(async (req, res) => {
  const body = z.object({ settings: z.record(z.unknown()).optional(), enabledModules: z.array(z.string()).optional() }).parse(req.body);
  res.json({ data: await inCtx(req, (tx) => svc.savePlatformSettings(tx, req.ctx!, body)) });
}));

/** Branding logo (or, with which = group, the group's logo at the foot of the sign-in page): a data URL (PNG, JPG or WebP, 300 KB at most), or null to remove it. */
platformRouter.put('/brand/logo', h(async (req, res) => {
  const { logo, which } = z.object({ logo: z.string().max(500_000).nullable(), which: z.enum(['main', 'group']).default('main') }).parse(req.body);
  res.json({ data: await inCtx(req, (tx) => saveLogo(tx, req.ctx!, logo, which)) });
}));

const themeSchema = z.object({
  key: z.string().trim().min(2).max(30).regex(/^[a-z0-9-]+$/, 'Key: lower-case letters, digits and dashes'),
  name: z.string().trim().min(1).max(60),
  tokens: z.record(z.string()),
  sort: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});
platformRouter.get('/themes', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => svc.listThemes(tx)) });
}));
platformRouter.post('/themes', h(async (req, res) => {
  const body = themeSchema.parse(req.body);
  res.status(201).json({ data: await inCtx(req, (tx) => svc.saveTheme(tx, req.ctx!, null, body)) });
}));
platformRouter.put('/themes/:id', h(async (req, res) => {
  const body = themeSchema.parse(req.body);
  res.json({ data: await inCtx(req, (tx) => svc.saveTheme(tx, req.ctx!, req.params.id, body)) });
}));
platformRouter.delete('/themes/:id', h(async (req, res) => {
  await inCtx(req, (tx) => svc.deleteTheme(tx, req.ctx!, req.params.id));
  res.json({ data: { ok: true } });
}));

// Audit log (Phase 9): every company's rows and the platform's own (?companyId = id or "platform").
platformRouter.get('/audit', h(async (req, res) => {
  const q = auditQuery.parse(blankToUndefined(req.query));
  res.json({ data: await inCtx(req, async (tx) => listAudit(tx, q, String((await getPlatformSettings(tx)).timezone || 'Asia/Karachi'), true)) });
}));

// ---------- Backups (Phase 9) ----------
// The whole database (pg_dump) and every company's own backup files. A company is restored from here
// like the owner does it; the whole database is put back by hand with pg_restore (README).

platformRouter.get('/backups', h(async (req, res) => {
  const settings = await inCtx(req, (tx) => getPlatformSettings(tx));
  res.json({
    data: {
      companies: await backups.companySummaries(req.ctx!.userId),
      database: await backups.listDumps(),
      pgDump: backups.findPgDump(),
      folder: backupRoot(),
      lastRun: await backups.lastRun(req.ctx!.userId),
      running: backups.isRunning(),
      schedule: { daily: settings.backupDaily, time: settings.backupTime, keepDays: settings.backupKeepDays, timezone: settings.timezone, copyDir: backups.copyDir() ? path.resolve(backups.copyDir()) : null },
    },
  });
}));
platformRouter.post('/backups/run', h(async (req, res) => {
  res.json({ data: await backups.runAll(req.ctx!.userId) });
}));
platformRouter.post('/backups/database', h(async (req, res) => {
  const d = await backups.dumpDatabase('manual');
  await inCtx(req, (tx) => audit(tx, req.ctx!, { action: 'backup', entity: 'database', after: d }));
  res.status(201).json({ data: d });
}));
platformRouter.get('/backups/database/:name/download', h(async (req, res) => {
  res.download(backups.dumpPath(req.params.name), req.params.name, (err) => { if (err && !res.headersSent) res.status(404).json({ error: { code: 'not_found', message: 'Backup not found.' } }); });
}));
platformRouter.delete('/backups/database/:name', h(async (req, res) => {
  await backups.deleteDump(req.params.name);
  res.json({ data: { ok: true } });
}));

const companyOf = (req: Request) => z.string().uuid().parse(req.params.id);
const asPlatform = (req: Request) => ({ userId: req.ctx!.userId, platform: true });
platformRouter.get('/backups/companies/:id', h(async (req, res) => {
  res.json({ data: await companyBackups.listBackups(companyOf(req)) });
}));
platformRouter.post('/backups/companies/:id', h(async (req, res) => {
  res.status(201).json({ data: await companyBackups.writeBackup(asPlatform(req), companyOf(req), 'manual') });
}));
platformRouter.get('/backups/companies/:id/:name/download', h(async (req, res) => {
  const bytes = await companyBackups.readBackupBytes(companyOf(req), req.params.name);
  res.setHeader('Content-Type', 'application/gzip');
  res.setHeader('Content-Disposition', `attachment; filename="${companyBackups.checkName(req.params.name)}"`);
  res.send(bytes);
}));
platformRouter.get('/backups/companies/:id/restore-status', h(async (req, res) => {
  res.json({ data: restoreJob(companyOf(req)) });
}));
platformRouter.post('/backups/companies/:id/restore', rawBackup, h(async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw badRequest('Pick a backup file to restore.');
  await sendRestore(req, res, asPlatform(req), companyOf(req), req.body);
}));
platformRouter.post('/backups/companies/:id/:name/restore', h(async (req, res) => {
  const bytes = await companyBackups.readBackupBytes(companyOf(req), req.params.name);
  await sendRestore(req, res, asPlatform(req), companyOf(req), bytes);
}));
platformRouter.delete('/backups/companies/:id/:name', h(async (req, res) => {
  await companyBackups.deleteBackup(companyOf(req), req.params.name, true);
  res.json({ data: { ok: true } });
}));
