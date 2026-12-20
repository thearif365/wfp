import { NOTIFICATION_KEYS } from '@wfp/shared';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../middleware/auth';
import { h, inCtx } from '../../utils/http';
import * as svc from './notifications.service';

/** A person's own notifications and which kinds they want. People of a company only; nothing here takes a site. */
export const notificationsRouter = Router();
notificationsRouter.use('/notifications', requireAuth, requireRole('company_owner', 'user'));

const list = z.object({ unread: z.enum(['0', '1']).optional(), page: z.coerce.number().int().min(1).max(10_000).optional(), pageSize: z.coerce.number().int().min(1).max(500).optional() });
notificationsRouter.get('/notifications', h(async (req, res) => {
  const q = list.parse(req.query);
  res.json({ data: await inCtx(req, (tx) => svc.listMine(tx, req.ctx!, { ...q, unread: q.unread === '1' })) });
}));
notificationsRouter.post('/notifications/read', h(async (req, res) => {
  const body = z.object({ ids: z.array(z.string().uuid()).max(500).optional(), all: z.boolean().optional(), read: z.boolean().optional() }).parse(req.body);
  res.json({ data: await inCtx(req, (tx) => svc.markRead(tx, req.ctx!, body)) });
}));
notificationsRouter.get('/notifications/preferences', h(async (req, res) => { res.json({ data: await inCtx(req, (tx) => svc.preferences(tx, req.ctx!)) }); }));
notificationsRouter.put('/notifications/preferences', h(async (req, res) => {
  const { off } = z.object({ off: z.array(z.enum(NOTIFICATION_KEYS as [string, ...string[]])).max(50) }).parse(req.body);
  res.json({ data: await inCtx(req, (tx) => svc.setPreferences(tx, req.ctx!, off as never)) });
}));
