import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../middleware/auth';
import { h, inCtx, searchOf } from '../../utils/http';
import * as svc from './company.service';

/** Super Administrator only: company profile and settings, sites, users. */
export const companyRouter = Router();
// Only on this router's own paths (it is mounted at /api/v1, so a bare use() would catch every unknown route).
companyRouter.use(['/company', '/sites', '/users'], requireAuth, requireRole('company_owner'));

const text = (max = 120) => z.string().trim().max(max).optional().nullable().transform((v) => v || null);

companyRouter.get('/company', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => svc.getCompany(tx, req.ctx!)) });
}));
companyRouter.put('/company', h(async (req, res) => {
  const body = z.object({
    name: z.string().trim().min(1, 'Name is required').max(120),
    address: text(250), phone: text(40), email: text(120),
    settings: z.record(z.unknown()).optional(),
  }).parse(req.body);
  res.json({ data: await inCtx(req, (tx) => svc.updateCompany(tx, req.ctx!, body)) });
}));

const siteSchema = z.object({
  code: z.string().trim().min(1, 'Code is required').max(10).regex(/^[A-Za-z0-9_-]+$/, 'Code: letters, digits, - or _ only').transform((s) => s.toUpperCase()),
  name: z.string().trim().min(1, 'Name is required').max(120),
  address: text(250), phone: text(40),
  isActive: z.boolean().optional(),
});
companyRouter.get('/sites', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => svc.listSites(tx, searchOf(req))) });
}));
companyRouter.post('/sites', h(async (req, res) => {
  const body = siteSchema.parse(req.body);
  res.status(201).json({ data: await inCtx(req, (tx) => svc.createSite(tx, req.ctx!, body)) });
}));
companyRouter.put('/sites/:id', h(async (req, res) => {
  const body = siteSchema.parse(req.body);
  res.json({ data: await inCtx(req, (tx) => svc.updateSite(tx, req.ctx!, req.params.id, body)) });
}));
companyRouter.delete('/sites/:id', h(async (req, res) => {
  await inCtx(req, (tx) => svc.deleteSite(tx, req.ctx!, req.params.id));
  res.json({ data: { ok: true } });
}));

const userSchema = z.object({
  loginId: z.string().trim().min(1, 'User ID is required'),
  name: z.string().trim().min(1, 'Name is required').max(120),
  password: z.string().optional().transform((v) => v || undefined),
  role: z.enum(['company_owner', 'user']),
  isActive: z.boolean().optional(),
  access: z.array(z.object({ siteId: z.string().uuid(), permissions: z.array(z.string()) })).default([]),
});
companyRouter.get('/users', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => svc.listUsers(tx, req.ctx!, searchOf(req))) });
}));
companyRouter.post('/users', h(async (req, res) => {
  const body = userSchema.parse(req.body);
  res.status(201).json({ data: await inCtx(req, (tx) => svc.createUser(tx, req.ctx!, body)) });
}));
companyRouter.put('/users/:id', h(async (req, res) => {
  const body = userSchema.parse(req.body);
  res.json({ data: await inCtx(req, (tx) => svc.updateUser(tx, req.ctx!, req.params.id, body)) });
}));
companyRouter.delete('/users/:id', h(async (req, res) => {
  await inCtx(req, (tx) => svc.deleteUser(tx, req.ctx!, req.params.id));
  res.json({ data: { ok: true } });
}));
