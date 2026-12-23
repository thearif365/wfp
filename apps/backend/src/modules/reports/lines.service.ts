import {
  can, daysFrom, LINES_MAX_DAYS, type AttendanceLineKind, type AttendanceLines, type EmployeeCategory, type PayReportKind, type PayReportLines,
} from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { assertCan } from '../../services/access';
import { badRequest, notFound } from '../../utils/errors';
import { context, iso, toDate } from '../employees/employees.service';

/**
 * Reports made of lines (Phase 9, section 15), each filtered by dates, project, site, category and one person:
 *  - attendance: absent employees (marks that mean absent) and the overtime register (every entry with overtime, and its approval);
 *  - payroll: overtime payments, deductions and advance recoveries, from finalized and paid payrolls whose period ends in the dates.
 *    A payroll line belongs to the site that pays the person (the payroll item), like the payroll's own registers.
 * Reports "View" is needed at a site to see its lines, and Payroll "View" too for payroll lines.
 */
export interface LinesQuery { from: string; to: string; siteId?: string; projectId?: string; category?: EmployeeCategory; employeeId?: string }

async function placesFor(tx: Tx, ctx: AuthCtx, q: LinesQuery, payroll: boolean) {
  const c = await context(tx, ctx);
  assertCan(c.access, 'reports', 'view');
  if (payroll) assertCan(c.access, 'payroll', 'view');
  if (q.from > q.to) throw badRequest('The first day must not be after the last day.');
  if (daysFrom(q.from, q.to) + 1 > LINES_MAX_DAYS) throw badRequest(`Pick at most ${LINES_MAX_DAYS} days at a time.`);
  const sites = await tx.site.findMany({ include: { project: true } });
  const visible = sites.filter((s) => can(c.access, 'reports', 'view', s.id) && (!payroll || can(c.access, 'payroll', 'view', s.id)));
  if (q.siteId && !visible.some((s) => s.id === q.siteId)) throw notFound('That site was not found.');
  if (q.projectId && !visible.some((s) => s.projectId === q.projectId)) throw notFound('That project was not found.');
  const counted = new Map(visible.filter((s) => (!q.siteId || s.id === q.siteId) && (!q.projectId || s.projectId === q.projectId)).map((s) => [s.id, s]));
  const place = (siteId: string) => {
    const s = counted.get(siteId)!;
    return { site: { id: s.id, code: s.code, name: s.name }, project: s.project && { id: s.project.id, code: s.project.code, name: s.project.name } };
  };
  return { counted, place };
}

export async function attendanceLines(tx: Tx, ctx: AuthCtx, kind: AttendanceLineKind, q: LinesQuery): Promise<AttendanceLines> {
  const { counted, place } = await placesFor(tx, ctx, q, false);
  const entries = !counted.size ? [] : await tx.attendanceEntry.findMany({
    where: {
      date: { gte: toDate(q.from), lte: toDate(q.to) },
      ...(q.employeeId ? { employeeId: q.employeeId } : {}),
      ...(kind === 'absent' ? { status: { meaning: 'absent' } } : { overtime: { gt: 0 } }),
      day: { siteId: { in: [...counted.keys()] }, ...(q.category ? { category: q.category } : {}) },
    },
    include: { day: { select: { siteId: true, category: true, status: true } }, status: { select: { code: true, name: true } }, employee: { select: { number: true, name: true, designation: { select: { name: true } } } } },
    take: 20_000,
  });
  const rows = entries.map((e) => ({
    date: iso(e.date)!, ...place(e.day.siteId), category: e.day.category as EmployeeCategory,
    employee: { id: e.employeeId, number: e.employee.number, name: e.employee.name, designation: e.employee.designation.name },
    status: { code: e.status.code, name: e.status.name }, hours: Number(e.hours), overtime: Number(e.overtime),
    overtimeStatus: e.overtimeStatus, decidedBy: e.overtimeBy, note: e.overtimeNote, remarks: e.remarks, sheet: e.day.status,
  })).sort((a, b) => a.date.localeCompare(b.date) || a.site.code.localeCompare(b.site.code) || a.employee.number.localeCompare(b.employee.number));
  return { kind, from: q.from, to: q.to, rows };
}

const LINE_WHERE: Record<PayReportKind, object> = {
  overtime: { kind: 'earning', code: 'overtime' },
  deductions: { kind: 'deduction' },
  advances: { kind: 'advance' },
};

export async function payLines(tx: Tx, ctx: AuthCtx, kind: PayReportKind, q: LinesQuery): Promise<PayReportLines> {
  const { counted, place } = await placesFor(tx, ctx, q, true);
  const lines = !counted.size ? [] : await tx.payrollLine.findMany({
    where: {
      ...LINE_WHERE[kind],
      item: {
        active: true, siteId: { in: [...counted.keys()] }, ...(q.employeeId ? { employeeId: q.employeeId } : {}),
        run: { status: { in: ['finalized', 'paid'] }, periodTo: { gte: toDate(q.from), lte: toDate(q.to) }, ...(q.category ? { category: q.category } : {}) },
      },
    },
    include: { item: { select: { employeeId: true, employeeNumber: true, employeeName: true, siteId: true, periodFrom: true, periodTo: true, run: { select: { id: true, number: true, category: true, status: true } } } } },
    take: 20_000,
  });
  const rows = lines.map((l) => ({
    run: { id: l.item.run.id, number: l.item.run.number, category: l.item.run.category as EmployeeCategory, status: l.item.run.status },
    from: iso(l.item.periodFrom)!, to: iso(l.item.periodTo)!, ...place(l.item.siteId),
    employee: { id: l.item.employeeId, number: l.item.employeeNumber, name: l.item.employeeName },
    label: l.label, quantity: l.quantity === null ? null : Number(l.quantity), rate: l.rate === null ? null : Number(l.rate), amount: Number(l.amount),
  })).sort((a, b) => a.to.localeCompare(b.to) || a.run.number.localeCompare(b.run.number) || a.employee.number.localeCompare(b.employee.number) || a.label.localeCompare(b.label));
  return { kind, from: q.from, to: q.to, rows };
}
