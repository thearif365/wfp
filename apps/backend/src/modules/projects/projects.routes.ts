import { Router } from 'express';
import { SITE_PERSON_ROLES } from '@wfp/shared';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../middleware/auth';
import { h, inCtx, searchOf } from '../../utils/http';
import { date, optUuid, uuid } from '../../utils/schemas';
import * as svc from './projects.service';

/** Projects, sites and the people who run them. The service checks the "projects" right for each site. */
export const projectsRouter = Router();
projectsRouter.use(['/projects', '/sites'], requireAuth, requireRole('company_owner', 'user'));

const text = (max = 120) => z.string().trim().max(max).optional().nullable().transform((v) => v || null);
const optDate = z.literal('').transform(() => null).or(date.optional().nullable());
const code = (max: number) => z.string().trim().min(1, 'Code is required').max(max).regex(/^[A-Za-z0-9_-]+$/, 'Code: letters, digits, - or _ only').transform((s) => s.toUpperCase());
const name = z.string().trim().min(1, 'Name is required').max(120);

const projectSchema = z.object({ code: code(20), name, statusId: uuid('Pick a status'), startDate: optDate, endDate: optDate, description: text(1000) });
projectsRouter.get('/projects', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => svc.listProjects(tx, req.ctx!, searchOf(req))) });
}));
projectsRouter.post('/projects', h(async (req, res) => {
  const body = projectSchema.parse(req.body);
  res.status(201).json({ data: await inCtx(req, (tx) => svc.createProject(tx, req.ctx!, body)) });
}));
projectsRouter.put('/projects/:id', h(async (req, res) => {
  const body = projectSchema.parse(req.body);
  res.json({ data: await inCtx(req, (tx) => svc.updateProject(tx, req.ctx!, req.params.id, body)) });
}));
projectsRouter.delete('/projects/:id', h(async (req, res) => {
  await inCtx(req, (tx) => svc.deleteProject(tx, req.ctx!, req.params.id));
  res.json({ data: { ok: true } });
}));

const siteSchema = z.object({
  code: code(10), name, projectId: optUuid, address: text(250), phone: text(40),
  startDate: optDate, endDate: optDate, description: text(1000), isActive: z.boolean().optional(),
  people: z.array(z.object({
    id: z.string().uuid().optional(), role: z.enum(SITE_PERSON_ROLES), userId: optUuid, name: text(), phone: text(40), fromDate: optDate,
  })).max(50).optional(),
});
projectsRouter.get('/sites', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => svc.listSites(tx, req.ctx!, searchOf(req))) });
}));
projectsRouter.get('/sites/people-options', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => svc.peopleOptions(tx, req.ctx!)) });
}));
projectsRouter.post('/sites', h(async (req, res) => {
  const body = siteSchema.parse(req.body);
  res.status(201).json({ data: await inCtx(req, (tx) => svc.createSite(tx, req.ctx!, body)) });
}));
projectsRouter.put('/sites/:id', h(async (req, res) => {
  const body = siteSchema.parse(req.body);
  res.json({ data: await inCtx(req, (tx) => svc.updateSite(tx, req.ctx!, req.params.id, body)) });
}));
projectsRouter.delete('/sites/:id', h(async (req, res) => {
  await inCtx(req, (tx) => svc.deleteSite(tx, req.ctx!, req.params.id));
  res.json({ data: { ok: true } });
}));
projectsRouter.post('/sites/:id/people/:personId/rights', requireRole('company_owner'), h(async (req, res) => {
  await inCtx(req, (tx) => svc.giveTimekeeperRights(tx, req.ctx!, req.params.id, req.params.personId));
  res.json({ data: { ok: true } });
}));
