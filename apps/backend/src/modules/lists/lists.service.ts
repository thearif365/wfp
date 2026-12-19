import { Prisma } from '@prisma/client';
import { findListKind } from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { audit } from '../../services/audit';
import { badRequest, inUse, notFound } from '../../utils/errors';

/**
 * Company lists (designations, departments, document types, ...). The Super Administrator adds, renames and
 * removes entries; an entry in use cannot be deleted (switch it off instead).
 */
export interface ListItemInput { code: string; name: string; extra?: Record<string, unknown>; isActive?: boolean; sort?: number }

export async function listItems(tx: Tx, kind: string) {
  const rows = await tx.listItem.findMany({ where: { kind }, orderBy: [{ sort: 'asc' }, { name: 'asc' }] });
  return rows.map((r) => ({ id: r.id, kind: r.kind, code: r.code, name: r.name, extra: r.extra as Record<string, unknown>, isActive: r.isActive, sort: r.sort }));
}

/** Keeps only the extra values the list kind defines, checked by type. Values not edited on screen are kept. */
function cleanExtra(kind: string, extra: Record<string, unknown> = {}, before: Record<string, unknown> = {}) {
  const def = findListKind(kind)!;
  const out: Record<string, unknown> = { ...before };
  for (const f of def.extraFields ?? []) {
    const v = extra[f.key];
    if (v === undefined) continue;
    if (v === null || v === '') { delete out[f.key]; continue; }
    if (f.type === 'number') {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0) throw badRequest(`${f.label} must be a number, 0 or more.`);
      out[f.key] = n;
    } else if (f.type === 'select') {
      if (!f.options?.some((o) => o.value === v)) throw badRequest(`Pick a value for ${f.label}.`);
      out[f.key] = v;
    } else out[f.key] = String(v).slice(0, 200);
  }
  return out as Prisma.InputJsonObject;
}

const codeOf = (s: string) => s.trim().toUpperCase().replace(/\s+/g, '_');

export async function createItem(tx: Tx, ctx: AuthCtx, kind: string, input: ListItemInput) {
  if (!findListKind(kind)) throw badRequest('Unknown list.');
  const code = codeOf(input.code || input.name);
  if (await tx.listItem.findFirst({ where: { kind, code } })) throw badRequest(`Code ${code} is already in this list.`);
  const last = await tx.listItem.findFirst({ where: { kind }, orderBy: { sort: 'desc' } });
  const row = await tx.listItem.create({
    data: { tenantId: ctx.tenantId!, kind, code, name: input.name, extra: cleanExtra(kind, input.extra), isActive: input.isActive ?? true, sort: input.sort ?? (last ? last.sort + 1 : 0) },
  });
  await audit(tx, ctx, { action: 'create', entity: 'list_item', recordId: row.id, after: row });
  return row;
}

export async function updateItem(tx: Tx, ctx: AuthCtx, kind: string, id: string, input: ListItemInput) {
  const before = await tx.listItem.findUnique({ where: { id } });
  if (!before || before.kind !== kind) throw notFound('List entry');
  const code = codeOf(input.code || before.code);
  if (code !== before.code && (await tx.listItem.findFirst({ where: { kind, code, id: { not: id } } }))) throw badRequest(`Code ${code} is already in this list.`);
  const row = await tx.listItem.update({
    where: { id },
    data: { code, name: input.name, extra: cleanExtra(kind, input.extra, before.extra as Record<string, unknown>), isActive: input.isActive ?? before.isActive, sort: input.sort ?? before.sort },
  });
  await audit(tx, ctx, { action: 'update', entity: 'list_item', recordId: id, before, after: row });
  return row;
}

/** How many records use a list entry (by kind). EVERY PHASE THAT STORES A LIST ENTRY'S ID ADDS ITS COUNT HERE. */
async function usage(tx: Tx, kind: string, id: string): Promise<number> {
  switch (kind) {
    case 'project_status': return tx.project.count({ where: { statusId: id } });
    case 'designation': return tx.employee.count({ where: { designationId: id } });
    case 'department': return tx.employee.count({ where: { departmentId: id } });
    case 'payment_method': return tx.employee.count({ where: { paymentMethodId: id } });
    case 'document_type': return tx.employeeFile.count({ where: { typeId: id } });
    default: return 0;
  }
}

export async function deleteItem(tx: Tx, ctx: AuthCtx, kind: string, id: string) {
  const before = await tx.listItem.findUnique({ where: { id } });
  if (!before || before.kind !== kind) throw notFound('List entry');
  const n = await usage(tx, kind, id);
  if (n) throw inUse(`"${before.name}" is used ${n} time${n === 1 ? '' : 's'}, so it cannot be deleted. Switch it off instead.`);
  await tx.listItem.delete({ where: { id } });
  await audit(tx, ctx, { action: 'delete', entity: 'list_item', recordId: id, before });
}
