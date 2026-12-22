import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../middleware/auth';
import { h, inCtx } from '../../utils/http';
import { siteComparison } from './comparison.service';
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
