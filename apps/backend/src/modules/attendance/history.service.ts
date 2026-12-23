import type { Prisma } from '@prisma/client';
import {
  addDays, dayKind, daysFrom, nowIn, ruleFor, sheetDeadline,
  type EmployeeCategory, type MonthDay, type MonthPerson, type OvertimeStatus, type PendingRow, type RuleWho, type SheetApproval, type SheetRow, type StatusMeaning,
} from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { assertCan, inProject } from '../../services/access';
import { loadRules } from '../../services/rules';
import { badRequest } from '../../utils/errors';
import { loadHolidays } from '../calendar/holidays.service';
import { checkDate, context, iso, toDate } from '../employees/employees.service';
import { shown, sitesOf, type AttendanceQuery } from './corrections.service';
import { approves, sees } from './register.service';

/**
 * Looking back at attendance. Nothing is changed here, and everything is read from the sheets:
 *  - listDays: the sheets that exist. listMonth: one month by person. Both also show sites that are switched off by now.
 *  - listPending: the days that need a sheet and have none, or an unfinished one. Nothing is stored about a missing sheet; it is worked out
 *    from who was assigned, the rules of that date and the calendar.
 */
const PAGE_SIZE = 50, MONTH_PAGE = 100;
export const DAY_FILTERS = ['all', 'draft', 'submitted', 'frozen', 'late', 'waiting'] as const;
type Dates = { category?: EmployeeCategory; from?: string; to?: string };
const CATEGORIES: EmployeeCategory[] = ['labor', 'staff'];
const has = (q: string) => ({ contains: q, mode: 'insensitive' as const });
const during = (from: Date, to: Date) => ({ fromDate: { lte: to }, OR: [{ toDate: null }, { toDate: { gte: from } }] });

export async function listDays(tx: Tx, ctx: AuthCtx, q: AttendanceQuery & Dates & { projectId?: string; state?: (typeof DAY_FILTERS)[number] }) {
  const c = await context(tx, ctx);
  assertCan(c.access, 'attendance', 'view');
  for (const d of [q.from, q.to]) if (d) checkDate(d, 'the list');
  const page = q.page ?? 1, pageSize = q.pageSize ?? PAGE_SIZE, now = new Date();
  const states: Partial<Record<string, Prisma.AttendanceDayWhereInput>> = {
    draft: { status: 'draft' }, submitted: { status: 'submitted', OR: [{ lockedAt: null }, { lockedAt: { gt: now } }] }, frozen: { lockedAt: { lte: now } }, late: { late: true }, waiting: { approval: 'waiting' },
  };
  const where: Prisma.AttendanceDayWhereInput = { AND: [
    { siteId: { in: await inProject(tx, sitesOf(c, sees, q.siteId), q.projectId) } }, states[q.state ?? ''] ?? {}, ...(q.category ? [{ category: q.category }] : []),
    ...(q.from ? [{ date: { gte: toDate(q.from) } }] : []), ...(q.to ? [{ date: { lte: toDate(q.to) } }] : []), ...(q.q ? [{ OR: [{ submittedBy: has(q.q) }, { site: { name: has(q.q) } }] }] : []),
  ] };
  const total = await tx.attendanceDay.count({ where });
  const days = await tx.attendanceDay.findMany({ where, include: { site: true }, orderBy: [{ date: 'desc' }, { site: { code: 'asc' } }, { category: 'asc' }, { id: 'asc' }], skip: (page - 1) * pageSize, take: pageSize });
  const sums = await tx.attendanceEntry.groupBy({ by: ['dayId', 'statusId', 'overtimeStatus'], where: { dayId: { in: days.map((d) => d.id) } }, _count: { _all: true }, _sum: { overtime: true } });
  const meaning = new Map((await tx.attendanceStatus.findMany()).map((s) => [s.id, s.meaning as StatusMeaning]));
  const fixed = await tx.attendanceCorrection.groupBy({ by: ['siteId', 'date', 'category'], where: { status: 'approved', siteId: { in: [...new Set(days.map((d) => d.siteId))] }, date: { in: days.map((d) => d.date) } }, _count: { _all: true } });

  const rows = days.map((d): SheetRow => {
    const mine = sums.filter((s) => s.dayId === d.id), counts: SheetRow['counts'] = {};
    let people = 0, overtime = 0, waits = 0;
    for (const s of mine) {
      const m = meaning.get(s.statusId)!, hours = Math.round(Number(s._sum.overtime ?? 0) * 100);
      counts[m] = (counts[m] ?? 0) + s._count._all; people += s._count._all;
      if (s.overtimeStatus !== 'refused') overtime += hours;
      if (s.overtimeStatus === 'pending') waits += hours;
    }
    return {
      id: d.id, date: iso(d.date), category: d.category as EmployeeCategory, site: { id: d.siteId, name: d.site.name },
      state: d.status === 'draft' ? 'draft' : d.lockedAt && d.lockedAt <= now ? 'frozen' : 'submitted', late: d.late, approval: d.approval as SheetApproval, submittedBy: d.submittedBy, submittedAt: d.submittedAt?.toISOString() ?? null,
      people, counts, overtime: overtime / 100, overtimeWaiting: waits / 100,
      corrected: fixed.find((x) => x.siteId === d.siteId && x.category === d.category && x.date.getTime() === d.date.getTime())?._count._all ?? 0,
    };
  });
  return { page, pageSize, total, rows };
}

/** Everybody who was at the sites during a month, one value per day. Days at a site the reader may not see are left out without a word. */
export async function listMonth(tx: Tx, ctx: AuthCtx, q: AttendanceQuery & { month: string; category?: EmployeeCategory; projectId?: string; employeeId?: string }) {
  const c = await context(tx, ctx);
  assertCan(c.access, 'attendance', 'view');
  const first = `${q.month}-01`;
  checkDate(first, 'the month');
  const last = addDays(`${addDays(first, 31).slice(0, 7)}-01`, -1), from = toDate(first), to = toDate(last);
  const page = q.page ?? 1, pageSize = q.pageSize ?? MONTH_PAGE, siteIds = await inProject(tx, sitesOf(c, sees, q.siteId), q.projectId);
  const here = { siteId: { in: siteIds }, ...during(from, to) };
  const where: Prisma.EmployeeWhereInput = { AND: [
    { assignments: { some: here } }, ...(q.employeeId ? [{ id: q.employeeId }] : []), ...(q.category ? [{ category: q.category }] : []), ...(q.q ? [{ OR: [{ name: has(q.q) }, { number: has(q.q) }] }] : []),
  ] };
  const total = await tx.employee.count({ where });
  const people = await tx.employee.findMany({ where, include: { designation: true, assignments: { where: here } }, orderBy: [{ number: 'asc' }, { id: 'asc' }], skip: (page - 1) * pageSize, take: pageSize });
  const entries = await tx.attendanceEntry.findMany({ where: { employeeId: { in: people.map((p) => p.id) }, date: { gte: from, lte: to }, day: { siteId: { in: siteIds } } }, include: { status: true, day: true } });
  const marked = new Map(entries.map((e) => [`${e.employeeId} ${iso(e.date)}`, e]));
  const rules = await loadRules(tx), holidays = await loadHolidays(tx);
  const sites = new Map((await tx.site.findMany({ where: { id: { in: siteIds } } })).map((s) => [s.id, s]));
  const dates = Array.from({ length: daysFrom(first, last) + 1 }, (_, i) => addDays(first, i));

  const rows = people.map((p): MonthPerson => {
    const category = p.category as EmployeeCategory;
    const days = dates.map((date): MonthDay | null => {
      const e = marked.get(`${p.id} ${date}`);
      if (e) return { siteId: e.day.siteId, off: null, mark: { ...shown(e.status, e), meaning: e.status.meaning as StatusMeaning, overtimeStatus: e.overtimeStatus as OvertimeStatus, draft: e.day.status === 'draft' } };
      const stay = p.assignments.find((a) => iso(a.fromDate) <= date && (!a.toDate || iso(a.toDate) >= date));
      if (!stay) return null;
      const kind = dayKind(rules, holidays, { category, employeeId: p.id, siteId: stay.siteId, projectId: sites.get(stay.siteId)?.projectId ?? null }, date);
      return { siteId: stay.siteId, mark: null, off: kind.kind === 'work' ? null : kind.holiday ?? 'Weekly holiday' };
    });
    return { id: p.id, number: p.number, name: p.name, category, designation: p.designation.name, days };
  });
  return { month: q.month, today: c.today, sites: [...sites.values()].map((s) => ({ id: s.id, name: s.name })), page, pageSize, total, rows };
}

const MOST_DAYS = 93;
/**
 * The days that need a sheet and have no finished one. Counting starts on the first day the company entered any attendance, so the time
 * before the program was used is not missing. The rule attendance.expected says which days need a sheet at a site.
 */
export async function listPending(tx: Tx, ctx: AuthCtx, q: AttendanceQuery & Dates & { due?: PendingRow['due'] | 'all' }) {
  const c = await context(tx, ctx);
  assertCan(c.access, 'attendance', 'view');
  const to = q.to && q.to < c.today ? q.to : c.today, from = q.from ?? addDays(to, 1 - 31);
  checkDate(from, 'the list'); checkDate(to, 'the list');
  if (daysFrom(from, to) >= MOST_DAYS) throw badRequest('Pick at most three months.');
  const all = await findPending(tx, { siteIds: sitesOf(c, sees, q.siteId), from, to, today: c.today, timezone: String(c.settings.timezone), category: q.category, q: q.q, phone: (id) => approves(c, id) });
  const counts = { overdue: 0, open: 0, hr: 0 };
  for (const r of all) counts[r.due] += 1;
  // The newest day first; within a day the order of the sites stays.
  const rows = all.filter((r) => !q.due || q.due === 'all' || r.due === q.due).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const page = q.page ?? 1, pageSize = q.pageSize ?? PAGE_SIZE;
  return { from, to, counts, page, pageSize, total: rows.length, rows: rows.slice((page - 1) * pageSize, page * pageSize) };
}

/** Every day from `from` to `to` at these (switched-on) sites that has no finished sheet. Also used without a signed-in person, to send notices. */
export async function findPending(tx: Tx, o: { siteIds: string[]; from: string; to: string; today: string; timezone: string; category?: EmployeeCategory; q?: string; phone: (siteId: string) => boolean }): Promise<PendingRow[]> {
  const { from, to, q } = o;
  const begun = await tx.attendanceDay.findFirst({ orderBy: { date: 'asc' }, select: { date: true } });
  const start = [from, begun ? iso(begun.date) : o.today].sort()[1]!;

  const range = { gte: toDate(start), lte: toDate(to) };
  const sites = await tx.site.findMany({
    where: { isActive: true, id: { in: o.siteIds }, ...(q ? { OR: [{ name: has(q) }, { project: { name: has(q) } }, { people: { some: { role: 'timekeeper', toDate: null, name: has(q) } } }] } : {}) },
    include: { project: true, people: { where: { role: 'timekeeper', OR: [{ toDate: null }, { toDate: { gte: toDate(o.today) } }] } } }, orderBy: { code: 'asc' },
  });
  const siteId = { in: sites.map((s) => s.id) };
  const stays = await tx.assignment.findMany({ where: { siteId, ...during(range.gte, range.lte) }, include: { employee: { select: { category: true } } } });
  // The marks of each sheet counted for these sheets only (Prisma's _count counted every sheet of the company first: the speed test).
  const days = await tx.attendanceDay.findMany({ where: { siteId, date: range } });
  const marked = new Map((await tx.attendanceEntry.groupBy({ by: ['dayId'], where: { dayId: { in: days.map((d) => d.id) } }, _count: { _all: true } })).map((x) => [x.dayId, x._count._all]));
  const sheets = new Map(days.map((d) => [`${d.siteId} ${iso(d.date)} ${d.category}`, { ...d, _count: { entries: marked.get(d.id) ?? 0 } }]));
  const rules = await loadRules(tx), holidays = await loadHolidays(tx), now = nowIn(o.timezone);

  const all: PendingRow[] = [];
  for (const s of sites) for (const category of o.category ? [o.category] : CATEGORIES) {
    const here: RuleWho = { category, siteId: s.id, projectId: s.projectId };
    const team = stays.filter((a) => a.siteId === s.id && a.employee.category === category).map((a) => ({ id: a.employeeId, from: iso(a.fromDate), to: a.toDate && iso(a.toDate) }));
    const keepers = s.people.map((p) => ({ name: p.name, phone: o.phone(s.id) ? p.phone : null }));
    for (let date = start; date <= to; date = addDays(date, 1)) {
      const id = `${s.id} ${date} ${category}`, d = sheets.get(id);
      const people = team.filter((p) => p.from <= date && (!p.to || p.to >= date));
      let state: PendingRow['state'];
      if (d?.status === 'submitted') {
        if (d.approval !== 'waiting' && d._count.entries >= people.length) continue;
        state = d.approval === 'waiting' ? 'waiting' : 'people';
      } else if (d) state = d.reopenedAt ? 'reopened' : 'draft';
      else {
        const how = people.length ? ruleFor(rules, 'attendance.expected', here, date).value.how : 'none';
        if (how === 'none' || (how === 'work' && people.every((p) => dayKind(rules, holidays, { ...here, employeeId: p.id }, date).kind !== 'work'))) continue;
        state = 'new';
      }
      const deadline = sheetDeadline(ruleFor(rules, 'attendance.deadline', here, date).value, date);
      all.push({
        id, date, category, site: { id: s.id, name: s.name, project: s.project?.name ?? null }, state, due: state === 'waiting' ? 'hr' : now > deadline ? 'overdue' : 'open',
        people: people.length, marked: d?._count.entries ?? 0, deadline, submittedBy: d?.submittedBy ?? null, timekeepers: keepers,
      });
    }
  }
  return all;
}
