import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../middleware/auth';
import { h, inCtx } from '../../utils/http';
import { rulesForPerson } from './lookup.service';
import * as svc from './requests.service';

/** HR and payroll rules. See: "Change HR rules", "Approve rule changes" or payroll rights. Change: "Change HR rules" at every site the rule counts for. */
export const rulesRouter = Router();
rulesRouter.use('/rules', requireAuth, requireRole('company_owner', 'user'));

const reason = z.string().trim().min(1, 'Enter the reason').max(250);
const newRule = z.object({
  key: z.string().max(60), scope: z.enum(['company', 'project', 'site', 'employee']), scopeId: z.string().uuid().nullish(), category: z.enum(['labor', 'staff']).nullish(),
  value: z.record(z.unknown()), from: z.string(), to: z.string().nullish(), reason,
});
/** Also approve it, where the company asks for approval and this person may. */
const approve = z.boolean().optional();
const idOf = (req: { params: Record<string, string> }) => z.string().uuid().parse(req.params.id);

rulesRouter.get('/rules', h(async (req, res) => { res.json({ data: await inCtx(req, (tx) => svc.ruleBook(tx, req.ctx!)) }); }));
rulesRouter.post('/rules', h(async (req, res) => {
  const { approve: yes, ...rule } = newRule.extend({ approve }).parse(req.body);
  res.status(201).json({ data: await inCtx(req, (tx) => svc.changeRules(tx, req.ctx!, { action: 'set', rule }, yes)) });
}));
rulesRouter.post('/rules/:id/end', h(async (req, res) => {
  const { approve: yes, ...body } = z.object({ lastDay: z.string(), reason, approve }).parse(req.body);
  const id = idOf(req);
  res.json({ data: await inCtx(req, (tx) => svc.changeRules(tx, req.ctx!, { action: 'end', id, ...body }, yes)) });
}));
rulesRouter.delete('/rules/:id', h(async (req, res) => {
  const id = idOf(req);
  res.json({ data: await inCtx(req, (tx) => svc.changeRules(tx, req.ctx!, { action: 'remove', id }, req.query.approve === 'true')) });
}));

// ---- Changes that wait for approval ----

rulesRouter.post('/rules/requests/:id/decide', h(async (req, res) => {
  const body = z.object({ approve: z.boolean(), note: z.string().trim().max(250).nullish() }).parse(req.body);
  const id = idOf(req);
  res.json({ data: await inCtx(req, (tx) => svc.decideRequest(tx, req.ctx!, id, body.approve, body.note || null)) });
}));
rulesRouter.post('/rules/requests/:id/cancel', h(async (req, res) => {
  const id = idOf(req);
  res.json({ data: await inCtx(req, (tx) => svc.cancelRequest(tx, req.ctx!, id)) });
}));

/** Every rule as it counts for one person on one day, and why. */
rulesRouter.get('/rules/person/:id', h(async (req, res) => {
  const { date } = z.object({ date: z.string() }).parse(req.query);
  const id = idOf(req);
  res.json({ data: await inCtx(req, (tx) => rulesForPerson(tx, req.ctx!, id, date)) });
}));
