import { ADJUSTMENT_KINDS, LEAVE_STATUSES } from '@wfp/shared';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../middleware/auth';
import { h, inCtx } from '../../utils/http';
import * as svc from './leave.service';

/** Leave. See: "View" in Leave at the person's site. Ask: "Add". Approve, refuse, cancel approved leave: "Approve leave". Change a balance: "Change". */
export const leaveRouter = Router();
leaveRouter.use('/leave', requireAuth, requireRole('company_owner', 'user'));

const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date');
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Pick a month');
const page = { siteId: uuid.optional(), q: z.string().trim().max(100).optional(), page: z.coerce.number().int().min(1).max(100000).optional(), pageSize: z.coerce.number().int().min(1).max(500).optional() };
const category = z.enum(['labor', 'staff']).optional();
const given = (q: object) => Object.fromEntries(Object.entries(q).filter(([, v]) => v !== '')); // an empty box is no filter
const note = z.string().trim().max(250).nullish().transform((v) => v || null);
const leave = z.object({ employeeId: uuid, statusId: uuid, from: day, to: day });

leaveRouter.get('/leave', h(async (req, res) => {
  const q = z.object({ ...page, category, status: z.enum([...LEAVE_STATUSES, 'all']).optional(), employeeId: uuid.optional(), from: day.optional(), to: day.optional() }).parse(given(req.query));
  res.json({ data: await inCtx(req, (tx) => svc.listLeave(tx, req.ctx!, q)) });
}));
leaveRouter.post('/leave/preview', h(async (req, res) => {
  const body = leave.parse(req.body);
  res.json({ data: await inCtx(req, (tx) => svc.previewLeave(tx, req.ctx!, body)) });
}));
leaveRouter.post('/leave', h(async (req, res) => {
  const body = leave.extend({ reason: z.string().trim().min(1, 'Enter the reason').max(250) }).parse(req.body);
  res.status(201).json({ data: await inCtx(req, (tx) => svc.askLeave(tx, req.ctx!, body)) });
}));
leaveRouter.post('/leave/decide', h(async (req, res) => {
  const body = z.object({ ids: z.array(uuid).min(1).max(500), approve: z.boolean(), note }).parse(req.body);
  res.json({ data: await inCtx(req, (tx) => svc.decideLeave(tx, req.ctx!, body)) });
}));
leaveRouter.post('/leave/:id/cancel', h(async (req, res) => {
  const id = uuid.parse(req.params.id), { reason } = z.object({ reason: note }).parse(req.body ?? {});
  res.json({ data: await inCtx(req, (tx) => svc.cancelLeave(tx, req.ctx!, id, reason)) });
}));
/** The leave register: per person, the days of each kind of leave in a period. */
export const registerQuery = z.object({ from: day, to: day, siteId: uuid.optional(), projectId: uuid.optional(), category, employeeId: uuid.optional(), q: z.string().trim().max(100).optional() });
leaveRouter.get('/leave/register', h(async (req, res) => {
  const q = registerQuery.parse(given(req.query));
  res.json({ data: await inCtx(req, (tx) => svc.leaveRegister(tx, req.ctx!, q)) });
}));
leaveRouter.get('/leave/balances', h(async (req, res) => {
  const q = z.object({ ...page, month, category }).parse(given(req.query));
  res.json({ data: await inCtx(req, (tx) => svc.listBalances(tx, req.ctx!, q)) });
}));
leaveRouter.get('/leave/balances/:employeeId', h(async (req, res) => {
  const id = uuid.parse(req.params.employeeId), q = z.object({ month }).parse(req.query);
  res.json({ data: await inCtx(req, (tx) => svc.personBalance(tx, req.ctx!, id, q.month)) });
}));
leaveRouter.post('/leave/adjustments', h(async (req, res) => {
  const body = z.object({
    employeeId: uuid, month, kind: z.enum(ADJUSTMENT_KINDS), reason: z.string().trim().min(1, 'Enter the reason').max(250),
    days: z.number().min(-365).max(365).refine((n) => Number(n.toFixed(2)) === n, 'at most 2 decimals'),
  }).parse(req.body);
  res.status(201).json({ data: await inCtx(req, (tx) => svc.addAdjustment(tx, req.ctx!, body)) });
}));
