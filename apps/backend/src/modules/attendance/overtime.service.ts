import type { Prisma } from '@prisma/client';
import { formatDate, type EmployeeCategory, type OvertimeRow, type OvertimeStatus } from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { audit } from '../../services/audit';
import { AppError, badRequest, forbidden, notFound } from '../../utils/errors';
import { checkDate, iso, toDate, type Context } from '../employees/employees.service';
import { lockSheets, lookAtAttendance, named, ownAllowed, shown, sitesOf, type AttendanceQuery } from './corrections.service';
import { approves, sees } from './register.service';
import { followUpCorrections } from '../payroll/follow-up';

/**
 * Overtime waits on each submitted line until somebody with "Approve attendance" at the site says yes or no. Only approved hours are paid.
 * A decision can be turned round later. The rule own.overtime says whether whoever entered the hours may approve them.
 * Decided after a payroll paid that day: the difference goes into the next payroll as a one-off amount (payroll/follow-up.ts).
 */
const PAGE_SIZE = 50;
const WITH = { employee: true, status: true, day: { include: { site: true } } } as const;
type Full = Prisma.AttendanceEntryGetPayload<{ include: typeof WITH }>;
type View = Awaited<ReturnType<typeof lookAtAttendance>>;

const enteredByMe = (e: Full, ctx: AuthCtx) => (e.overtimeAskedById ?? e.day.submittedById) === ctx.userId;
const needsOther = (e: Full, c: View, ctx: AuthCtx) => enteredByMe(e, ctx) && !ownAllowed(c, 'own.overtime', e.day.category, e.day.site);

const row = (e: Full, c: View, ctx: AuthCtx): OvertimeRow => ({
  id: e.id, date: iso(e.date), category: e.day.category as EmployeeCategory, site: { id: e.day.siteId, name: e.day.site.name }, employee: { id: e.employeeId, number: e.employee.number, name: e.employee.name },
  mark: shown(e.status, e), status: e.overtimeStatus as OvertimeStatus, enteredBy: e.day.submittedBy, decidedBy: e.overtimeBy, decidedAt: e.overtimeAt?.toISOString() ?? null, note: e.overtimeNote,
  needsOther: needsOther(e, c, ctx),
});

const mayLook = (c: Context) => { if (!sitesOf(c, approves).length) throw forbidden('You need the right Approve attendance.'); };

export async function listOvertime(tx: Tx, ctx: AuthCtx, q: AttendanceQuery & { status?: OvertimeStatus | 'all'; from?: string; to?: string }) {
  const c = await lookAtAttendance(tx, ctx);
  mayLook(c);
  for (const d of [q.from, q.to]) if (d) checkDate(d, 'the list');
  const page = Math.max(1, q.page ?? 1), pageSize = q.pageSize ?? PAGE_SIZE;
  const where: Prisma.AttendanceEntryWhereInput = { AND: [
    { overtime: { gt: 0 }, day: { siteId: { in: sitesOf(c, approves, q.siteId) }, status: 'submitted' } },
    ...(q.status && q.status !== 'all' ? [{ overtimeStatus: q.status }] : []),
    ...(q.from ? [{ date: { gte: toDate(q.from) } }] : []), ...(q.to ? [{ date: { lte: toDate(q.to) } }] : []), ...named(q.q),
  ] };
  const total = await tx.attendanceEntry.count({ where });
  const hours = Number((await tx.attendanceEntry.aggregate({ where, _sum: { overtime: true } }))._sum.overtime ?? 0);
  const rows = await tx.attendanceEntry.findMany({ where, include: WITH, orderBy: [{ date: 'desc' }, { employee: { number: 'asc' } }, { id: 'asc' }], skip: (page - 1) * pageSize, take: pageSize });
  return { page, pageSize, total, hours, rows: rows.map((e) => row(e, c, ctx)) };
}

/** `overtime`: the hours the person deciding has seen. */
export async function decideOvertime(tx: Tx, ctx: AuthCtx, i: { items: { id: string; overtime: number }[]; approve: boolean; note?: string | null }): Promise<OvertimeRow[]> {
  const c = await lookAtAttendance(tx, ctx);
  mayLook(c);
  const seen = new Map(i.items.map((x) => [x.id, x.overtime])), where = { id: { in: [...seen.keys()] } };
  await lockSheets(tx, ctx, (await tx.attendanceEntry.findMany({ where, include: { day: true } })).map((e) => ({ siteId: e.day.siteId, date: iso(e.date), category: e.day.category as EmployeeCategory })));
  const rows = await tx.attendanceEntry.findMany({ where, include: WITH });
  if (rows.length !== seen.size || rows.some((e) => !sees(c, e.day.siteId))) throw notFound('Overtime');
  const status = i.approve ? 'approved' : 'refused', now = new Date();
  for (const e of rows) {
    const who = `${e.employee.name}, ${formatDate(iso(e.date), String(c.settings.dateFormat))}`;
    if (!approves(c, e.day.siteId)) throw forbidden('You need the right Approve attendance at this site.');
    if (e.day.status !== 'submitted') throw badRequest(`${who}: the sheet is open again. Decide when it is submitted.`);
    if (Number(e.overtime) !== seen.get(e.id)) throw new AppError(409, 'changed', `${who}: the hours have changed since you opened the page. Reload it and look again.`);
    if (e.overtimeStatus === status) throw new AppError(409, 'changed', `${who}: already ${status}. Reload the page.`);
    if (i.approve && needsOther(e, c, ctx)) throw forbidden(`${who}: you entered this overtime yourself. Someone else must approve it.`);
  }
  await tx.attendanceEntry.updateMany({ where, data: { overtimeStatus: status, overtimeBy: ctx.name, overtimeAt: now, overtimeNote: i.note ?? null } });
  await followUpCorrections(tx, ctx, [...new Set(rows.map((e) => e.employeeId))]);
  // One line in the log for each sheet.
  for (const dayId of new Set(rows.map((e) => e.dayId))) {
    const mine = rows.filter((e) => e.dayId === dayId), { day } = mine[0]!;
    await audit(tx, ctx, {
      action: i.approve ? 'approve' : 'refuse', entity: 'overtime', recordId: dayId, siteId: day.siteId, before: { status: [...new Set(mine.map((e) => e.overtimeStatus))].join(', ') },
      after: { site: day.site.name, date: iso(day.date), category: day.category, people: mine.map((e) => `${e.employee.number}, ${e.employee.name}, ${Number(e.overtime)} h`), note: i.note ?? null, ...(i.approve && mine.some((e) => enteredByMe(e, ctx)) ? { ownRequest: true } : {}) },
    });
  }
  return (await tx.attendanceEntry.findMany({ where, include: WITH })).map((e) => row(e, c, ctx));
}
