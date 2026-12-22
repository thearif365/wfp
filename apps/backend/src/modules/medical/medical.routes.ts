import { MEDICAL_STATUSES } from '@wfp/shared';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../middleware/auth';
import { h, inCtx } from '../../utils/http';
import { bytesOf, rawFile, sendStored } from '../../utils/stored-files';
import { registerQuery } from '../leave/leave.routes';
import * as svc from './medical.service';

/**
 * Medical leave. See: "View" in Medical Leave at the person's site. Report, add a certificate, withdraw: "Add".
 * Comment, approve, refuse, cancel approved medical leave: "Approve medical leave".
 */
export const medicalRouter = Router();
medicalRouter.use('/medical-leave', requireAuth, requireRole('company_owner', 'user'));

const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date');
const given = (q: object) => Object.fromEntries(Object.entries(q).filter(([, v]) => v !== '')); // an empty box is no filter
const note = z.string().trim().max(500).nullish().transform((v) => v || null);
const medical = z.object({ employeeId: uuid, from: day, to: day });

medicalRouter.get('/medical-leave', h(async (req, res) => {
  const q = z.object({
    siteId: uuid.optional(), q: z.string().trim().max(100).optional(), page: z.coerce.number().int().min(1).max(100000).optional(), pageSize: z.coerce.number().int().min(1).max(500).optional(),
    category: z.enum(['labor', 'staff']).optional(), status: z.enum([...MEDICAL_STATUSES, 'all']).optional(), employeeId: uuid.optional(), from: day.optional(), to: day.optional(),
    mine: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  }).parse(given(req.query));
  res.json({ data: await inCtx(req, (tx) => svc.listMedical(tx, req.ctx!, q)) });
}));
medicalRouter.get('/medical-leave/register', h(async (req, res) => {
  const q = registerQuery.parse(given(req.query));
  res.json({ data: await inCtx(req, (tx) => svc.medicalRegister(tx, req.ctx!, q)) });
}));
medicalRouter.post('/medical-leave/preview', h(async (req, res) => {
  const body = medical.parse(req.body);
  res.json({ data: await inCtx(req, (tx) => svc.previewMedical(tx, req.ctx!, body)) });
}));
medicalRouter.post('/medical-leave', h(async (req, res) => {
  const body = medical.extend({ note: z.string().trim().min(1, 'Write what is wrong, or what the doctor said').max(500), fromPhone: z.boolean().optional() }).parse(req.body);
  res.status(201).json({ data: await inCtx(req, (tx) => svc.reportMedical(tx, req.ctx!, body)) });
}));
medicalRouter.post('/medical-leave/decide', h(async (req, res) => {
  const body = z.object({ ids: z.array(uuid).min(1).max(500), approve: z.boolean(), comment: note }).parse(req.body);
  res.json({ data: await inCtx(req, (tx) => svc.decideMedical(tx, req.ctx!, body)) });
}));
medicalRouter.post('/medical-leave/:id/comment', h(async (req, res) => {
  const id = uuid.parse(req.params.id), { comment } = z.object({ comment: z.string().trim().min(1, 'Write the comment').max(500) }).parse(req.body ?? {});
  res.json({ data: await inCtx(req, (tx) => svc.commentMedical(tx, req.ctx!, id, comment)) });
}));
medicalRouter.post('/medical-leave/:id/cancel', h(async (req, res) => {
  const id = uuid.parse(req.params.id), { reason } = z.object({ reason: note }).parse(req.body ?? {});
  res.json({ data: await inCtx(req, (tx) => svc.cancelMedical(tx, req.ctx!, id, reason)) });
}));
medicalRouter.put('/medical-leave/:id/certificate', rawFile, h(async (req, res) => {
  const id = uuid.parse(req.params.id), { name } = z.object({ name: z.string().max(300).default('') }).parse(req.query);
  const bytes = bytesOf(req);
  res.json({ data: await inCtx(req, (tx) => svc.attachCertificate(tx, req.ctx!, id, bytes, name)) });
}));
medicalRouter.get('/medical-leave/:id/certificate', h(async (req, res) => {
  const id = uuid.parse(req.params.id);
  return sendStored(req, res, await inCtx(req, (tx) => svc.certificateFile(tx, req.ctx!, id)));
}));
