import { Prisma, type ListItem, type PayComponent } from '@prisma/client';
import { addDays, formatDate, hasRight, type PayBasis, type PayItemKind, type PayItemRow, type PersonPayItems } from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { audit } from '../../services/audit';
import { badRequest, inUse, notFound } from '../../utils/errors';
import { paidThrough, refusePaidPeriod } from './locks';
import { checkDate, employeeFor, iso, needBackdate, needRight, toDate } from '../employees/employees.service';

/**
 * A person's allowances and deductions: each an entry of the list "pay_item", an amount for every day paid or once a pay period,
 * from a date (to a date). Like the wage itself: seeing them needs "See wages", changing them "Change wages", at the person's site.
 * A new amount for the same item ends the open one the day before. No change counts on a day an approved payroll paid (payroll/locks.ts).
 */
type Row = PayComponent & { item: ListItem };

export const itemKind = (i: Pick<ListItem, 'extra'>): PayItemKind => ((i.extra as { kind?: string }).kind === 'deduction' ? 'deduction' : 'allowance');
const fitsCategory = (i: Pick<ListItem, 'extra'>, category: string) => { const c = (i.extra as { category?: string }).category; return !c || c === 'both' || c === category; };

const toRow = (p: Row): PayItemRow => ({
  id: p.id, item: { id: p.item.id, code: p.item.code, name: p.item.name, kind: itemKind(p.item) },
  basis: p.basis as PayBasis, amount: Number(p.amount), from: iso(p.fromDate), to: p.toDate ? iso(p.toDate) : null,
  note: p.note, setBy: p.setBy, createdAt: p.createdAt.toISOString(),
});

async function forPerson(tx: Tx, ctx: AuthCtx, id: string, change: boolean) {
  const found = await employeeFor(tx, ctx, id, 'view');
  needRight(found.c.access, 'wages.view', found.siteId, 'You cannot see wages. Ask your administrator.');
  if (change) needRight(found.c.access, 'wages.change', found.siteId, 'You cannot change wages, allowances or deductions. Ask your administrator.');
  return found;
}
const rowsOf = (tx: Tx, id: string) => tx.payComponent.findMany({ where: { employeeId: id }, include: { item: true }, orderBy: [{ fromDate: 'desc' }, { createdAt: 'desc' }] });

export async function listPayItems(tx: Tx, ctx: AuthCtx, id: string): Promise<PersonPayItems> {
  const { c, siteId } = await forPerson(tx, ctx, id, false);
  return { rows: (await rowsOf(tx, id)).map(toRow), mayChange: hasRight(c.access, 'wages.change', siteId) };
}

export interface NewPayItem { itemId: string; basis: PayBasis; amount: number; from: string; to?: string | null; note?: string | null }

export async function addPayItem(tx: Tx, ctx: AuthCtx, id: string, i: NewPayItem): Promise<PersonPayItems> {
  const { e, c, siteId } = await forPerson(tx, ctx, id, true);
  const say = (d: string) => formatDate(d, String(c.settings.dateFormat ?? 'DD/MM/YYYY'));
  checkDate(i.from, 'the start');
  if (i.to) checkDate(i.to, 'the last day');
  const item = await tx.listItem.findFirst({ where: { id: i.itemId, kind: 'pay_item' } });
  if (!item || !item.isActive) throw badRequest('Pick an allowance or deduction from the list.');
  if (!fitsCategory(item, e.category)) throw badRequest(`${item.name} is not for ${e.category === 'labor' ? 'labor' : 'staff'}. Pick another, or change the list under Lists.`);
  const amount = Number.isFinite(i.amount) ? new Prisma.Decimal(i.amount).toDecimalPlaces(2) : null;
  if (!amount || amount.lte(0) || amount.gte(1e9)) throw badRequest('Enter an amount above 0.');
  if (i.from < iso(e.joiningDate)) throw badRequest('The start date is before they joined.');
  if (e.leavingDate && i.from > iso(e.leavingDate)) throw badRequest('The start date is after their last day.');
  if (i.to && i.to < i.from) throw badRequest('The last day is before the start.');
  needBackdate(c, i.from, siteId);
  await refusePaidPeriod(tx, id, i.from, say, 'It');

  const same = (await rowsOf(tx, id)).filter((p) => p.itemId === item.id);
  // An open one that started earlier ends the day before; any other overlap is refused.
  const open = same.find((p) => !p.toDate && iso(p.fromDate) < i.from);
  const clash = same.find((p) => p !== open && iso(p.fromDate) <= (i.to ?? '9999-12-31') && (!p.toDate || iso(p.toDate) >= i.from));
  if (clash) throw badRequest(`${item.name} is already set from ${say(iso(clash.fromDate))}${clash.toDate ? ` to ${say(iso(clash.toDate))}` : ''}. Give that one a last day first, or pick other dates.`);
  if (open) await tx.payComponent.update({ where: { id: open.id }, data: { toDate: toDate(addDays(i.from, -1)) } });
  const made = await tx.payComponent.create({ data: {
    tenantId: ctx.tenantId!, employeeId: id, itemId: item.id, basis: i.basis, amount, fromDate: toDate(i.from), toDate: i.to ? toDate(i.to) : null,
    note: i.note ?? null, setBy: ctx.name, setById: ctx.userId!,
  } });
  await audit(tx, ctx, {
    action: 'create', entity: 'pay_item', recordId: made.id, siteId,
    before: open ? { employee: e.number, item: item.name, amount: Number(open.amount), basis: open.basis, from: iso(open.fromDate), to: null } : null,
    after: { employee: e.number, name: e.name, item: item.name, amount: Number(amount), basis: i.basis, from: i.from, to: i.to ?? null, ...(open ? { ended: addDays(i.from, -1) } : {}) },
  });
  return listPayItems(tx, ctx, id);
}

/** Gives an allowance or deduction a last day. */
export async function endPayItem(tx: Tx, ctx: AuthCtx, id: string, rowId: string, lastDay: string): Promise<PersonPayItems> {
  const { e, c, siteId } = await forPerson(tx, ctx, id, true);
  checkDate(lastDay, 'the last day');
  const p = await tx.payComponent.findFirst({ where: { id: rowId, employeeId: id }, include: { item: true } });
  if (!p) throw notFound('Allowance or deduction');
  if (lastDay < iso(p.fromDate)) throw badRequest('The last day is before it started. Remove it instead.');
  if (p.toDate && lastDay > iso(p.toDate)) throw badRequest('It already ends before that day.');
  needBackdate(c, lastDay, siteId);
  const paid = await paidThrough(tx, id);
  if (paid && lastDay < paid.to) throw inUse(`Payroll ${paid.number} has paid it up to ${formatDate(paid.to, String(c.settings.dateFormat ?? 'DD/MM/YYYY'))}. The last day can be that day or later.`);
  await tx.payComponent.update({ where: { id: p.id }, data: { toDate: toDate(lastDay) } });
  await audit(tx, ctx, { action: 'change', entity: 'pay_item', recordId: p.id, siteId, before: { employee: e.number, item: p.item.name, to: p.toDate ? iso(p.toDate) : null }, after: { employee: e.number, item: p.item.name, to: lastDay } });
  return listPayItems(tx, ctx, id);
}

/** Takes out one entered by mistake. */
export async function removePayItem(tx: Tx, ctx: AuthCtx, id: string, rowId: string): Promise<PersonPayItems> {
  const { e, c, siteId } = await forPerson(tx, ctx, id, true);
  const p = await tx.payComponent.findFirst({ where: { id: rowId, employeeId: id }, include: { item: true } });
  if (!p) throw notFound('Allowance or deduction');
  needBackdate(c, iso(p.fromDate), siteId);
  const paid = await paidThrough(tx, id);
  if (paid && iso(p.fromDate) <= paid.to) throw inUse(`Payroll ${paid.number} has paid it. It cannot be removed; give it a last day instead.`);
  await tx.payComponent.delete({ where: { id: p.id } });
  await audit(tx, ctx, { action: 'delete', entity: 'pay_item', recordId: p.id, siteId, before: { employee: e.number, item: p.item.name, amount: Number(p.amount), basis: p.basis, from: iso(p.fromDate), to: p.toDate ? iso(p.toDate) : null } });
  return listPayItems(tx, ctx, id);
}
