import { DOCUMENT_MAX_MB, IMPORT_KEYS, IMPORT_MAX_ROWS, TRANSFER_MAX_PEOPLE, TRANSFER_STATUSES } from '@wfp/shared';
import express, { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../middleware/auth';
import { readStored } from '../../services/files';
import { badRequest } from '../../utils/errors';
import { h, inCtx } from '../../utils/http';
import { date, num, optUuid, uuid } from '../../utils/schemas';
import * as docs from './documents.service';
import { added, category, changed, text } from './employees.schemas';
import * as svc from './employees.service';
import { employeeHistory } from './history.service';
import { importEmployees } from './import.service';
import * as transfers from './transfers.service';

/** Labor and staff. The service checks the "employees" right, and the wage rights, at the person's own site. */
export const employeesRouter = Router();
employeesRouter.use(['/employees', '/transfers'], requireAuth, requireRole('company_owner', 'user'));

const blank = z.literal('').transform(() => undefined);
const id = blank.or(z.string().uuid().optional());
const listQuery = z.object({
  category: blank.or(category.optional()), q: z.string().trim().max(100).optional().transform((v) => v || undefined),
  siteId: id, projectId: id, designationId: id, departmentId: id,
  status: z.enum(['working', 'left', 'all']).default('working'), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(500).optional(),
});
employeesRouter.get('/employees', h(async (req, res) => {
  const q = listQuery.parse(req.query);
  res.json({ data: await inCtx(req, (tx) => svc.listEmployees(tx, req.ctx!, q)) });
}));
employeesRouter.get('/employees/sites', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => svc.employeeSites(tx, req.ctx!)) });
}));
employeesRouter.get('/employees/next-number', h(async (req, res) => {
  const c = category.parse(req.query.category ?? 'labor');
  res.json({ data: await inCtx(req, (tx) => svc.suggestNumber(tx, req.ctx!, c)) });
}));
employeesRouter.post('/employees', h(async (req, res) => {
  const body = added.parse(req.body);
  res.status(201).json({ data: await inCtx(req, (tx) => svc.createEmployee(tx, req.ctx!, body)) });
}));

/** A sheet of people. Without `save` it only checks; with it everybody is added, or nobody when a row has a problem. */
const sheet = z.object({
  category, siteId: optUuid, save: z.boolean().default(false),
  rows: z.array(z.object({ row: z.number().int().min(1), ...Object.fromEntries(IMPORT_KEYS.map((k) => [k, z.string().max(2000).optional()])) } as {
    row: z.ZodNumber } & Record<(typeof IMPORT_KEYS)[number], z.ZodOptional<z.ZodString>>)).min(1, 'The sheet is empty').max(IMPORT_MAX_ROWS, `At most ${IMPORT_MAX_ROWS} people at once`),
});
employeesRouter.post('/employees/import', h(async (req, res) => {
  const body = sheet.parse(req.body);
  res.json({ data: await importEmployees(req.ctx!, { ...body, siteId: body.siteId ?? null }) });
}));
employeesRouter.get('/employees/:id', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => svc.getEmployee(tx, req.ctx!, req.params.id)) });
}));
employeesRouter.put('/employees/:id', h(async (req, res) => {
  const body = changed.parse(req.body);
  res.json({ data: await inCtx(req, (tx) => svc.updateEmployee(tx, req.ctx!, req.params.id, body)) });
}));
employeesRouter.delete('/employees/:id', h(async (req, res) => {
  await inCtx(req, (tx) => svc.deleteEmployee(tx, req.ctx!, req.params.id));
  res.json({ data: { ok: true } });
}));
employeesRouter.post('/employees/:id/pay', h(async (req, res) => {
  const body = z.object({ fromDate: date, amount: num('Enter the amount as a number'), reason: text(250) }).parse(req.body);
  res.status(201).json({ data: await inCtx(req, (tx) => svc.addPay(tx, req.ctx!, req.params.id, body)) });
}));
employeesRouter.delete('/employees/:id/pay/:payId', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => svc.removePay(tx, req.ctx!, req.params.id, req.params.payId)) });
}));
employeesRouter.post('/employees/:id/leave', h(async (req, res) => {
  const body = z.object({ lastDay: date, reason: text(250) }).parse(req.body);
  res.json({ data: await inCtx(req, (tx) => svc.leaveWork(tx, req.ctx!, req.params.id, body)) });
}));
employeesRouter.post('/employees/:id/come-back', h(async (req, res) => {
  const body = z.object({ fromDate: date, siteId: uuid('Pick a site') }).parse(req.body);
  res.json({ data: await inCtx(req, (tx) => svc.comeBack(tx, req.ctx!, req.params.id, body)) });
}));

employeesRouter.get('/employees/:id/history', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => employeeHistory(tx, req.ctx!, req.params.id)) });
}));

// ---- Site transfers ----

const transferQuery = z.object({
  status: blank.or(z.enum([...TRANSFER_STATUSES, 'all']).optional()), siteId: id, q: z.string().trim().max(100).optional().transform((v) => v || undefined),
  page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(500).optional(),
});
const several = (msg: string) => z.array(z.string().uuid(), { required_error: msg }).min(1, msg).max(TRANSFER_MAX_PEOPLE, `Pick ${TRANSFER_MAX_PEOPLE} at most.`);
employeesRouter.get('/transfers', h(async (req, res) => {
  const q = transferQuery.parse(req.query);
  res.json({ data: await inCtx(req, (tx) => transfers.listTransfers(tx, req.ctx!, q)) });
}));
employeesRouter.get('/transfers/rules', h(async (req, res) => { res.json({ data: await inCtx(req, (tx) => transfers.transferRules(tx, req.ctx!)) }); }));
employeesRouter.post('/transfers', h(async (req, res) => {
  const body = z.object({
    employeeIds: several('Pick who moves'), toSiteId: uuid('Pick the new site'), startDate: date,
    reason: z.string({ required_error: 'Enter the reason' }).trim().min(1, 'Enter the reason').max(250), approve: z.boolean().optional(),
  }).parse(req.body);
  res.status(201).json({ data: await inCtx(req, (tx) => transfers.createTransfers(tx, req.ctx!, body)) });
}));
employeesRouter.post('/transfers/decide', h(async (req, res) => {
  const body = z.object({ ids: several('Pick a transfer'), approve: z.boolean(), note: text(250) }).parse(req.body);
  res.json({ data: await inCtx(req, (tx) => transfers.decideTransfers(tx, req.ctx!, body)) });
}));
employeesRouter.post('/transfers/:id/cancel', h(async (req, res) => {
  const { note } = z.object({ note: text(250) }).parse(req.body ?? {});
  res.json({ data: await inCtx(req, (tx) => transfers.cancelTransfer(tx, req.ctx!, req.params.id, note)) });
}));

// ---- Photo and documents: the file is the raw request body, the details are in the address ----

const rawFile = express.raw({ type: () => true, limit: `${DOCUMENT_MAX_MB}mb` });
function bytesOf(req: Request): Buffer {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw badRequest('Pick a file.');
  return req.body;
}
/** Sends a stored file. The browser must not run anything in it, guess another type, or keep it in a shared cache. */
async function sendStored(req: Request, res: Response, f: { sha256: string; mime: string; name: string }) {
  const bytes = await readStored(req.ctx!.tenantId!, f.sha256);
  res.setHeader('Content-Type', f.mime);
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()]/g, escape)}`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.send(bytes);
}
employeesRouter.get('/employees/:id/photo', h(async (req, res) => sendStored(req, res, await inCtx(req, (tx) => docs.photoFile(tx, req.ctx!, req.params.id)))));
employeesRouter.put('/employees/:id/photo', rawFile, h(async (req, res) => {
  const bytes = bytesOf(req);
  res.json({ data: await inCtx(req, (tx) => docs.savePhoto(tx, req.ctx!, req.params.id, bytes)) });
}));
employeesRouter.delete('/employees/:id/photo', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => docs.savePhoto(tx, req.ctx!, req.params.id, null)) });
}));

const about = z.object({ typeId: uuid('Pick a document type'), validUntil: z.literal('').transform(() => null).or(date.optional().nullable()), note: text(250) });
employeesRouter.post('/employees/:id/documents', rawFile, h(async (req, res) => {
  const details = about.extend({ name: z.string().max(300).default('') }).parse(req.query);
  const bytes = bytesOf(req);
  res.status(201).json({ data: await inCtx(req, (tx) => docs.addDocument(tx, req.ctx!, req.params.id, details, bytes)) });
}));
employeesRouter.get('/employees/:id/documents/:docId/file', h(async (req, res) =>
  sendStored(req, res, await inCtx(req, (tx) => docs.documentFile(tx, req.ctx!, req.params.id, req.params.docId)))));
employeesRouter.put('/employees/:id/documents/:docId', h(async (req, res) => {
  const body = about.parse(req.body);
  res.json({ data: await inCtx(req, (tx) => docs.updateDocument(tx, req.ctx!, req.params.id, req.params.docId, body)) });
}));
employeesRouter.delete('/employees/:id/documents/:docId', h(async (req, res) => {
  res.json({ data: await inCtx(req, (tx) => docs.removeDocument(tx, req.ctx!, req.params.id, req.params.docId)) });
}));
