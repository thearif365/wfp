import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../middleware/auth';
import { h, inCtx } from '../../utils/http';
import * as svc from './register.service';

/** The daily register. See: "View" in Attendance at the site. Enter and submit: "Add". Approve a sheet or open it again: "Approve attendance". */
export const attendanceRouter = Router();
attendanceRouter.use('/attendance', requireAuth, requireRole('company_owner', 'user'));

const uuid = z.string().uuid();
const key = z.object({ siteId: uuid, date: z.string(), category: z.enum(['labor', 'staff']) });
const hours = z.number().min(0).max(24).refine((n) => Number(n.toFixed(2)) === n, 'at most 2 decimals');
const sheet = key.extend({
  version: z.number().int().min(0), submit: z.boolean().default(false),
  entries: z.array(z.object({ employeeId: uuid, statusId: uuid.nullable(), hours: hours.optional(), overtime: hours.optional(), remarks: z.string().trim().max(200).nullish() })).max(2000),
});

attendanceRouter.get('/attendance/sites', h(async (req, res) => { res.json({ data: await inCtx(req, (tx) => svc.registerSites(tx, req.ctx!)) }); }));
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
