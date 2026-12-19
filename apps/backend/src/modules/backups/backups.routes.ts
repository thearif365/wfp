import express, { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth';
import { h } from '../../utils/http';
import { badRequest } from '../../utils/errors';
import * as svc from './backups.service';

/**
 * Company backups, Super Administrator only. Files are kept on the server (BACKUP_DIR/companies/<company id>).
 * The platform owner's backups are under /platform/backups (platform.routes).
 */
export const backupsRouter = Router();
backupsRouter.use('/backups', requireAuth, requireRole('company_owner'));

/** Up to 200 MB of backup file, sent as the raw request body. */
export const rawBackup = express.raw({ type: () => true, limit: '200mb' });

backupsRouter.get('/backups', h(async (req, res) => {
  res.json({ data: await svc.listBackups(req.ctx!.tenantId!) });
}));

backupsRouter.post('/backups', h(async (req, res) => {
  res.status(201).json({ data: await svc.writeBackup(req.ctx!, req.ctx!.tenantId!, 'manual') });
}));

backupsRouter.get('/backups/:name/download', h(async (req, res) => {
  const bytes = await svc.readBackupBytes(req.ctx!.tenantId!, req.params.name);
  res.setHeader('Content-Type', 'application/gzip');
  res.setHeader('Content-Disposition', `attachment; filename="${svc.checkName(req.params.name)}"`);
  res.send(bytes);
}));

backupsRouter.post('/backups/:name/restore', h(async (req, res) => {
  const bytes = await svc.readBackupBytes(req.ctx!.tenantId!, req.params.name);
  res.json({ data: await svc.restoreFromBytes(req.ctx!, req.ctx!.tenantId!, bytes) });
}));

backupsRouter.post('/backups/restore', rawBackup, h(async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw badRequest('Pick a backup file to restore.');
  res.json({ data: await svc.restoreFromBytes(req.ctx!, req.ctx!.tenantId!, req.body) });
}));

backupsRouter.delete('/backups/:name', h(async (req, res) => {
  await svc.deleteBackup(req.ctx!.tenantId!, req.params.name);
  res.json({ data: { ok: true } });
}));
