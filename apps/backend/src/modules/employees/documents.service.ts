import { can, DOCUMENT_MAX_MB, hasRight, PHOTO_MAX_KB } from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { audit } from '../../services/audit';
import { fileType, saveFile } from '../../services/files';
import { AppError, badRequest, forbidden, notFound } from '../../utils/errors';
import { again, checkDate, employeeFor, pickFromList, toDate } from './employees.service';

/**
 * The photo and documents of an employee. Everyone who sees the person sees the photo. Documents (CNIC copies, medical
 * papers) need the right "See documents" at the person's site; adding and removing also needs "Change employees" there.
 */
export interface DocumentInput { typeId: string; validUntil?: string | null; note?: string | null }

async function documentsFor(tx: Tx, ctx: AuthCtx, id: string, change: boolean) {
  const found = await employeeFor(tx, ctx, id, 'view');
  if (!hasRight(found.c.access, 'documents.view', found.siteId)) throw forbidden('You cannot see documents. Ask your administrator.');
  if (change && !can(found.c.access, 'employees', 'change', found.siteId)) throw forbidden('You cannot change documents. Ask your administrator.');
  return found;
}
const oneOf = async (tx: Tx, employeeId: string, docId: string) => {
  const d = await tx.employeeFile.findFirst({ where: { id: docId, employeeId, kind: 'document' }, include: { type: true } });
  if (!d) throw notFound('Document');
  return d;
};
/** The name as it came, without folders or characters a file name cannot have. */
export const cleanName = (name: string) => name.split(/[\\/]/).at(-1)!.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '').trim().slice(-120) || 'document';

// ---- Photo ----

export async function photoFile(tx: Tx, ctx: AuthCtx, id: string) {
  const { e } = await employeeFor(tx, ctx, id, 'view');
  const photo = e.files.find((f) => f.kind === 'photo');
  if (!photo) throw notFound('Photo');
  return photo;
}

export async function savePhoto(tx: Tx, ctx: AuthCtx, id: string, bytes: Buffer | null) {
  const { e, c, siteId } = await employeeFor(tx, ctx, id, 'change');
  const old = e.files.find((f) => f.kind === 'photo');
  if (bytes) {
    const mime = fileType(bytes);
    if (!mime?.startsWith('image/')) throw badRequest('The photo must be a JPG, PNG or WebP picture.');
    if (bytes.length > PHOTO_MAX_KB * 1024) throw badRequest('The photo is too big.');
    await tx.employeeFile.deleteMany({ where: { employeeId: id, kind: 'photo' } });
    await tx.employeeFile.create({ data: { tenantId: ctx.tenantId!, employeeId: id, kind: 'photo', name: 'photo', mime, addedBy: ctx.name, ...(await saveFile(ctx.tenantId!, bytes)) } });
  } else if (!old) throw notFound('Photo');
  else await tx.employeeFile.delete({ where: { id: old.id } });
  await audit(tx, ctx, {
    action: 'update', entity: 'employee', recordId: id, siteId, before: { number: e.number, photo: old ? 'set' : 'none' }, after: { number: e.number, photo: bytes ? (old ? 'changed' : 'set') : 'none' },
  });
  return again(tx, c, id);
}

// ---- Documents ----

export async function documentFile(tx: Tx, ctx: AuthCtx, id: string, docId: string) {
  await documentsFor(tx, ctx, id, false);
  return oneOf(tx, id, docId);
}

async function details(tx: Tx, i: DocumentInput, current?: string | null) {
  if (i.validUntil) checkDate(i.validUntil, '"Valid until"');
  return { typeId: (await pickFromList(tx, 'document_type', i.typeId, current, 'document type'))!, validUntil: i.validUntil ? toDate(i.validUntil) : null, note: i.note ?? null };
}
const forLog = (number: string, d: { name: string; validUntil: Date | null; note: string | null }, type: string) =>
  ({ employee: number, document: type, file: d.name, validUntil: d.validUntil?.toISOString().slice(0, 10) ?? null, note: d.note });

export async function addDocument(tx: Tx, ctx: AuthCtx, id: string, i: DocumentInput & { name: string }, bytes: Buffer) {
  const { e, c, siteId } = await documentsFor(tx, ctx, id, true);
  const mime = fileType(bytes);
  if (!mime) throw badRequest('Pick a PDF file or a JPG, PNG or WebP picture.');
  if (bytes.length > DOCUMENT_MAX_MB * 1024 * 1024) throw badRequest(`The file is too big. Pick one under ${DOCUMENT_MAX_MB} MB.`);
  const data = await details(tx, i);
  const stored = await saveFile(ctx.tenantId!, bytes);
  const same = e.files.find((f) => f.kind === 'document' && f.sha256 === stored.sha256);
  if (same) throw new AppError(409, 'same_file', `This file is already here, as ${same.type?.name ?? same.name}.`);
  const d = await tx.employeeFile.create({
    data: { ...data, ...stored, tenantId: ctx.tenantId!, employeeId: id, kind: 'document', name: cleanName(i.name), mime, addedBy: ctx.name }, include: { type: true },
  });
  await audit(tx, ctx, { action: 'create', entity: 'employee_document', recordId: id, siteId, after: forLog(e.number, d, d.type!.name) });
  return again(tx, c, id);
}

export async function updateDocument(tx: Tx, ctx: AuthCtx, id: string, docId: string, i: DocumentInput) {
  const { e, c, siteId } = await documentsFor(tx, ctx, id, true);
  const old = await oneOf(tx, id, docId);
  const d = await tx.employeeFile.update({ where: { id: docId }, data: await details(tx, i, old.typeId), include: { type: true } });
  await audit(tx, ctx, { action: 'update', entity: 'employee_document', recordId: id, siteId, before: forLog(e.number, old, old.type!.name), after: forLog(e.number, d, d.type!.name) });
  return again(tx, c, id);
}

export async function removeDocument(tx: Tx, ctx: AuthCtx, id: string, docId: string) {
  const { e, c, siteId } = await documentsFor(tx, ctx, id, true);
  const old = await oneOf(tx, id, docId);
  await tx.employeeFile.delete({ where: { id: docId } });
  await audit(tx, ctx, { action: 'delete', entity: 'employee_document', recordId: id, siteId, before: forLog(e.number, old, old.type!.name) });
  return again(tx, c, id);
}
