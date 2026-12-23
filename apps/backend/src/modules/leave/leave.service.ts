import { Prisma, type AttendanceStatus, type Employee, type LeaveAdjustment, type LeaveRequest, type Site } from '@prisma/client';
import {
  addDays, can, countedDates, daysFrom, dayKind, formatDate, hasRight, leaveMonths, monthEnd, monthOf, nextMonth, planPaidLeave, ruleFor, usualHours,
  type AdjustmentKind, type AdjustmentRow, type BalancePage, type BalanceRow, type DatedRule, type EmployeeCategory, type Holiday, type LeaveDate, type LeaveMonthIn,
  type LeavePage, type LeavePreview, type LeaveRegisterPage, type LeaveRegisterRow, type LeaveRow, type LeaveStatus, type MedicalDate, type RegisterQuery, type RuleWho, type StatusMeaning,
} from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { assertCan, inProject } from '../../services/access';
import { audit } from '../../services/audit';
import { loadRules } from '../../services/rules';
import { AppError, badRequest, forbidden, inUse, notFound } from '../../utils/errors';
import { named, lockSheets } from '../attendance/corrections.service';
import { UNDECIDED, type SheetKey } from '../attendance/register.service';
import { loadHolidays } from '../calendar/holidays.service';
import { checkDate, context, homeOf, iso, toDate, type Context } from '../employees/employees.service';
import { followUpCorrections } from '../payroll/follow-up';

/**
 * Leave: paid and unpaid leave for whole days, asked for by HR for one person (people on the sites do not sign in).
 *  - The kinds of leave are the attendance statuses meaning paid or unpaid leave. Which days count follows leave.holidays.
 *  - Paid leave comes out of a balance worked out month by month (packages/shared/src/leave.ts): leave.monthly, leave.unused, leave.extra,
 *    what is on the register, and HR's adjustments. Unpaid leave needs no balance.
 *  - Asking needs "Add" in Leave at the person's site on the first day, deciding "Approve leave" there. leave.approval says whether somebody
 *    must approve it; whoever may approve it has done so by asking, unless own.leave says no.
 *  - Approved, it writes its mark on the register for every day that counts, on the sheet of the site of that day (a sheet is started where
 *    there is none), locked sheets too. Marks already there are replaced or refused as leave.overMarks says; the old ones are kept.
 *  - Cancelling approved leave takes its marks off the register again and puts back what they replaced.
 * Payroll reads the marks; a day of leave changed after a finalized payroll paid it becomes a one-off amount in the next one.
 */
const PAGE_SIZE = 50;
const MAX_DAYS = 366;
const WITH = { employee: true, site: true, kind: true } as const;
type Full = LeaveRequest & { employee: Employee; site: Site; kind: AttendanceStatus };
export type Person = Employee & { assignments: { siteId: string; fromDate: Date; toDate: Date | null; site: Pick<Site, 'id' | 'name' | 'projectId'> }[] };

export interface View extends Context { rules: DatedRule[]; holidays: Holiday[] }
export const look = async (tx: Tx, ctx: AuthCtx): Promise<View> => ({ ...await context(tx, ctx), rules: await loadRules(tx), holidays: await loadHolidays(tx) });

const sees = (c: Context, siteId: string) => can(c.access, 'leave', 'view', siteId);
const asks = (c: Context, siteId: string) => can(c.access, 'leave', 'edit', siteId);
const decides = (c: Context, siteId: string) => sees(c, siteId) && hasRight(c.access, 'leave.approve', siteId);
const isLeave = (s: AttendanceStatus) => s.meaning === 'paid_leave' || s.meaning === 'unpaid_leave';
export const fits = (s: AttendanceStatus, category: string) => s.isActive && (s.category === 'both' || s.category === category);

export const WITH_SITES = { assignments: { include: { site: { select: { id: true, name: true, projectId: true } } }, orderBy: { fromDate: 'asc' } } } as const;
/** Where somebody worked on a date. */
export const placeOn = (e: Person, date: string) => e.assignments.find((a) => iso(a.fromDate) <= date && (!a.toDate || iso(a.toDate) >= date));
export const whoOn = (e: Person, date: string): RuleWho & { siteId: string } | null => {
  const a = placeOn(e, date);
  return a ? { category: e.category as EmployeeCategory, employeeId: e.id, siteId: a.siteId, projectId: a.site.projectId } : null;
};
/** The rules of a month count for its first day, or the joining day in the month somebody joined. */
const firstDay = (e: Person, month: string) => { const j = iso(e.joiningDate); return monthOf(j) === month ? j : `${month}-01`; };
const homeWho = (e: Person, date: string): RuleWho => whoOn(e, date) ?? whoOn(e, iso(homeOf(e.assignments, date).fromDate))!;

const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleString('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayWords = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

// ---- The balance ----

interface Facts { used: Map<string, number>; adjustments: LeaveAdjustment[] }
/** Days of paid leave on the register per person and month, up to the end of `upTo`. */
async function usedBy(tx: Tx, ids: string[], upTo: string) {
  const rows = ids.length ? await tx.$queryRaw<{ employee_id: string; month: string; days: number }[]>`
    SELECT e.employee_id, to_char(e.date, 'YYYY-MM') AS month, count(*)::int AS days
    FROM attendance_entries e JOIN attendance_statuses s ON s.id = e.status_id
    WHERE e.employee_id = ANY(${ids}::uuid[]) AND s.meaning = 'paid_leave' AND e.date <= ${monthEnd(upTo)}::date
    GROUP BY e.employee_id, month` : [];
  const out = new Map<string, Map<string, number>>();
  for (const r of rows) out.set(r.employee_id, (out.get(r.employee_id) ?? new Map()).set(r.month, r.days));
  // Medical leave that also uses up ordinary paid leave (medical.usesLeave).
  const medical = ids.length ? await tx.medicalLeave.findMany({ where: { employeeId: { in: ids }, status: 'approved', fromDate: { lte: toDate(monthEnd(upTo)) } }, select: { employeeId: true, dates: true } }) : [];
  for (const m of medical) {
    for (const d of m.dates as unknown as MedicalDate[]) {
      if (!d.usesLeave || d.date > monthEnd(upTo)) continue;
      const map = out.get(m.employeeId) ?? new Map<string, number>();
      out.set(m.employeeId, map.set(monthOf(d.date), (map.get(monthOf(d.date)) ?? 0) + 1));
    }
  }
  return out;
}
async function factsOf(tx: Tx, ids: string[], upTo: string): Promise<Map<string, Facts>> {
  const used = await usedBy(tx, ids, upTo);
  const adjustments = ids.length ? await tx.leaveAdjustment.findMany({ where: { employeeId: { in: ids } }, orderBy: [{ month: 'asc' }, { madeAt: 'asc' }] }) : [];
  return new Map(ids.map((id) => [id, { used: used.get(id) ?? new Map(), adjustments: adjustments.filter((a) => a.employeeId === id) }]));
}

/**
 * Someone's months, from the month the balance starts to `upTo`. It starts at the last opening balance HR set, else when there is
 * something to count (the first day of paid leave or adjustment), but never before the joining month.
 */
function monthsOf(c: Pick<View, 'rules'>, e: Person, f: Facts, upTo: string, less: Map<string, number> = new Map(), since?: string): LeaveMonthIn[] {
  const opening = f.adjustments.filter((a) => a.kind === 'opening' && monthOf(iso(a.month)) <= upTo).at(-1);
  // since: the first month of a leave being planned, which counts from then on (it may start in the month before upTo).
  const seen = [...f.used.keys(), ...f.adjustments.map((a) => monthOf(iso(a.month))), upTo, ...(since ? [since] : [])].sort();
  const joined = monthOf(iso(e.joiningDate));
  let m = opening ? monthOf(iso(opening.month)) : seen[0]! < joined ? joined : seen[0]!;
  if (m > upTo) return [];
  const out: LeaveMonthIn[] = [];
  for (; m <= upTo; m = nextMonth(m)) {
    const who = homeWho(e, firstDay(e, m)), rule = (key: string) => ruleFor(c.rules, key, who, firstDay(e, m)).value;
    // Only the month the balance starts in can hold an opening balance: changes made there before it do not count.
    const here = f.adjustments.filter((a) => monthOf(iso(a.month)) === m), open = here.filter((a) => a.kind === 'opening').at(-1);
    out.push({
      month: m, allowance: Number(rule('leave.monthly').days), unused: rule('leave.unused'), extra: String(rule('leave.extra').how),
      used: Math.max(0, (f.used.get(m) ?? 0) - (less.get(m) ?? 0)),
      change: here.filter((a) => a.kind === 'change' && (!open || a.madeAt > open.madeAt)).reduce((s, a) => s + Number(a.days), 0),
      opening: open ? Number(open.days) : null,
    });
  }
  return out;
}


/**
 * For payroll: the days of paid leave on the register, from..to, that are above the balance of their month when leave.extra does not
 * take them from next month. They are the last days of paid leave of that month. Keys are "employeeId date".
 */
export async function leaveAbove(tx: Tx, people: Person[], from: string, to: string, rules: DatedRule[]): Promise<Set<string>> {
  const out = new Set<string>();
  if (!people.length) return out;
  const marks = await tx.attendanceEntry.findMany({
    where: { employeeId: { in: people.map((e) => e.id) }, date: { gte: toDate(`${monthOf(from)}-01`), lte: toDate(monthEnd(monthOf(to))) }, status: { meaning: 'paid_leave' } },
    select: { employeeId: true, date: true }, orderBy: { date: 'asc' },
  });
  const marksOf = new Map<string, string[]>();
  for (const x of marks) { const d = iso(x.date), k = `${x.employeeId} ${monthOf(d)}`; (marksOf.get(k) ?? marksOf.set(k, []).get(k)!).push(d); }
  // Only somebody with paid leave on the register in these months can be above the balance: the balance is read for them alone.
  const some = new Set(marks.map((x) => x.employeeId)), mine = people.filter((e) => some.has(e.id));
  const facts = await factsOf(tx, mine.map((e) => e.id), monthOf(to));
  for (const e of mine) {
    for (let m = monthOf(from); m <= monthOf(to); m = nextMonth(m)) {
      const months = monthsOf({ rules }, e, facts.get(e.id)!, m), last = leaveMonths(months).at(-1), here = months.at(-1);
      if (!last || last.month !== m || last.left >= 0 || here?.extra === 'next') continue;
      const dates = marksOf.get(`${e.id} ${m}`) ?? [];
      for (const d of dates.slice(Math.max(0, dates.length - Math.ceil(-last.left - 1e-9)))) out.add(`${e.id} ${d}`);
    }
  }
  return out;
}
// ---- Which days a leave has, and which of them are paid ----

interface Planned {
  who: RuleWho & { siteId: string };
  days: { date: string; counted: boolean; holiday: string | null; siteId: string; paid: boolean }[];
  counted: string[]; paid: string[]; unpaid: string[];
  left: number | null; problem: string | null;
  /** On the counted days now: the person's marks. */
  marks: Map<string, { id: string; statusId: string; code: string; meaning: string; hours: number; overtime: number; remarks: string | null; leaveId: string | null; dayId: string }>;
  unpaidStatus: AttendanceStatus | null;
}

export async function person(tx: Tx, id: string): Promise<Person | null> {
  return tx.employee.findUnique({ where: { id }, include: WITH_SITES }) as Promise<Person | null>;
}

/** Works out a leave. `ignore` = this leave itself, when it is decided. Problems are said in plain words, never thrown. */
async function plan(tx: Tx, c: View, e: Person, status: AttendanceStatus, from: string, to: string, ignore?: string): Promise<Planned> {
  const say = (d: string) => formatDate(d, String(c.settings.dateFormat ?? 'DD/MM/YYYY'));
  const out: Planned = { who: whoOn(e, from) as Planned['who'], days: [], counted: [], paid: [], unpaid: [], left: null, problem: null, marks: new Map(), unpaidStatus: null };
  const no = (problem: string) => ({ ...out, problem });
  if (to < from) return no('The last day is before the first day.');
  if (daysFrom(from, to) >= MAX_DAYS) return no(`One leave can be at most ${MAX_DAYS} days. Ask for two.`);
  if (from < iso(e.joiningDate)) return no(`${e.name} joined on ${say(iso(e.joiningDate))}.`);
  if (e.leavingDate && to > iso(e.leavingDate)) return no(`The last day of work of ${e.name} is ${say(iso(e.leavingDate))}.`);
  if (!isLeave(status)) return no('Pick a kind of leave.');
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const who = whoOn(e, d);
    if (!who) return no(`${e.name} does not work at any site on ${say(d)}.`);
    const k = dayKind(c.rules, c.holidays, who, d);
    out.days.push({ date: d, counted: false, holiday: k.kind === 'work' ? null : k.kind === 'public' ? k.holiday : 'Weekly holiday', siteId: who.siteId, paid: false });
  }
  out.counted = countedDates(out.days.map((d) => ({ date: d.date, holiday: !!d.holiday, how: String(ruleFor(c.rules, 'leave.holidays', whoOn(e, d.date)!, d.date).value.how) })));
  for (const d of out.days) d.counted = out.counted.includes(d.date);

  const other = await tx.leaveRequest.findFirst({ where: { employeeId: e.id, status: { in: ['pending', 'approved'] }, fromDate: { lte: toDate(to) }, toDate: { gte: toDate(from) }, ...(ignore ? { id: { not: ignore } } : {}) } });
  if (other) return no(`${e.name} already has leave ${other.status === 'pending' ? 'asked for ' : ''}from ${say(iso(other.fromDate))} to ${say(iso(other.toDate))}.`);
  const ill = await tx.medicalLeave.findFirst({ where: { employeeId: e.id, status: { in: ['pending', 'approved'] }, fromDate: { lte: toDate(to) }, toDate: { gte: toDate(from) } } });
  if (ill) return no(`${e.name} has medical leave ${ill.status === 'pending' ? 'reported ' : ''}from ${say(iso(ill.fromDate))} to ${say(iso(ill.toDate))}.`);
  if (!out.counted.length) return no('These are all holidays: there is no day of leave to take.');

  const entries = await tx.attendanceEntry.findMany({ where: { employeeId: e.id, date: { in: out.counted.map(toDate) } }, include: { status: true } });
  for (const x of entries) out.marks.set(iso(x.date), { id: x.id, statusId: x.statusId, code: x.status.code, meaning: x.status.meaning, hours: Number(x.hours), overtime: Number(x.overtime), remarks: x.remarks, leaveId: x.leaveId, dayId: x.dayId });

  if (status.meaning === 'unpaid_leave') { out.unpaid = [...out.counted]; return out; }
  // Paid leave already on the register for these days is this leave's own: it does not count twice.
  const less = new Map<string, number>();
  for (const [d, m] of out.marks) if (m.meaning === 'paid_leave') less.set(monthOf(d), (less.get(monthOf(d)) ?? 0) + 1);
  const upTo = monthOf(to), facts = (await factsOf(tx, [e.id], upTo)).get(e.id)!;
  const months = monthsOf(c, e, facts, upTo, less, monthOf(from));
  out.left = leaveMonths(months).find((m) => m.month === monthOf(from))?.left ?? null;
  const next = (m: string) => Number(ruleFor(c.rules, 'leave.monthly', homeWho(e, `${nextMonth(m)}-01`), `${nextMonth(m)}-01`).value.days);
  const p = planPaidLeave(months, out.counted, next);
  if (p.short) {
    return no(p.short.extra === 'next'
      ? `Not enough paid leave in ${monthName(p.short.month)}, even with next month's: ${dayWords(p.short.left)} left.`
      : `Only ${dayWords(p.short.left)} of paid leave ${p.short.left === 1 ? 'is' : 'are'} left in ${monthName(p.short.month)}.`);
  }
  out.paid = p.paid; out.unpaid = p.unpaid;
  for (const d of out.days) d.paid = out.paid.includes(d.date);
  if (out.unpaid.length) {
    out.unpaidStatus = (await tx.attendanceStatus.findMany({ where: { meaning: 'unpaid_leave' }, orderBy: [{ sort: 'asc' }, { code: 'asc' }] })).find((s) => fits(s, e.category)) ?? null;
    if (!out.unpaidStatus) return no(`${dayWords(out.unpaid.length)} ${out.unpaid.length === 1 ? 'is' : 'are'} over the paid leave and would be unpaid leave, but there is no attendance status for unpaid leave. Add one under Attendance statuses.`);
  }
  return out;
}

export interface LeaveInput { employeeId: string; statusId: string; from: string; to: string }

/** What a leave would be, for the form. */
export async function previewLeave(tx: Tx, ctx: AuthCtx, i: LeaveInput): Promise<LeavePreview> {
  const c = await look(tx, ctx);
  assertCan(c.access, 'leave', 'edit');
  checkDate(i.from, 'the first day'); checkDate(i.to, 'the last day');
  const { e, status } = await asked(tx, c, i);
  const p = await plan(tx, c, e, status, i.from, i.to);
  const replaces = p.counted.filter((d) => { const m = p.marks.get(d); return m && m.statusId !== (p.paid.includes(d) || status.meaning === 'unpaid_leave' ? status.id : p.unpaidStatus?.id); }).length;
  return {
    days: p.days.map((d) => ({ date: d.date, counted: d.counted, holiday: d.holiday, paid: d.paid, mark: p.marks.get(d.date)?.code ?? null })),
    counted: p.counted.length, paid: p.paid.length, unpaid: p.unpaid.length, left: p.left, problem: p.problem, replaces,
  };
}

/** The person and the kind of leave, checked: a person the reader may not see is not found. */
async function asked(tx: Tx, c: View, i: LeaveInput) {
  const e = await person(tx, i.employeeId);
  const site = e && (placeOn(e, i.from) ?? homeOf(e.assignments, i.from));
  if (!e || !site || !sees(c, site.siteId)) throw notFound('Employee');
  const status = await tx.attendanceStatus.findUnique({ where: { id: i.statusId } });
  if (!status || !isLeave(status)) throw badRequest('Pick a kind of leave from the list.');
  if (!fits(status, e.category)) throw badRequest(`${status.name} is not for ${e.category === 'labor' ? 'labor' : 'staff'}. Pick another kind of leave.`);
  return { e, status, siteId: site.siteId };
}

// ---- Rows ----

const ownAllowed = (c: View, t: Pick<LeaveRequest, 'category'> & { site: Pick<Site, 'id' | 'projectId'> }) =>
  ruleFor(c.rules, 'own.leave', { category: t.category as EmployeeCategory, siteId: t.site.id, projectId: t.site.projectId }, c.today).value.yes === true;

function row(t: Full, c: View, ctx: AuthCtx): LeaveRow {
  const waits = t.status === 'pending', mayDecide = waits && decides(c, t.siteId);
  return {
    id: t.id, category: t.category as EmployeeCategory, employee: { id: t.employeeId, number: t.employee.number, name: t.employee.name }, site: { id: t.siteId, name: t.site.name },
    status: { id: t.kind.id, code: t.kind.code, name: t.kind.name, paid: t.kind.meaning === 'paid_leave' }, from: iso(t.fromDate), to: iso(t.toDate),
    days: Number(t.days), unpaidDays: Number(t.unpaidDays), dates: t.dates as unknown as LeaveDate[], reason: t.reason, state: t.status as LeaveStatus,
    requestedBy: t.requestedBy, requestedAt: t.requestedAt.toISOString(), decidedBy: t.decidedBy, decidedAt: t.decidedAt?.toISOString() ?? null, note: t.note,
    own: t.status === 'approved' && t.decidedById === t.requestedById,
    mayDecide, needsOther: mayDecide && t.requestedById === ctx.userId && !ownAllowed(c, t),
    mayCancel: (waits && asks(c, t.siteId)) || (t.status === 'approved' && decides(c, t.siteId)),
  };
}
const forLog = (t: Full) => ({ employee: t.employee.number, name: t.employee.name, site: t.site.name, leave: t.kind.code, from: iso(t.fromDate), to: iso(t.toDate), days: Number(t.days), reason: t.reason });

export interface LeaveQuery { siteId?: string; q?: string; status?: LeaveStatus | 'all'; category?: EmployeeCategory; employeeId?: string; from?: string; to?: string; page?: number; pageSize?: number }
export async function listLeave(tx: Tx, ctx: AuthCtx, q: LeaveQuery): Promise<LeavePage> {
  const c = await look(tx, ctx);
  assertCan(c.access, 'leave', 'view');
  const page = Math.max(1, q.page ?? 1), pageSize = q.pageSize ?? PAGE_SIZE;
  if (q.from) checkDate(q.from, 'the first day');
  if (q.to) checkDate(q.to, 'the last day');
  const siteIds = c.access.sites.map((s) => s.id).filter((id) => sees(c, id) && (!q.siteId || id === q.siteId));
  const where: Prisma.LeaveRequestWhereInput = { AND: [
    { siteId: { in: siteIds } }, ...(q.status && q.status !== 'all' ? [{ status: q.status }] : []), ...(q.category ? [{ category: q.category }] : []),
    ...(q.employeeId ? [{ employeeId: q.employeeId }] : []), ...(q.from ? [{ toDate: { gte: toDate(q.from) } }] : []), ...(q.to ? [{ fromDate: { lte: toDate(q.to) } }] : []), ...named(q.q),
  ] };
  const total = await tx.leaveRequest.count({ where });
  const rows = await tx.leaveRequest.findMany({ where, include: WITH, orderBy: [{ fromDate: 'desc' }, { requestedAt: 'desc' }, { id: 'asc' }], skip: (page - 1) * pageSize, take: pageSize });
  return { page, pageSize, total, rows: rows.map((t) => row(t, c, ctx)) };
}

// ---- Asking, deciding, cancelling ----

/** Held until this is saved: two leaves of one person cannot be asked for or approved at the same moment. */
export const lockPerson = (tx: Tx, id: string) => tx.$queryRaw`SELECT id FROM employees WHERE id = ${id}::uuid FOR UPDATE`;
const keysOf = (e: Person, p: Planned): SheetKey[] => p.counted.map((d) => ({ siteId: p.days.find((x) => x.date === d)!.siteId, date: d, category: e.category as EmployeeCategory }));

/** Writes the leave on the register. Returns the days written, with what they replaced. */
async function write(tx: Tx, ctx: AuthCtx, c: View, t: Full, e: Person): Promise<LeaveDate[]> {
  const p = await plan(tx, c, e, t.kind, iso(t.fromDate), iso(t.toDate), t.id);
  if (p.problem) throw new AppError(409, 'changed', p.problem);
  await lockSheets(tx, ctx, keysOf(e, p));
  const target = (d: string) => (t.kind.meaning === 'unpaid_leave' || p.paid.includes(d) ? t.kind : p.unpaidStatus!);
  const over = String(ruleFor(c.rules, 'leave.overMarks', p.who, c.today).value.how);
  const say = (d: string) => formatDate(d, String(c.settings.dateFormat ?? 'DD/MM/YYYY'));
  const clash = p.counted.filter((d) => { const m = p.marks.get(d); return m && m.statusId !== target(d).id; });
  if (over === 'correct' && clash.length) {
    throw inUse(`${e.name} is already marked on ${clash.slice(0, 5).map(say).join(', ')}${clash.length > 5 ? ` and ${clash.length - 5} more days` : ''}. Correct ${clash.length === 1 ? 'that day' : 'those days'} on the register first, or refuse this leave.`);
  }
  const standard = (d: string, who: RuleWho) => Number(ruleFor(c.rules, 'hours.standard', who, d).value.hours);
  const out: LeaveDate[] = [];
  for (const d of p.counted) {
    const s = target(d), m = p.marks.get(d), siteId = p.days.find((x) => x.date === d)!.siteId, who = whoOn(e, d)!;
    const data = { statusId: s.id, hours: usualHours(s.meaning as StatusMeaning, standard(d, who)), overtime: 0, remarks: null, ...UNDECIDED, leaveId: t.id };
    if (m) {
      await tx.attendanceEntry.update({ where: { id: m.id }, data });
      await tx.attendanceDay.update({ where: { id: m.dayId }, data: { version: { increment: 1 } } });
    } else {
      const date = toDate(d);
      const day = await tx.attendanceDay.findFirst({ where: { siteId, date, category: e.category } })
        ?? await tx.attendanceDay.create({ data: { tenantId: ctx.tenantId!, siteId, date, category: e.category } });
      await tx.attendanceEntry.create({ data: { ...data, tenantId: ctx.tenantId!, dayId: day.id, date, employeeId: e.id } });
      await tx.attendanceDay.update({ where: { id: day.id }, data: { version: { increment: 1 } } });
    }
    out.push({ date: d, code: s.code, paid: s.meaning === 'paid_leave', was: m && m.statusId !== s.id ? { statusId: m.statusId, code: m.code, hours: m.hours, overtime: m.overtime, remarks: m.remarks } : null });
  }
  await tx.leaveRequest.update({ where: { id: t.id }, data: { dates: out as never, days: out.length, unpaidDays: t.kind.meaning === 'paid_leave' ? p.unpaid.length : 0 } });
  await followUpCorrections(tx, ctx, [t.employeeId]);
  return out;
}
const replaced = (dates: LeaveDate[]) => dates.filter((d) => d.was).map((d) => `${d.date}: ${[d.was!.code, d.was!.hours ? `${d.was!.hours} h` : '', d.was!.overtime ? `overtime ${d.was!.overtime} h` : ''].filter(Boolean).join(', ')}`);

export interface NewLeave extends LeaveInput { reason: string }
/** Asks for leave, or approves it at once where the rules and the person's rights allow that. */
export async function askLeave(tx: Tx, ctx: AuthCtx, i: NewLeave): Promise<LeaveRow> {
  const c = await look(tx, ctx);
  assertCan(c.access, 'leave', 'view');
  checkDate(i.from, 'the first day'); checkDate(i.to, 'the last day');
  await lockPerson(tx, i.employeeId);
  const { e, status, siteId } = await asked(tx, c, i);
  if (!asks(c, siteId)) throw forbidden('You can only look at leave here. Ask your administrator to give you Add in Leave.');
  const p = await plan(tx, c, e, status, i.from, i.to);
  if (p.problem) throw badRequest(p.problem);
  const needs = ruleFor(c.rules, 'leave.approval', p.who, i.from).value.yes === true;
  const site = (await tx.site.findUnique({ where: { id: siteId } }))!;
  const now = !needs || (decides(c, siteId) && ownAllowed(c, { category: e.category, site }));
  const t = await tx.leaveRequest.create({ data: {
    tenantId: ctx.tenantId!, employeeId: e.id, siteId, category: e.category, statusId: status.id, fromDate: toDate(i.from), toDate: toDate(i.to),
    days: p.counted.length, unpaidDays: p.unpaid.length && status.meaning === 'paid_leave' ? p.unpaid.length : 0, reason: i.reason, status: now ? 'approved' : 'pending',
    requestedBy: ctx.name, requestedById: ctx.userId!, ...(now ? { decidedBy: ctx.name, decidedById: ctx.userId, decidedAt: new Date() } : {}),
  }, include: WITH });
  const dates = now ? await write(tx, ctx, c, t, e) : [];
  await audit(tx, ctx, {
    action: now ? 'approve' : 'create', entity: 'leave', recordId: t.id, siteId,
    after: { ...forLog(t), days: p.counted.length, ...(p.unpaid.length && status.meaning === 'paid_leave' ? { unpaidDays: p.unpaid.length } : {}), ...(!now ? {} : needs ? { ownRequest: true } : { approval: 'not needed' }), ...(replaced(dates).length ? { replaced: replaced(dates) } : {}) },
  });
  return row((await tx.leaveRequest.findUnique({ where: { id: t.id }, include: WITH }))!, c, ctx);
}

async function leaveFor(tx: Tx, c: View, id: string): Promise<Full> {
  await tx.$queryRaw`SELECT id FROM leave_requests WHERE id = ${id}::uuid FOR UPDATE`;
  const t = await tx.leaveRequest.findUnique({ where: { id }, include: WITH });
  if (!t || !sees(c, t.siteId)) throw notFound('Leave');
  return t;
}
const CLOSED = (t: Full) => inUse(`The leave of ${t.employee.name} was already decided. Reload the page.`);

/** Approves or refuses requests, all or none. */
export async function decideLeave(tx: Tx, ctx: AuthCtx, i: { ids: string[]; approve: boolean; note?: string | null }): Promise<LeaveRow[]> {
  const c = await look(tx, ctx);
  assertCan(c.access, 'leave', 'view');
  const ids = [...new Set(i.ids)].sort(), out: LeaveRow[] = [];
  const people = [...new Set((await tx.leaveRequest.findMany({ where: { id: { in: ids } }, select: { employeeId: true } })).map((x) => x.employeeId))].sort();
  for (const id of people) await lockPerson(tx, id);
  for (const id of ids) {
    const t = await leaveFor(tx, c, id);
    if (!decides(c, t.siteId)) throw forbidden('You need the right Approve leave at this site.');
    if (t.status !== 'pending') throw CLOSED(t);
    const own = t.requestedById === ctx.userId;
    let dates: LeaveDate[] = [];
    if (i.approve) {
      if (own && !ownAllowed(c, t)) throw forbidden(`You asked for the leave of ${t.employee.name} yourself. Someone else must approve it.`);
      dates = await write(tx, ctx, c, t, (await person(tx, t.employeeId))!);
    }
    const saved = await tx.leaveRequest.update({ where: { id }, data: { status: i.approve ? 'approved' : 'refused', decidedBy: ctx.name, decidedById: ctx.userId, decidedAt: new Date(), note: i.note ?? null }, include: WITH });
    await audit(tx, ctx, {
      action: i.approve ? 'approve' : 'refuse', entity: 'leave', recordId: id, siteId: t.siteId,
      after: { ...forLog(saved), note: saved.note, ...(own && i.approve ? { ownRequest: true } : {}), ...(replaced(dates).length ? { replaced: replaced(dates) } : {}) },
    });
    out.push(row(saved, c, ctx));
  }
  return out;
}

/** Withdraws a request nobody has decided, or cancels approved leave: its marks come off the register and what they replaced comes back. */
export async function cancelLeave(tx: Tx, ctx: AuthCtx, id: string, reason?: string | null): Promise<LeaveRow> {
  const c = await look(tx, ctx);
  assertCan(c.access, 'leave', 'view');
  const t = await leaveFor(tx, c, id);
  if (t.status === 'pending') assertCan(c.access, 'leave', 'edit', t.siteId);
  else if (t.status === 'approved') { if (!decides(c, t.siteId)) throw forbidden('You need the right Approve leave at this site.'); }
  else throw CLOSED(t);
  const dates = t.dates as unknown as LeaveDate[];
  const restored: string[] = [], removed: string[] = [];
  if (t.status === 'approved') {
    const entries = await tx.attendanceEntry.findMany({ where: { leaveId: t.id }, include: { day: true } });
    await lockSheets(tx, ctx, entries.map((x) => ({ siteId: x.day.siteId, date: iso(x.date), category: x.day.category as EmployeeCategory })));
    for (const x of entries) {
      const was = dates.find((d) => d.date === iso(x.date))?.was;
      if (was) {
        await tx.attendanceEntry.update({ where: { id: x.id }, data: { statusId: was.statusId, hours: was.hours, overtime: was.overtime, remarks: was.remarks, leaveId: null, ...UNDECIDED, ...(was.overtime && x.day.status === 'submitted' ? { overtimeStatus: 'pending' } : {}) } });
        restored.push(`${iso(x.date)}: ${was.code}`);
      } else {
        await tx.attendanceEntry.delete({ where: { id: x.id } });
        removed.push(iso(x.date));
      }
      // A draft that only held this leave is no sheet at all.
      if (x.day.status === 'draft' && !(await tx.attendanceEntry.count({ where: { dayId: x.dayId } }))) await tx.attendanceDay.delete({ where: { id: x.dayId } });
      else await tx.attendanceDay.update({ where: { id: x.dayId }, data: { version: { increment: 1 } } });
    }
  }
  await followUpCorrections(tx, ctx, [t.employeeId]);
  const saved = await tx.leaveRequest.update({ where: { id }, data: { status: 'cancelled', decidedBy: ctx.name, decidedById: ctx.userId, decidedAt: new Date(), ...(reason ? { note: reason } : {}) }, include: WITH });
  await audit(tx, ctx, {
    action: 'cancel', entity: 'leave', recordId: id, siteId: t.siteId, before: { status: t.status },
    after: { ...forLog(t), status: 'cancelled', ...(reason ? { reason } : {}), ...(restored.length ? { restored } : {}), ...(removed.length ? { removed } : {}) },
  });
  return row(saved, c, ctx);
}

// ---- Balances and HR's changes to them ----

export interface BalanceQuery { month: string; siteId?: string; category?: EmployeeCategory; q?: string; page?: number; pageSize?: number }
/** Everybody employed in the month, at a site the reader may see, with their paid leave. */
export async function listBalances(tx: Tx, ctx: AuthCtx, q: BalanceQuery): Promise<BalancePage> {
  const c = await look(tx, ctx);
  assertCan(c.access, 'leave', 'view');
  const page = Math.max(1, q.page ?? 1), pageSize = q.pageSize ?? PAGE_SIZE;
  const start = toDate(`${q.month}-01`), end = toDate(monthEnd(q.month));
  const text = q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' as const } }, { number: { contains: q.q, mode: 'insensitive' as const } }] } : {};
  const all = await tx.employee.findMany({
    where: { joiningDate: { lte: end }, OR: [{ leavingDate: null }, { leavingDate: { gte: start } }], ...(q.category ? { category: q.category } : {}), ...text },
    include: WITH_SITES, orderBy: [{ number: 'asc' }, { id: 'asc' }],
  }) as Person[];
  // Where somebody worked at the end of the month, or on their last day.
  const placed = all.flatMap((e) => {
    if (!e.assignments.length) return [];
    const on = e.leavingDate && iso(e.leavingDate) < monthEnd(q.month) ? iso(e.leavingDate) : monthEnd(q.month);
    const a = homeOf(e.assignments, on);
    return sees(c, a.siteId) && (!q.siteId || a.siteId === q.siteId) ? [{ e, site: a.site }] : [];
  });
  const shown = placed.slice((page - 1) * pageSize, page * pageSize);
  const facts = await factsOf(tx, shown.map((x) => x.e.id), q.month);
  const waiting = await tx.leaveRequest.groupBy({
    by: ['employeeId'], _sum: { days: true, unpaidDays: true },
    where: { employeeId: { in: shown.map((x) => x.e.id) }, status: 'pending', fromDate: { gte: start, lte: end }, kind: { meaning: 'paid_leave' } },
  });
  const rows: BalanceRow[] = shown.map(({ e, site }) => {
    const m = leaveMonths(monthsOf(c, e, facts.get(e.id)!, q.month)).at(-1);
    const w = waiting.find((x) => x.employeeId === e.id);
    return {
      id: e.id, employee: { id: e.id, number: e.number, name: e.name, category: e.category as EmployeeCategory }, site: { id: site.id, name: site.name }, month: q.month,
      carried: m?.carried ?? 0, allowance: m?.allowance ?? 0, change: m?.change ?? 0, used: m?.used ?? 0, left: m?.left ?? 0, opening: m?.opening ?? false,
      waiting: w ? Number(w._sum.days ?? 0) - Number(w._sum.unpaidDays ?? 0) : 0,
    };
  });
  return { page, pageSize, total: placed.length, month: q.month, rows };
}

/** A person's months up to `month`, for their record. */
export async function personBalance(tx: Tx, ctx: AuthCtx, employeeId: string, month: string) {
  const c = await look(tx, ctx);
  assertCan(c.access, 'leave', 'view');
  const e = await person(tx, employeeId);
  if (!e || !e.assignments.length || !sees(c, homeOf(e.assignments, c.today).siteId)) throw notFound('Employee');
  const f = (await factsOf(tx, [e.id], month)).get(e.id)!;
  return {
    months: leaveMonths(monthsOf(c, e, f, month)),
    adjustments: f.adjustments.map((a): AdjustmentRow => ({ id: a.id, month: monthOf(iso(a.month)), kind: a.kind as AdjustmentKind, days: Number(a.days), reason: a.reason, madeBy: a.madeBy, madeAt: a.madeAt.toISOString() })),
    mayAdjust: can(c.access, 'leave', 'change', homeOf(e.assignments, c.today).siteId),
  };
}

export interface NewAdjustment { employeeId: string; month: string; kind: AdjustmentKind; days: number; reason: string }
/** HR sets the balance at the start of a month, or adds or takes days. Needs "Change" in Leave at the person's site. */
export async function addAdjustment(tx: Tx, ctx: AuthCtx, i: NewAdjustment): Promise<AdjustmentRow> {
  const c = await look(tx, ctx);
  assertCan(c.access, 'leave', 'view');
  const e = await person(tx, i.employeeId);
  const siteId = e?.assignments.length ? homeOf(e.assignments, c.today).siteId : null;
  if (!e || !siteId || !sees(c, siteId)) throw notFound('Employee');
  if (!can(c.access, 'leave', 'change', siteId)) throw forbidden('You need Change in Leave to change a balance.');
  if (i.kind === 'change' && !i.days) throw badRequest('Enter the days to add, or with a minus sign to take away.');
  if (i.month < monthOf(iso(e.joiningDate))) throw badRequest(`${e.name} joined in ${monthName(monthOf(iso(e.joiningDate)))}.`);
  const a = await tx.leaveAdjustment.create({ data: { tenantId: ctx.tenantId!, employeeId: e.id, month: toDate(`${i.month}-01`), kind: i.kind, days: i.days, reason: i.reason, madeBy: ctx.name, madeById: ctx.userId! } });
  await audit(tx, ctx, { action: 'create', entity: 'leave.balance', recordId: a.id, siteId, after: { employee: e.number, name: e.name, month: i.month, kind: i.kind, days: i.days, reason: i.reason } });
  return { id: a.id, month: i.month, kind: i.kind, days: i.days, reason: i.reason, madeBy: a.madeBy, madeAt: a.madeAt.toISOString() };
}

// ---- The leave register ----

const MAX_REGISTER_DAYS = 400;
/** Checks a register period: both days, in order, at most a little over a year. */
export function checkPeriod(from: string, to: string) {
  checkDate(from, 'the first day'); checkDate(to, 'the last day');
  if (to < from) throw badRequest('The last day is before the first day.');
  if (daysFrom(from, to) > MAX_REGISTER_DAYS) throw badRequest('Pick at most one year.');
}

/**
 * Per person: the days of each kind of leave on the register between `from` and `to`, at the sites the reader may see (the site of
 * each day), and the paid leave left at the end of the last month. Everybody with a day of leave in the period is listed.
 */
export async function leaveRegister(tx: Tx, ctx: AuthCtx, q: RegisterQuery): Promise<LeaveRegisterPage> {
  const c = await look(tx, ctx);
  assertCan(c.access, 'leave', 'view');
  checkPeriod(q.from, q.to);
  const siteIds = await inProject(tx, c.access.sites.map((s) => s.id).filter((id) => sees(c, id) && (!q.siteId || id === q.siteId)), q.projectId);
  const kinds = (await tx.attendanceStatus.findMany({ where: { meaning: { in: ['paid_leave', 'unpaid_leave'] } }, orderBy: [{ sort: 'asc' }, { code: 'asc' }] }));
  const lines = siteIds.length ? await tx.$queryRaw<{ employee_id: string; code: string; days: number; last: Date; site_id: string }[]>`
    SELECT e.employee_id, s.code, count(*)::int AS days, max(e.date) AS last,
           (array_agg(d.site_id ORDER BY e.date DESC))[1] AS site_id
    FROM attendance_entries e JOIN attendance_days d ON d.id = e.day_id JOIN attendance_statuses s ON s.id = e.status_id
    WHERE e.date BETWEEN ${q.from}::date AND ${q.to}::date AND d.site_id = ANY(${siteIds}::uuid[])
      AND s.meaning IN ('paid_leave', 'unpaid_leave') ${q.category ? Prisma.sql`AND d.category = ${q.category}` : Prisma.empty}
      ${q.employeeId ? Prisma.sql`AND e.employee_id = ${q.employeeId}::uuid` : Prisma.empty}
    GROUP BY e.employee_id, s.code` : [];
  const ids = [...new Set(lines.map((l) => l.employee_id))];
  const text = q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' as const } }, { number: { contains: q.q, mode: 'insensitive' as const } }] } : {};
  const people = await tx.employee.findMany({ where: { id: { in: ids }, ...text }, include: WITH_SITES, orderBy: [{ number: 'asc' }, { id: 'asc' }] }) as Person[];
  const month = monthOf(q.to), facts = await factsOf(tx, people.map((e) => e.id), month);
  const sites = new Map((await tx.site.findMany({ where: { id: { in: [...new Set(lines.map((l) => l.site_id))] } }, select: { id: true, name: true } })).map((s) => [s.id, s]));
  const paidCodes = new Set(kinds.filter((k) => k.meaning === 'paid_leave').map((k) => k.code));
  const rows: LeaveRegisterRow[] = people.map((e) => {
    const mine = lines.filter((l) => l.employee_id === e.id);
    const last = mine.reduce((a, b) => (b.last > a.last ? b : a));
    const days = Object.fromEntries(mine.map((l) => [l.code, l.days]));
    const paid = mine.filter((l) => paidCodes.has(l.code)).reduce((s, l) => s + l.days, 0), unpaid = mine.reduce((s, l) => s + l.days, 0) - paid;
    return {
      id: e.id, employee: { id: e.id, number: e.number, name: e.name, category: e.category as EmployeeCategory }, site: sites.get(last.site_id) ?? { id: last.site_id, name: '' },
      days, paid, unpaid, left: leaveMonths(monthsOf(c, e, facts.get(e.id)!, month)).at(-1)?.left ?? 0,
    };
  });
  const totals = { days: {} as Record<string, number>, paid: 0, unpaid: 0 };
  for (const r of rows) { for (const [k, n] of Object.entries(r.days)) totals.days[k] = (totals.days[k] ?? 0) + n; totals.paid += r.paid; totals.unpaid += r.unpaid; }
  return { from: q.from, to: q.to, kinds: kinds.filter((k) => k.isActive || totals.days[k.code]).map((k) => ({ code: k.code, name: k.name, paid: k.meaning === 'paid_leave' })), rows, totals };
}
