import { Prisma, type Advance, type AdvanceRecovery, type Employee, type ListItem, type Site } from '@prisma/client';
import {
  advanceDue, can, formatDate, fromCents, toCents,
  type AdvanceHow, type AdvancePage, type AdvanceRow, type AdvanceState, type EmployeeCategory, type PayAdjustmentRow,
} from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { assertCan } from '../../services/access';
import { audit } from '../../services/audit';
import { nextDocNumber } from '../../services/sequence';
import { badRequest, forbidden, inUse, notFound } from '../../utils/errors';
import { checkDate, context, homeOf, iso, needBackdate, toDate, type Context } from '../employees/employees.service';
import { itemKind } from './pay-items.service';

/**
 * Advances and one-off amounts, in Payroll. See: "View" in Payroll at the person's site (for an advance also the site where it was
 * given). Give an advance, record money paid back, add a one-off amount: "Add". Cancel an advance, take back a repayment or a
 * one-off amount: "Change". Payroll recovers advances (advanceDue, shareAdvances) and takes one-off amounts in the calculation.
 */
const PAGE_SIZE = 50;
const WITH = { employee: { include: { assignments: true } }, site: true, paymentMethod: true, recoveries: { orderBy: [{ date: 'asc' as const }, { createdAt: 'asc' as const }] } };
type Full = Advance & { employee: Employee & { assignments: { siteId: string; fromDate: Date; toDate: Date | null }[] }; site: Site; paymentMethod: ListItem | null; recoveries: AdvanceRecovery[] };

const money = (n: number, what: string) => {
  const d = Number.isFinite(n) ? new Prisma.Decimal(n).toDecimalPlaces(2) : null;
  if (!d || d.lte(0) || d.gte(1e9)) throw badRequest(`${what}: enter an amount above 0.`);
  return d;
};
const sees = (c: Context, siteId: string) => can(c.access, 'payroll', 'view', siteId);
/** The sites a reader sees in Payroll. */
const seen = (c: Context) => c.access.sites.map((s) => s.id).filter((id) => sees(c, id));
const hereNow = (c: Context, e: Full['employee']) => homeOf(e.assignments, c.today).siteId;

async function personAt(tx: Tx, c: Context, employeeId: string, action: 'view' | 'edit' | 'change') {
  const e = await tx.employee.findUnique({ where: { id: employeeId }, include: { assignments: true } });
  const siteId = e && e.assignments.length ? homeOf(e.assignments, c.today).siteId : null;
  if (!e || !siteId || !sees(c, siteId)) throw notFound('Employee');
  assertCan(c.access, 'payroll', action, siteId);
  return { e, siteId };
}

function state(a: Full): { state: AdvanceState; recovered: number; left: number } {
  const recovered = fromCents(a.recoveries.reduce((s, r) => s + toCents(Number(r.amount)), 0));
  const left = fromCents(toCents(Number(a.amount)) - toCents(recovered));
  return { state: a.status === 'cancelled' ? 'cancelled' : left <= 0 ? 'recovered' : 'open', recovered, left };
}

function toRow(c: Context, a: Full): AdvanceRow {
  const s = state(a), here = [a.siteId, hereNow(c, a.employee)];
  const may = (level: 'edit' | 'change') => here.some((id) => can(c.access, 'payroll', level, id));
  const plan = { amount: Number(a.amount), how: a.how as AdvanceHow, perPayroll: a.perPayroll === null ? null : Number(a.perPayroll), parts: a.parts };
  return {
    id: a.id, number: a.number,
    employee: { id: a.employee.id, number: a.employee.number, name: a.employee.name, category: a.employee.category as EmployeeCategory },
    site: { id: a.site.id, name: a.site.name }, givenOn: iso(a.givenOn), ...plan, startsOn: iso(a.startsOn),
    reason: a.reason, paymentMethod: a.paymentMethod && { id: a.paymentMethod.id, name: a.paymentMethod.name },
    ...s, next: s.state === 'open' ? advanceDue(plan, s.recovered) : 0,
    recoveries: a.recoveries.map((r) => ({ id: r.id, date: iso(r.date), amount: Number(r.amount), kind: r.kind as 'payroll' | 'cash', note: r.note, madeBy: r.madeBy })),
    givenBy: a.givenBy, createdAt: a.createdAt.toISOString(), cancelledBy: a.cancelledBy, cancelReason: a.cancelReason,
    mayRepay: s.state === 'open' && may('edit'), mayCancel: a.status === 'active' && !a.recoveries.length && may('change'),
  };
}

export interface AdvanceQuery { siteId?: string; q?: string; state?: AdvanceState | 'all'; employeeId?: string; page?: number; pageSize?: number }

export async function listAdvances(tx: Tx, ctx: AuthCtx, q: AdvanceQuery): Promise<AdvancePage> {
  const c = await context(tx, ctx);
  assertCan(c.access, 'payroll', 'view');
  const sites = seen(c).filter((id) => !q.siteId || id === q.siteId);
  const text = q.q ? [{ OR: [{ number: { contains: q.q, mode: 'insensitive' as const } }, { employee: { name: { contains: q.q, mode: 'insensitive' as const } } }, { employee: { number: { contains: q.q, mode: 'insensitive' as const } } }] }] : [];
  const all = await tx.advance.findMany({
    where: { AND: [{ OR: [{ siteId: { in: sites } }, { employee: { assignments: { some: { siteId: { in: sites } } } } }] }, ...(q.employeeId ? [{ employeeId: q.employeeId }] : []), ...text] },
    include: WITH, orderBy: [{ givenOn: 'desc' }, { number: 'desc' }],
  }) as Full[];
  // Somebody who once worked at a site one sees: only while they are there now, or it was given there.
  const rows = all.filter((a) => sites.includes(a.siteId) || sites.includes(hereNow(c, a.employee))).map((a) => toRow(c, a))
    .filter((r) => !q.state || q.state === 'all' ? true : r.state === q.state);
  const pageSize = q.pageSize ?? PAGE_SIZE, page = q.page ?? 1;
  const sum = (k: 'amount' | 'recovered' | 'left') => fromCents(rows.filter((r) => r.state !== 'cancelled').reduce((s, r) => s + toCents(r[k]), 0));
  return { page, pageSize, total: rows.length, rows: rows.slice((page - 1) * pageSize, page * pageSize), totals: { amount: sum('amount'), recovered: sum('recovered'), left: sum('left') } };
}

async function one(tx: Tx, c: Context, id: string): Promise<Full> {
  const a = await tx.advance.findUnique({ where: { id }, include: WITH }) as Full | null;
  if (!a || !(sees(c, a.siteId) || sees(c, hereNow(c, a.employee)))) throw notFound('Advance');
  return a;
}
const lock = (tx: Tx, id: string) => tx.$queryRaw`SELECT id FROM advances WHERE id = ${id}::uuid FOR UPDATE`;

export interface NewAdvance { employeeId: string; givenOn: string; amount: number; how: AdvanceHow; perPayroll?: number | null; parts?: number | null; startsOn?: string | null; reason: string; paymentMethodId?: string | null }

export async function giveAdvance(tx: Tx, ctx: AuthCtx, i: NewAdvance): Promise<AdvanceRow> {
  const c = await context(tx, ctx);
  assertCan(c.access, 'payroll', 'edit');
  const { e, siteId } = await personAt(tx, c, i.employeeId, 'edit');
  checkDate(i.givenOn, 'the day it was given');
  if (i.startsOn) checkDate(i.startsOn, 'the start of the recovery');
  if (i.givenOn < iso(e.joiningDate)) throw badRequest(`${e.name} joined after that day.`);
  if (e.leavingDate && i.givenOn > iso(e.leavingDate)) throw badRequest(`${e.name} left before that day.`);
  needBackdate(c, i.givenOn, siteId);
  const amount = money(i.amount, 'The advance');
  let perPayroll: Prisma.Decimal | null = null, parts: number | null = null;
  if (i.how === 'amount') {
    perPayroll = money(i.perPayroll ?? NaN, 'Each payroll');
    if (perPayroll.gt(amount)) throw badRequest('What each payroll takes is more than the advance. Pick "All at the next payroll" instead.');
  } else if (i.how === 'parts') {
    parts = Number(i.parts);
    if (!Number.isInteger(parts) || parts < 1 || parts > 60) throw badRequest('Enter the number of parts, from 1 to 60.');
  }
  const startsOn = i.startsOn || i.givenOn;
  if (startsOn < i.givenOn) throw badRequest('The recovery cannot start before the advance was given.');
  if (i.paymentMethodId && !(await tx.listItem.findFirst({ where: { id: i.paymentMethodId, kind: 'payment_method', isActive: true } }))) throw badRequest('Pick how it was paid from the list.');
  const number = await nextDocNumber(tx, ctx.tenantId!, 'AD', siteId, i.givenOn);
  const a = await tx.advance.create({ data: {
    tenantId: ctx.tenantId!, number, employeeId: e.id, siteId, givenOn: toDate(i.givenOn), amount, how: i.how, perPayroll, parts, startsOn: toDate(startsOn),
    reason: i.reason, paymentMethodId: i.paymentMethodId ?? null, givenBy: ctx.name, givenById: ctx.userId!,
  } });
  await audit(tx, ctx, { action: 'create', entity: 'advance', recordId: a.id, siteId, after: { number, employee: e.number, name: e.name, amount: Number(amount), how: i.how, perPayroll: perPayroll && Number(perPayroll), parts, givenOn: i.givenOn, startsOn, reason: i.reason } });
  return toRow(c, await one(tx, c, a.id));
}

/** Money paid back in cash, outside payroll. */
export async function repayAdvance(tx: Tx, ctx: AuthCtx, id: string, i: { date: string; amount: number; note?: string | null }): Promise<AdvanceRow> {
  const c = await context(tx, ctx);
  await lock(tx, id);
  const a = await one(tx, c, id), row = toRow(c, a);
  if (!row.mayRepay) throw row.state === 'open' ? forbidden() : badRequest(row.state === 'cancelled' ? 'This advance was cancelled.' : 'This advance is paid back already.');
  checkDate(i.date, 'the day it was paid back');
  if (i.date < iso(a.givenOn)) throw badRequest('That day is before the advance was given.');
  needBackdate(c, i.date, a.siteId);
  const amount = money(i.amount, 'Paid back');
  const say = (n: number) => n.toLocaleString('en', { maximumFractionDigits: 2 });
  if (toCents(Number(amount)) > toCents(row.left)) throw badRequest(`Only ${say(row.left)} is left of this advance.`);
  await tx.advanceRecovery.create({ data: { tenantId: ctx.tenantId!, advanceId: a.id, date: toDate(i.date), amount, kind: 'cash', note: i.note ?? null, madeBy: ctx.name, madeById: ctx.userId! } });
  await audit(tx, ctx, { action: 'repay', entity: 'advance', recordId: a.id, siteId: a.siteId, after: { number: a.number, employee: a.employee.number, amount: Number(amount), date: i.date, left: fromCents(toCents(row.left) - toCents(Number(amount))) } });
  return toRow(c, await one(tx, c, id));
}

/** Takes back a cash repayment entered by mistake. What payroll recovered is changed only by reversing that payroll. */
export async function removeRepayment(tx: Tx, ctx: AuthCtx, id: string, recoveryId: string): Promise<AdvanceRow> {
  const c = await context(tx, ctx);
  await lock(tx, id);
  const a = await one(tx, c, id);
  if (![a.siteId, hereNow(c, a.employee)].some((s) => can(c.access, 'payroll', 'change', s))) throw forbidden('You cannot change saved entries in Payroll. Ask your administrator to give you Change.');
  const r = a.recoveries.find((x) => x.id === recoveryId);
  if (!r) throw notFound('Repayment');
  if (r.kind !== 'cash') throw badRequest('This came from a payroll. It goes back only if that payroll is reversed.');
  await tx.advanceRecovery.delete({ where: { id: r.id } });
  await audit(tx, ctx, { action: 'unrepay', entity: 'advance', recordId: a.id, siteId: a.siteId, before: { number: a.number, employee: a.employee.number, amount: Number(r.amount), date: iso(r.date) } });
  return toRow(c, await one(tx, c, id));
}

export async function cancelAdvance(tx: Tx, ctx: AuthCtx, id: string, reason: string): Promise<AdvanceRow> {
  const c = await context(tx, ctx);
  await lock(tx, id);
  const a = await one(tx, c, id), row = toRow(c, a);
  if (a.status === 'cancelled') throw badRequest('This advance is cancelled already.');
  if (a.recoveries.length) throw inUse('Part of this advance came back already, so it cannot be cancelled. Record the rest as paid back instead.');
  if (!row.mayCancel) throw forbidden('You cannot change saved entries in Payroll. Ask your administrator to give you Change.');
  await tx.advance.update({ where: { id }, data: { status: 'cancelled', cancelledBy: ctx.name, cancelledAt: new Date(), cancelReason: reason } });
  await audit(tx, ctx, { action: 'cancel', entity: 'advance', recordId: a.id, siteId: a.siteId, before: { status: 'active' }, after: { number: a.number, employee: a.employee.number, status: 'cancelled', reason } });
  return toRow(c, await one(tx, c, id));
}

// ---- One-off amounts ----

type AdjFull = Prisma.PayrollAdjustmentGetPayload<{ include: { employee: { include: { assignments: true } }; item: true } }>;
const adjRow = (c: Context, a: AdjFull): PayAdjustmentRow => ({
  id: a.id, employee: { id: a.employee.id, number: a.employee.number, name: a.employee.name, category: a.employee.category as EmployeeCategory },
  item: a.item && { id: a.item.id, name: a.item.name }, kind: a.kind as 'earning' | 'deduction', amount: Number(a.amount), forDate: iso(a.forDate), reason: a.reason,
  source: a.source as 'hr' | 'correction' | 'reversal', used: !!a.payrollItemId, madeBy: a.madeBy, createdAt: a.createdAt.toISOString(),
  mayRemove: !a.payrollItemId && a.source === 'hr' && can(c.access, 'payroll', 'change', hereNow(c, a.employee as Full['employee'])),
});

export async function listPayAdjustments(tx: Tx, ctx: AuthCtx, q: { employeeId?: string; siteId?: string; open?: boolean }): Promise<PayAdjustmentRow[]> {
  const c = await context(tx, ctx);
  assertCan(c.access, 'payroll', 'view');
  const sites = seen(c).filter((id) => !q.siteId || id === q.siteId);
  const rows = await tx.payrollAdjustment.findMany({
    where: { ...(q.employeeId ? { employeeId: q.employeeId } : {}), ...(q.open ? { payrollItemId: null } : {}), employee: { assignments: { some: { siteId: { in: sites } } } } },
    include: { employee: { include: { assignments: true } }, item: true }, orderBy: [{ forDate: 'desc' }, { createdAt: 'desc' }], take: 1000,
  });
  return rows.filter((a) => sites.includes(hereNow(c, a.employee as Full['employee']))).map((a) => adjRow(c, a));
}

export interface NewPayAdjustment { employeeId: string; kind: 'earning' | 'deduction'; itemId?: string | null; amount: number; forDate: string; reason: string }

export async function addPayAdjustment(tx: Tx, ctx: AuthCtx, i: NewPayAdjustment): Promise<PayAdjustmentRow> {
  const c = await context(tx, ctx);
  assertCan(c.access, 'payroll', 'edit');
  const { e, siteId } = await personAt(tx, c, i.employeeId, 'edit');
  checkDate(i.forDate, 'the payroll date');
  if (i.forDate < iso(e.joiningDate)) throw badRequest(`${e.name} joined after that day.`);
  const amount = money(i.amount, 'The amount');
  if (i.itemId) {
    const item = await tx.listItem.findFirst({ where: { id: i.itemId, kind: 'pay_item', isActive: true } });
    if (!item) throw badRequest('Pick an allowance or deduction from the list, or none.');
    if ((itemKind(item) === 'deduction') !== (i.kind === 'deduction')) throw badRequest(`${item.name} is ${itemKind(item) === 'deduction' ? 'a deduction' : 'an allowance'}. Pick the other kind, or another item.`);
  }
  const say = (d: string) => formatDate(d, String(c.settings.dateFormat ?? 'DD/MM/YYYY'));
  const a = await tx.payrollAdjustment.create({ data: {
    tenantId: ctx.tenantId!, employeeId: e.id, itemId: i.itemId ?? null, kind: i.kind, amount, forDate: toDate(i.forDate), reason: i.reason, madeBy: ctx.name, madeById: ctx.userId!,
  }, include: { employee: { include: { assignments: true } }, item: true } });
  await audit(tx, ctx, { action: 'create', entity: 'pay_adjustment', recordId: a.id, siteId, after: { employee: e.number, name: e.name, kind: i.kind, amount: Number(amount), for: say(i.forDate), reason: i.reason } });
  return adjRow(c, a);
}

export async function removePayAdjustment(tx: Tx, ctx: AuthCtx, id: string): Promise<{ id: string }> {
  const c = await context(tx, ctx);
  const a = await tx.payrollAdjustment.findUnique({ where: { id }, include: { employee: { include: { assignments: true } }, item: true } });
  const siteId = a && hereNow(c, a.employee as Full['employee']);
  if (!a || !siteId || !sees(c, siteId)) throw notFound('One-off amount');
  assertCan(c.access, 'payroll', 'change', siteId);
  if (a.payrollItemId) throw inUse('A payroll has taken this amount already. Add an opposite one instead.');
  if (a.source !== 'hr') throw badRequest('This amount was made by the program (a correction or a reversal). It goes away by itself when no longer needed.');
  await tx.payrollAdjustment.delete({ where: { id } });
  await audit(tx, ctx, { action: 'delete', entity: 'pay_adjustment', recordId: id, siteId, before: { employee: a.employee.number, kind: a.kind, amount: Number(a.amount), for: iso(a.forDate), reason: a.reason } });
  return { id };
}
