import { CORRECTION_STATUSES, PENDING_DUE } from '@wfp/shared';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../middleware/auth';
import { h, inCtx } from '../../utils/http';
import * as corrections from './corrections.service';
import * as history from './history.service';
import * as offline from './offline.service';
import * as overtime from './overtime.service';
import * as svc from './register.service';

/** The daily register. See: "View" in Attendance at the site. Enter and submit: "Add". Approve a sheet or open it again: "Approve attendance". Ask for a correction: "Add"; decide
 * about corrections and overtime: "Approve attendance". */
export const attendanceRouter = Router();
attendanceRouter.use('/attendance', requireAuth, requireRole('company_owner', 'user'));

const uuid = z.string().uuid();
const key = z.object({ siteId: uuid, date: z.string(), category: z.enum(['labor', 'staff']) });
const hours = z.number().min(0).max(24).refine((n) => Number(n.toFixed(2)) === n, 'at most 2 decimals');
const sheet = key.extend({
  version: z.number().int().min(0), submit: z.boolean().default(false),
  entries: z.array(z.object({ employeeId: uuid, statusId: uuid.nullable(), hours: hours.optional(), overtime: hours.optional(), remarks: z.string().trim().max(200).nullish() })).max(2000),
});

attendanceRouter.get('/attendance/sites', h(async (req, res) => { res.json({ data: await inCtx(req, (tx) => svc.registerSites(tx, req.ctx!, req.query.all === '1')) }); }));
attendanceRouter.get('/attendance/register', h(async (req, res) => {
  const k = key.parse(req.query);
  res.json({ data: await inCtx(req, (tx) => svc.getSheet(tx, req.ctx!, k)) });
}));
attendanceRouter.put('/attendance/register', h(async (req, res) => {
  const body = sheet.parse(req.body);
  res.json({ data: await inCtx(req, (tx) => svc.saveSheet(tx, req.ctx!, body)) });
}));
attendanceRouter.post('/attendance/register/:id/approve', h(async (req, res) => {
  const id = uuid.parse(req.params.id), { version } = z.object({ version: z.number().int() }).parse(req.body);
  res.json({ data: await inCtx(req, (tx) => svc.approveSheet(tx, req.ctx!, id, version)) });
}));
attendanceRouter.post('/attendance/register/:id/reopen', h(async (req, res) => {
  const id = uuid.parse(req.params.id), { reason } = z.object({ reason: z.string().trim().min(1, 'Enter the reason').max(250) }).parse(req.body);
  res.json({ data: await inCtx(req, (tx) => svc.reopenSheet(tx, req.ctx!, id, reason)) });
}));

// Without internet: what the phone keeps, and the marks it made.
const line = z.object({ statusId: uuid, hours, overtime: hours, remarks: z.string().max(200).nullable() });
const phoneSend = key.extend({
  id: uuid, madeAt: z.string().datetime({ offset: true }), submit: z.boolean().default(false),
  entries: z.array(z.object({ employeeId: uuid, statusId: uuid.nullable(), hours: hours.optional(), overtime: hours.optional(), remarks: z.string().trim().max(200).nullish(), was: line.nullable() })).max(2000),
});
attendanceRouter.get('/attendance/offline', h(async (req, res) => { res.json({ data: await inCtx(req, (tx) => offline.offlinePack(tx, req.ctx!)) }); }));
attendanceRouter.post('/attendance/offline', h(async (req, res) => {
  const body = phoneSend.parse(req.body);
  const r = await inCtx(req, (tx) => offline.receiveSend(tx, req.ctx!, body));
  res.status(r.again ? 200 : 201).json({ data: { result: r.result, sheet: r.sheet } });
}));

const page = { siteId: uuid.optional(), q: z.string().trim().max(100).optional(), page: z.coerce.number().int().min(1).max(100000).optional(), pageSize: z.coerce.number().int().min(1).max(500).optional() };
const given = (q: object) => Object.fromEntries(Object.entries(q).filter(([, v]) => v !== '')); // an empty box is no filter
const note = z.string().trim().max(250).nullish().transform((v) => v || null);

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Pick a month');
const dates = { category: z.enum(['labor', 'staff']).optional(), from: z.string().optional(), to: z.string().optional() };

attendanceRouter.get('/attendance/days', h(async (req, res) => {
  const q = z.object({ ...page, ...dates, projectId: uuid.optional(), state: z.enum(history.DAY_FILTERS).optional() }).parse(given(req.query));
  res.json({ data: await inCtx(req, (tx) => history.listDays(tx, req.ctx!, q)) });
}));
attendanceRouter.get('/attendance/month', h(async (req, res) => {
  const q = z.object({ ...page, month, category: dates.category, projectId: uuid.optional(), employeeId: uuid.optional() }).parse(given(req.query));
  res.json({ data: await inCtx(req, (tx) => history.listMonth(tx, req.ctx!, q)) });
}));
attendanceRouter.get('/attendance/pending', h(async (req, res) => {
  const q = z.object({ ...page, ...dates, due: z.enum([...PENDING_DUE, 'all']).optional() }).parse(given(req.query));
  res.json({ data: await inCtx(req, (tx) => history.listPending(tx, req.ctx!, q)) });
}));

attendanceRouter.get('/attendance/corrections', h(async (req, res) => {
  const q = z.object({ ...page, status: z.enum([...CORRECTION_STATUSES, 'all']).optional() }).parse(given(req.query));
  res.json({ data: await inCtx(req, (tx) => corrections.listCorrections(tx, req.ctx!, q)) });
}));
attendanceRouter.post('/attendance/corrections', h(async (req, res) => {
  const body = key.extend({ employeeId: uuid, statusId: uuid, hours: hours.optional(), overtime: hours.optional(), remarks: z.string().trim().max(200).nullish(), reason: z.string().trim().min(1, 'Enter the reason').max(250) }).parse(req.body);
  res.status(201).json({ data: await inCtx(req, (tx) => corrections.askCorrection(tx, req.ctx!, body)) });
}));
attendanceRouter.post('/attendance/corrections/decide', h(async (req, res) => {
  const body = z.object({ ids: z.array(uuid).min(1).max(500), approve: z.boolean(), note }).parse(req.body);
  res.json({ data: await inCtx(req, (tx) => corrections.decideCorrections(tx, req.ctx!, body)) });
}));
attendanceRouter.post('/attendance/corrections/:id/cancel', h(async (req, res) => {
  const id = uuid.parse(req.params.id);
  res.json({ data: await inCtx(req, (tx) => corrections.cancelCorrection(tx, req.ctx!, id)) });
}));
attendanceRouter.get('/attendance/overtime', h(async (req, res) => {
  const q = z.object({ ...page, status: z.enum(['pending', 'approved', 'refused', 'all']).optional(), from: z.string().optional(), to: z.string().optional() }).parse(given(req.query));
  res.json({ data: await inCtx(req, (tx) => overtime.listOvertime(tx, req.ctx!, q)) });
}));
attendanceRouter.post('/attendance/overtime/decide', h(async (req, res) => {
  const body = z.object({ items: z.array(z.object({ id: uuid, overtime: hours })).min(1).max(500), approve: z.boolean(), note }).parse(req.body);
  res.json({ data: await inCtx(req, (tx) => overtime.decideOvertime(tx, req.ctx!, body)) });
}));
