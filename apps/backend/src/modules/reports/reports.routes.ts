import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../middleware/auth';
import { h, inCtx } from '../../utils/http';
import { ATTENDANCE_LINE_KINDS, PAY_REPORT_KINDS } from '@wfp/shared';
import { siteComparison } from './comparison.service';
import { attendanceLines, payLines } from './lines.service';
import { dailyCost } from './cost.service';
import { hrDashboard } from './dashboard.service';

/** Reports (Phase 9). Each one checks Reports "View" per site inside its service. */
export const reportsRouter = Router();
reportsRouter.use('/reports', requireAuth, requireRole('company_owner', 'user'));
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const uuid = z.string().uuid();
const given = (q: object) => Object.fromEntries(Object.entries(q).filter(([, v]) => v !== '' && v !== undefined));

reportsRouter.get('/reports/daily-cost', h(async (req, res) => {
  const q = z.object({ from: day, to: day, siteId: uuid.optional(), projectId: uuid.optional() }).parse(given(req.query));
  res.json({ data: await inCtx(req, (tx) => dailyCost(tx, req.ctx!, q)) });
}));

reportsRouter.get('/reports/dashboard', h(async (req, res) => {
  const q = z.object({ date: day.optional() }).parse(given(req.query));
  res.json({ data: await inCtx(req, (tx) => hrDashboard(tx, req.ctx!, q)) });
}));

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
reportsRouter.get('/reports/site-comparison', h(async (req, res) => {
  const q = z.object({ from: month, to: month, siteId: uuid.optional(), projectId: uuid.optional() }).parse(given(req.query));
  res.json({ data: await inCtx(req, (tx) => siteComparison(tx, req.ctx!, q)) });
}));

const lines = z.object({ from: day, to: day, siteId: uuid.optional(), projectId: uuid.optional(), category: z.enum(['labor', 'staff']).optional(), employeeId: uuid.optional() });
reportsRouter.get('/reports/attendance-lines/:kind', h(async (req, res) => {
  const kind = z.enum(ATTENDANCE_LINE_KINDS).parse(req.params.kind), q = lines.parse(given(req.query));
  res.json({ data: await inCtx(req, (tx) => attendanceLines(tx, req.ctx!, kind, q)) });
}));
reportsRouter.get('/reports/payroll-lines/:kind', h(async (req, res) => {
  const kind = z.enum(PAY_REPORT_KINDS).parse(req.params.kind), q = lines.parse(given(req.query));
  res.json({ data: await inCtx(req, (tx) => payLines(tx, req.ctx!, kind, q)) });
}));
