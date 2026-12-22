import type { Prisma } from '@prisma/client';
import type { Tx } from '../../db/prisma';
import { inUse } from '../../utils/errors';
import { iso, toDate } from '../employees/employees.service';

/**
 * What an approved payroll has already used stays as it was: the guards for attendance, wages, allowances, holidays and rules.
 * A day "used" is a day of an active item in a payroll approved, finalized or paid (reversed payrolls free their days).
 */
export const USED_STATUSES = ['approved', 'finalized', 'paid'];

/** The first used day in a range, for some people, a site or a project; null when none. */
export async function usedDay(tx: Tx, q: { from: string; to?: string | null; employeeIds?: string[]; siteId?: string | null; projectId?: string | null; category?: string }) {
  const where: Prisma.PayrollItemDayWhereInput = {
    date: { gte: toDate(q.from), ...(q.to ? { lte: toDate(q.to) } : {}) },
    ...(q.siteId ? { siteId: q.siteId } : {}), ...(q.projectId ? { projectId: q.projectId } : {}),
    item: { active: true, ...(q.employeeIds ? { employeeId: { in: q.employeeIds } } : {}), run: { status: { in: USED_STATUSES }, ...(q.category ? { category: q.category } : {}) } },
  };
  const d = await tx.payrollItemDay.findFirst({ where, orderBy: { date: 'asc' }, include: { item: { select: { employeeName: true, run: { select: { number: true } } } } } });
  return d && { date: iso(d.date), number: d.item.run.number, name: d.item.employeeName };
}

/** The last day of somebody's pay periods an approved payroll holds; null when none. */
export async function paidThrough(tx: Tx, employeeId: string) {
  const x = await tx.payrollItem.findFirst({ where: { employeeId, active: true, run: { status: { in: USED_STATUSES } } }, orderBy: { periodTo: 'desc' }, include: { run: { select: { number: true } } } });
  return x && { to: iso(x.periodTo), number: x.run.number };
}

/** Refuses a change of somebody's pay (wage, allowance) that would count on a day a payroll already paid. */
export async function refusePaidPeriod(tx: Tx, employeeId: string, from: string, format: (d: string) => string, what: string) {
  const p = await paidThrough(tx, employeeId);
  if (p && from <= p.to) throw inUse(`Payroll ${p.number} already paid up to ${format(p.to)}. ${what} can start on ${format(nextDay(p.to))} at the earliest; pay the difference for earlier days as a one-off amount.`);
}
const nextDay = (d: string) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); };
