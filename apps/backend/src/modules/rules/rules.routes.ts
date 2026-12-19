import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../middleware/auth';
import { h, inCtx } from '../../utils/http';
import * as svc from './rules.service';

/** HR and payroll rules. See: "Change HR rules" or payroll rights. Change: "Change HR rules" at every site the rule counts for. */
export const rulesRouter = Router();
rulesRouter.use('/rules', requireAuth, requireRole('company_owner', 'user'));

const reason = z.string().trim().min(1, 'Enter the reason').max(250);
const newRule = z.object({
  key: z.string().max(60), scope: z.enum(['company', 'project', 'site', 'employee']), scopeId: z.string().uuid().nullish(), category: z.enum(['labor', 'staff']).nullish(),
  value: z.record(z.unknown()), from: z.string(), to: z.string().nullish(), reason,
});

rulesRouter.get('/rules', h(async (req, res) => { res.json({ data: await inCtx(req, (tx) => svc.listRules(tx, req.ctx!)) }); }));
rulesRouter.post('/rules', h(async (req, res) => {
  const body = newRule.parse(req.body);
  res.status(201).json({ data: await inCtx(req, (tx) => svc.setRule(tx, req.ctx!, body)) });
}));
rulesRouter.post('/rules/:id/end', h(async (req, res) => {
  const body = z.object({ lastDay: z.string(), reason }).parse(req.body);
  const id = z.string().uuid().parse(req.params.id);
  res.json({ data: await inCtx(req, (tx) => svc.endRule(tx, req.ctx!, id, body)) });
}));
rulesRouter.delete('/rules/:id', h(async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  res.json({ data: await inCtx(req, (tx) => svc.removeRule(tx, req.ctx!, id)) });
}));
