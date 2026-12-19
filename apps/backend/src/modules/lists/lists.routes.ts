import { Router } from 'express';
import { LIST_KIND_KEYS } from '@wfp/shared';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../middleware/auth';
import { badRequest } from '../../utils/errors';
import { h, inCtx } from '../../utils/http';
import * as svc from './lists.service';

/** Company lists (designations, departments, ...). Read: anyone in the company. Change: the Super Administrator. */
export const listsRouter = Router();
listsRouter.use('/lists', requireAuth, requireRole('company_owner', 'user'));

const kindOf = (k: string) => { if (!LIST_KIND_KEYS.includes(k)) throw badRequest('Unknown list.'); return k; };
const itemSchema = z.object({
  code: z.string().trim().max(30).regex(/^[A-Za-z0-9 _-]*$/, 'Code: letters, digits, space, - or _ only').default(''),
  name: z.string().trim().min(1, 'Name is required').max(120),
  extra: z.record(z.unknown()).optional(),
  isActive: z.boolean().optional(),
  sort: z.number().int().optional(),
});

listsRouter.get('/lists/:kind', h(async (req, res) => {
  const kind = kindOf(req.params.kind);
  res.json({ data: await inCtx(req, (tx) => svc.listItems(tx, kind)) });
}));
listsRouter.post('/lists/:kind', requireRole('company_owner'), h(async (req, res) => {
  const kind = kindOf(req.params.kind);
  const body = itemSchema.parse(req.body);
  res.status(201).json({ data: await inCtx(req, (tx) => svc.createItem(tx, req.ctx!, kind, body)) });
}));
listsRouter.put('/lists/:kind/:id', requireRole('company_owner'), h(async (req, res) => {
  const kind = kindOf(req.params.kind);
  const body = itemSchema.parse(req.body);
  res.json({ data: await inCtx(req, (tx) => svc.updateItem(tx, req.ctx!, kind, req.params.id, body)) });
}));
listsRouter.delete('/lists/:kind/:id', requireRole('company_owner'), h(async (req, res) => {
  const kind = kindOf(req.params.kind);
  await inCtx(req, (tx) => svc.deleteItem(tx, req.ctx!, kind, req.params.id));
  res.json({ data: { ok: true } });
}));
