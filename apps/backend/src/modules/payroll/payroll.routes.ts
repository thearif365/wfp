import { ADVANCE_STATES, RUN_STATUSES } from '@wfp/shared';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../middleware/auth';
import { h, inCtx, LONG } from '../../utils/http';
import * as adv from './advances.service';
import * as items from './pay-items.service';
import * as runs from './runs.service';
import * as steps from './steps.service';
import * as prints from './prints.service';

/**
 * Payroll. A person's allowances and deductions follow the wage: "See wages" and "Change wages". Advances and one-off amounts:
 * "View" in Payroll to see, "Add" to give or add, "Change" to cancel or take back.
 */
export const payrollRouter = Router();
for (const p of ['/advances', '/pay-adjustments', '/employees/:id/pay-items', '/payroll']) payrollRouter.use(p, requireAuth, requireRole('company_owner', 'user'));

const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date');
const amount = z.number().finite();
const given = (q: object) => Object.fromEntries(Object.entries(q).filter(([, v]) => v !== ''));
const text = (what: string, max = 250) => z.string().trim().min(1, `Enter ${what}`).max(max);
const note = z.string().trim().max(250).nullish().transform((v) => v || null);

payrollRouter.get('/employees/:id/pay-items', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => items.listPayItems(tx, req.ctx!, uuid.parse(req.params.id))) });
}));
payrollRouter.post('/employees/:id/pay-items', h(async (req, res) => {
  const body = z.object({ itemId: uuid, basis: z.enum(['day', 'period']), amount, from: day, to: day.nullish(), note }).parse(req.body);
  res.status(201).json({ data: await inCtx(req, (tx) => items.addPayItem(tx, req.ctx!, uuid.parse(req.params.id), body)) });
}));
payrollRouter.post('/employees/:id/pay-items/:rowId/end', h(async (req, res) => {
  const body = z.object({ lastDay: day }).parse(req.body);
  res.json({ data: await inCtx(req, (tx) => items.endPayItem(tx, req.ctx!, uuid.parse(req.params.id), uuid.parse(req.params.rowId), body.lastDay)) });
}));
payrollRouter.delete('/employees/:id/pay-items/:rowId', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => items.removePayItem(tx, req.ctx!, uuid.parse(req.params.id), uuid.parse(req.params.rowId))) });
}));

payrollRouter.get('/advances', h(async (req, res) => {
  const q = z.object({
    siteId: uuid.optional(), q: z.string().trim().max(100).optional(), state: z.enum([...ADVANCE_STATES, 'all']).optional(), employeeId: uuid.optional(),
    page: z.coerce.number().int().min(1).max(100000).optional(), pageSize: z.coerce.number().int().min(1).max(500).optional(),
  }).parse(given(req.query));
  res.json({ data: await inCtx(req, (tx) => adv.listAdvances(tx, req.ctx!, q)) });
}));
payrollRouter.post('/advances', h(async (req, res) => {
  const body = z.object({
    employeeId: uuid, givenOn: day, amount, how: z.enum(['amount', 'all', 'parts']), perPayroll: amount.nullish(), parts: z.number().int().nullish(),
    startsOn: day.nullish(), reason: text('the reason'), paymentMethodId: uuid.nullish(),
  }).parse(req.body);
  res.status(201).json({ data: await inCtx(req, (tx) => adv.giveAdvance(tx, req.ctx!, body)) });
}));
payrollRouter.post('/advances/:id/repay', h(async (req, res) => {
  const body = z.object({ date: day, amount, note }).parse(req.body);
  res.json({ data: await inCtx(req, (tx) => adv.repayAdvance(tx, req.ctx!, uuid.parse(req.params.id), body)) });
}));
payrollRouter.delete('/advances/:id/repayments/:recoveryId', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => adv.removeRepayment(tx, req.ctx!, uuid.parse(req.params.id), uuid.parse(req.params.recoveryId))) });
}));
payrollRouter.post('/advances/:id/cancel', h(async (req, res) => {
  const body = z.object({ reason: text('the reason') }).parse(req.body);
  res.json({ data: await inCtx(req, (tx) => adv.cancelAdvance(tx, req.ctx!, uuid.parse(req.params.id), body.reason)) });
}));

payrollRouter.get('/pay-adjustments', h(async (req, res) => {
  const q = z.object({ employeeId: uuid.optional(), siteId: uuid.optional(), open: z.enum(['true', 'false']).transform((v) => v === 'true').optional() }).parse(given(req.query));
  res.json({ data: await inCtx(req, (tx) => adv.listPayAdjustments(tx, req.ctx!, q)) });
}));
payrollRouter.post('/pay-adjustments', h(async (req, res) => {
  const body = z.object({ employeeId: uuid, kind: z.enum(['earning', 'deduction']), itemId: uuid.nullish(), amount, forDate: day, reason: text('the reason') }).parse(req.body);
  res.status(201).json({ data: await inCtx(req, (tx) => adv.addPayAdjustment(tx, req.ctx!, body)) });
}));
payrollRouter.delete('/pay-adjustments/:id', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => adv.removePayAdjustment(tx, req.ctx!, uuid.parse(req.params.id))) });
}));

const category = z.enum(['labor', 'staff']);
payrollRouter.get('/payroll/period', h(async (req, res) => {
  const q = z.object({ category, date: day }).parse(given(req.query));
  res.json({ data: await inCtx(req, (tx) => runs.periodOf(tx, req.ctx!, q.category, q.date)) });
}));
payrollRouter.get('/payroll/runs', h(async (req, res) => {
  const q = z.object({
    category: category.optional(), status: z.enum([...RUN_STATUSES, 'open', 'done', 'all']).optional(), q: z.string().trim().max(100).optional(),
    from: day.optional(), to: day.optional(), siteId: uuid.optional(), projectId: uuid.optional(),
    page: z.coerce.number().int().min(1).max(100000).optional(), pageSize: z.coerce.number().int().min(1).max(500).optional(),
  }).parse(given(req.query));
  res.json({ data: await inCtx(req, (tx) => runs.listRuns(tx, req.ctx!, q)) });
}));
payrollRouter.post('/payroll/runs', h(async (req, res) => {
  const body = z.object({ category, date: day, scope: z.enum(['site', 'project', 'company']), siteId: uuid.nullish(), projectId: uuid.nullish() }).parse(req.body);
  res.status(201).json({ data: await inCtx(req, (tx) => runs.createRun(tx, req.ctx!, body), LONG) });
}));
payrollRouter.get('/payroll/runs/:id', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => runs.getRun(tx, req.ctx!, uuid.parse(req.params.id))) });
}));
payrollRouter.post('/payroll/runs/:id/calculate', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => runs.recalculateRun(tx, req.ctx!, uuid.parse(req.params.id)), LONG) });
}));
payrollRouter.get('/payroll/runs/:id/items/:itemId', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => runs.getItem(tx, req.ctx!, uuid.parse(req.params.id), uuid.parse(req.params.itemId))) });
}));
payrollRouter.delete('/payroll/runs/:id', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => runs.deleteRun(tx, req.ctx!, uuid.parse(req.params.id))) });
}));

// ---- The steps after calculation ----
const runId = (req: { params: { id?: string } }) => uuid.parse(req.params.id);
payrollRouter.post('/payroll/runs/:id/submit', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => steps.submitRun(tx, req.ctx!, runId(req))) });
}));
payrollRouter.post('/payroll/runs/:id/send-back', h(async (req, res) => {
  const body = z.object({ note: text('what must be put right') }).parse(req.body);
  res.json({ data: await inCtx(req, (tx) => steps.sendBackRun(tx, req.ctx!, runId(req), body.note)) });
}));
payrollRouter.post('/payroll/runs/:id/approve', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => steps.approveRun(tx, req.ctx!, runId(req))) });
}));
payrollRouter.post('/payroll/runs/:id/unapprove', h(async (req, res) => {
  const body = z.object({ note: text('the reason') }).parse(req.body);
  res.json({ data: await inCtx(req, (tx) => steps.unapproveRun(tx, req.ctx!, runId(req), body.note)) });
}));
payrollRouter.post('/payroll/runs/:id/finalize', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => steps.finalizeRun(tx, req.ctx!, runId(req))) });
}));
payrollRouter.post('/payroll/runs/:id/paid', h(async (req, res) => {
  const body = z.object({ itemIds: z.array(uuid).max(5000).optional(), all: z.boolean().optional(), date: day }).parse(req.body);
  res.json({ data: await inCtx(req, async (tx) => { await runs.refuseInDemo(tx, req.ctx!); return steps.markPaid(tx, req.ctx!, runId(req), body); }) });
}));
payrollRouter.post('/payroll/runs/:id/unpaid', h(async (req, res) => {
  const body = z.object({ itemIds: z.array(uuid).min(1).max(5000) }).parse(req.body);
  res.json({ data: await inCtx(req, (tx) => steps.markUnpaid(tx, req.ctx!, runId(req), body.itemIds)) });
}));
payrollRouter.post('/payroll/runs/:id/reverse', h(async (req, res) => {
  const body = z.object({ reason: text('the reason') }).parse(req.body);
  res.json({ data: await inCtx(req, (tx) => steps.reverseRun(tx, req.ctx!, runId(req), body.reason)) });
}));

// ---- Prints and the summary for the accountant ----
payrollRouter.get('/payroll/runs/:id/print', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => prints.printRun(tx, req.ctx!, uuid.parse(req.params.id))) });
}));
payrollRouter.get('/payroll/summary', h(async (req, res) => {
  const q = z.object({ category: category.optional(), from: day, to: day }).parse(given(req.query));
  res.json({ data: await inCtx(req, (tx) => prints.payrollSummary(tx, req.ctx!, q)) });
}));
