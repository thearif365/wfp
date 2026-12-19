import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../middleware/auth';
import { getSetting } from '../../services/settings';
import { h, inCtx } from '../../utils/http';
import { date } from '../../utils/schemas';
import * as svc from './settings.service';

/**
 * Settings (Phase 9), Super Administrator: document number formats and the audit log.
 * The platform owner's audit log is GET /platform/audit (platform.routes).
 */
export const settingsRouter = Router();
settingsRouter.use(['/number-formats', '/audit'], requireAuth, requireRole('company_owner'));

settingsRouter.get('/number-formats', h(async (req, res) => {
  const siteId = z.string().uuid().optional().parse(req.query.siteId || undefined);
  res.json({ data: await inCtx(req, (tx) => svc.listNumberFormats(tx, req.ctx!.tenantId!, siteId)) });
}));
settingsRouter.put('/number-formats/:code', h(async (req, res) => {
  const body = z.object({
    prefix: z.string({ required_error: 'Type a prefix.' }).max(20),
    format: z.string({ required_error: 'Type a format.' }).max(80),
    padding: z.coerce.number().int('Digits must be a whole number.'),
  }).parse(req.body);
  res.json({ data: await inCtx(req, (tx) => svc.updateNumberFormat(tx, req.ctx!, req.params.code, body)) });
}));

export const auditQuery = z.object({
  from: date.optional(), to: date.optional(), entity: z.string().max(60).optional(), action: z.string().max(40).optional(),
  userId: z.string().uuid().optional(), q: z.string().max(100).optional(), page: z.coerce.number().int().min(1).max(10000).optional(),
  companyId: z.string().max(40).optional(),
});
const blankToUndefined = (q: Record<string, unknown>) => Object.fromEntries(Object.entries(q).map(([k, v]) => [k, v === '' ? undefined : v]));

settingsRouter.get('/audit', h(async (req, res) => {
  const q = auditQuery.omit({ companyId: true }).parse(blankToUndefined(req.query));
  res.json({ data: await inCtx(req, async (tx) => svc.listAudit(tx, q, String(await getSetting(tx, req.ctx!.tenantId!, 'timezone') || 'Asia/Karachi'))) });
}));
export { blankToUndefined };
