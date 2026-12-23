import express, { Router, type Request, type Response } from 'express';
import type { DbCtx } from '../../db/prisma';
import { requireAuth, requireRole } from '../../middleware/auth';
import { h } from '../../utils/http';
import { badRequest } from '../../utils/errors';
import * as svc from './backups.service';
import { restoreJob, restoreNow, startRestore } from './restore-jobs';

/**
 * Company backups, Super Administrator only. Files are kept on the server (BACKUP_DIR/companies/<company id>).
 * The platform owner's backups are under /platform/backups (platform.routes).
 */
export const backupsRouter = Router();
backupsRouter.use('/backups', requireAuth, requireRole('company_owner'));

/** Up to 200 MB of backup file, sent as the raw request body. */
export const rawBackup = express.raw({ type: () => true, limit: '200mb' });

/**
 * A restore answers 202 at once and goes on in the background (GET …/restore-status says how it is going);
 * with ?wait=true it answers 200 with the result at the end (scripts; not through Cloudflare, which gives up after ~100 s).
 */
export async function sendRestore(req: Request, res: Response, ctx: DbCtx, companyId: string, bytes: Buffer) {
  if (req.query.wait === 'true') { res.json({ data: await restoreNow(ctx, companyId, bytes) }); return; }
  res.status(202).json({ data: startRestore(ctx, companyId, bytes) });
}

backupsRouter.get('/backups', h(async (req, res) => {
  res.json({ data: await svc.listBackups(req.ctx!.tenantId!) });
}));

backupsRouter.post('/backups', h(async (req, res) => {
  res.status(201).json({ data: await svc.writeBackup(req.ctx!, req.ctx!.tenantId!, 'manual') });
}));

backupsRouter.get('/backups/restore-status', h(async (req, res) => {
  res.json({ data: restoreJob(req.ctx!.tenantId!) });
}));

backupsRouter.get('/backups/:name/download', h(async (req, res) => {
  const bytes = await svc.readBackupBytes(req.ctx!.tenantId!, req.params.name);
  res.setHeader('Content-Type', 'application/gzip');
  res.setHeader('Content-Disposition', `attachment; filename="${svc.checkName(req.params.name)}"`);
  res.send(bytes);
}));

backupsRouter.post('/backups/:name/restore', h(async (req, res) => {
  const bytes = await svc.readBackupBytes(req.ctx!.tenantId!, req.params.name);
  await sendRestore(req, res, req.ctx!, req.ctx!.tenantId!, bytes);
}));

backupsRouter.post('/backups/restore', rawBackup, h(async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw badRequest('Pick a backup file to restore.');
  await sendRestore(req, res, req.ctx!, req.ctx!.tenantId!, req.body);
}));

backupsRouter.delete('/backups/:name', h(async (req, res) => {
  await svc.deleteBackup(req.ctx!.tenantId!, req.params.name);
  res.json({ data: { ok: true } });
}));
