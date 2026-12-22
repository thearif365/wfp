import type { AttendanceDay, AttendanceEntry, AttendanceStatus } from '@prisma/client';
import {
  can, dayKind, entryProblem, formatDate, hasRight, lockTime, nowIn, ruleFor, sheetDeadline, usualHours,
  type EmployeeCategory, type EntryLimits, type EntryProblem, type OvertimeStatus, type RuleWho, type Sheet, type SheetApproval, type SheetClosed, type SheetPerson, type SheetSite, type StatusMeaning,
} from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { assertCan } from '../../services/access';
import { audit } from '../../services/audit';
import { loadRules } from '../../services/rules';
import { AppError, badRequest, forbidden, inUse, notFound } from '../../utils/errors';
import { loadHolidays } from '../calendar/holidays.service';
import { checkDate, context, iso, toDate, type Context } from '../employees/employees.service';
import { usedDay } from '../payroll/locks';
import { heldBy, leaveShortened, NOT_HELD, ON_LEAVE, type Held } from './leave-lines';
import { sheetAccepted, sheetReopened, sheetSubmitted } from './notices';

/**
 * The daily register: one sheet per site, date, and labor or staff.
 *  - On it are the people ASSIGNED TO THE SITE ON THAT DATE, whoever is there today. One entry per person and date in the company.
 *  - Entering needs "Add" in Attendance at the site. The rules on the deadline and on locking decide until when, so the right
 *    "Back-dating" is not asked here.
 *  - A submitted sheet is frozen from `lockedAt` on. Only people with "Approve attendance" can approve a sheet or open it again.
 *  - The log keeps every mark of a sheet each time it is submitted or opened again.
 *  - After that one person's line is changed by a correction (corrections.service.ts), which leaves the sheet locked.
 * A sheet an approved payroll has used is not opened again (payroll/locks.ts): a correction changes one line, and the difference goes into the next payroll.
 */
export interface SheetKey { siteId: string; date: string; category: EmployeeCategory }
export interface EntryInput { employeeId: string; /** null = not marked. */ statusId: string | null; hours?: number; overtime?: number; remarks?: string | null }
export interface SheetInput extends SheetKey { version: number; entries: EntryInput[]; submit: boolean }

export type Mark = AttendanceEntry & { status: AttendanceStatus };
type Day = AttendanceDay & { entries: Mark[] };

export const sees = (c: Context, siteId: string) => can(c.access, 'attendance', 'view', siteId);
export const enters = (c: Context, siteId: string) => can(c.access, 'attendance', 'edit', siteId);
export const approves = (c: Context, siteId: string) => sees(c, siteId) && hasRight(c.access, 'attendance.approve', siteId);

/** The sites whose register this person may open. `all`: also those switched off, to look back. */
export async function registerSites(tx: Tx, ctx: AuthCtx, all = false): Promise<{ today: string; sites: SheetSite[] }> {
  const c = await context(tx, ctx);
  assertCan(c.access, 'attendance', 'view');
  const sites = await tx.site.findMany({ where: all ? {} : { isActive: true }, include: { project: true }, orderBy: [{ kind: 'desc' }, { code: 'asc' }] });
  return {
    today: c.today,
    sites: sites.filter((s) => sees(c, s.id)).map((s) => ({ id: s.id, code: s.code, name: s.name, project: s.project && { id: s.project.id, name: s.project.name }, isActive: s.isActive, mayEnter: enters(c, s.id) })),
  };
}

/** Everything about one sheet: who is on it, what the rules say for each of them, and what may be done. */
export async function open(tx: Tx, ctx: AuthCtx, k: SheetKey) {
  const c = await context(tx, ctx);
  assertCan(c.access, 'attendance', 'view');
  checkDate(k.date, 'the sheet');
  const site = sees(c, k.siteId) ? await tx.site.findUnique({ where: { id: k.siteId }, include: { project: true } }) : null;
  if (!site) throw notFound('Site');
  const date = toDate(k.date);
  const day: Day | null = await tx.attendanceDay.findFirst({ where: { siteId: k.siteId, date, category: k.category }, include: { entries: { include: { status: true } } } });
  const employees = await tx.employee.findMany({
    where: { category: k.category, assignments: { some: { siteId: k.siteId, fromDate: { lte: date }, OR: [{ toDate: null }, { toDate: { gte: date } }] } } },
    include: { designation: true, pay: { orderBy: { fromDate: 'asc' } } }, orderBy: [{ number: 'asc' }, { id: 'asc' }],
  });
  const rules = await loadRules(tx), holidays = await loadHolidays(tx);
  const here: RuleWho = { category: k.category, siteId: k.siteId, projectId: site.projectId };
  const rule = (key: string, who: RuleWho = here, on = k.date) => ruleFor(rules, key, who, on).value;

  const corrections = day ? await tx.attendanceCorrection.findMany({ where: { siteId: k.siteId, date, category: k.category, status: { in: ['pending', 'approved'] } }, select: { employeeId: true, status: true } }) : [];
  const correctionOf = (id: string) => { const all = corrections.filter((x) => x.employeeId === id).map((x) => x.status); return all.includes('pending') ? 'pending' as const : all.length ? 'approved' as const : undefined; };

  const mayApprove = approves(c, k.siteId);
  /** "Approving your own work" is read for today, like every rule about deciding. */
  const ownAllowed = rule('own.sheets', here, c.today).yes === true;
  const showWage = k.category === 'labor' && rule('attendance.showWage').yes === true && hasRight(c.access, 'wages.view', k.siteId);
  const limits = (employeeId: string): EntryLimits => {
    const who = { ...here, employeeId }, most = rule('overtime.most', who);
    return { standard: Number(rule('hours.standard', who).hours), half: rule('attendance.halfDay', who).allowed === true, overtime: rule('overtime.paid', who).yes ? (most.limited ? Number(most.hours) : 24) : 0 };
  };
  // A day of approved leave or medical leave: the rule says whether the timekeeper may change it. Whoever may change that kind of leave always may.
  const leaveFixed = (employeeId: string, medical: boolean) => rule('leave.fixed', { ...here, employeeId }).yes === true && !can(c.access, medical ? 'medical' : 'leave', 'change', k.siteId);
  const people: SheetPerson[] = employees.map((e) => {
    const pay = e.pay.filter((p) => iso(p.fromDate) <= k.date).at(-1) ?? e.pay[0];
    const m = day?.entries.find((x) => x.employeeId === e.id);
    return {
      id: e.id, number: e.number, name: e.name, designation: e.designation.name,
      ...(showWage ? { wage: pay ? Number(pay.amount) : null } : {}),
      day: dayKind(rules, holidays, { ...here, employeeId: e.id }, k.date), limits: limits(e.id),
      entry: m ? { statusId: m.statusId, hours: Number(m.hours), overtime: Number(m.overtime), overtimeStatus: m.overtimeStatus as OvertimeStatus, ...(m.overtimeNote ? { overtimeNote: m.overtimeNote } : {}), remarks: m.remarks } : null,
      ...(correctionOf(e.id) ? { correction: correctionOf(e.id) } : {}),
      ...(m?.leaveId ? { leave: { fixed: leaveFixed(e.id, false) } } : m?.medicalId ? { leave: { fixed: leaveFixed(e.id, true), medical: true } } : {}),
    };
  });

  const now = new Date(), deadline = sheetDeadline(rule('attendance.deadline'), k.date);
  const pastDeadline = nowIn(String(c.settings.timezone), now) > deadline;
  const lateRule = String(rule('attendance.late').how) as Sheet['lateRule'];
  const frozen = !!day?.lockedAt && day.lockedAt <= now;
  // Once submitted in time, or opened again by HR, the deadline has done its work.
  const tooLate = pastDeadline && lateRule === 'refused' && !mayApprove && day?.status !== 'submitted' && !day?.reopenedAt;
  const closed: SheetClosed | null = !enters(c, k.siteId) ? 'view' : k.date > c.today ? 'future' : frozen ? 'frozen' : !site.isActive ? 'siteOff' : tooLate ? 'late' : !people.length ? 'nobody' : null;
  // Whoever may approve a correction corrects at once, unless the rule wants somebody else.
  const correct: Sheet['correct'] = !frozen || !enters(c, k.siteId) ? 'no' : rule('attendance.correctionApproval').yes !== true || (mayApprove && rule('own.corrections', here, c.today).yes === true) ? 'now' : 'ask';
  return { correct, userId: ctx.userId, c, k, site, day, people, rule, rules: { lock: rule('attendance.lock'), approveOvertime: (id: string) => rule('overtime.approval', { ...here, employeeId: id }).yes === true, rounding: rule('overtime.rounding') }, mayApprove, ownAllowed, showWage, deadline, pastDeadline, lateRule, frozen, closed, now };
}
export type Open = Awaited<ReturnType<typeof open>>;

async function show(tx: Tx, o: Open): Promise<Sheet> {
  const d = o.day;
  const used = new Set(d?.entries.map((e) => e.statusId));
  const statuses = (await tx.attendanceStatus.findMany({ orderBy: [{ sort: 'asc' }, { name: 'asc' }] })).filter((s) => used.has(s.id) || fits(s, o.k.category));
  const waiting = d?.approval === 'waiting';
  return {
    id: d?.id ?? null, version: d?.version ?? 0, today: o.c.today, date: o.k.date, category: o.k.category,
    site: { id: o.site.id, code: o.site.code, name: o.site.name, project: o.site.project?.name ?? null },
    state: !d ? 'new' : d.status === 'draft' ? 'draft' : o.frozen ? 'frozen' : 'submitted', approval: (d?.approval ?? 'none') as SheetApproval, late: d?.late ?? false, closed: o.closed,
    submittedBy: d?.submittedBy ?? null, submittedAt: d?.submittedAt?.toISOString() ?? null, approvedBy: d?.approvedBy ?? null, lockedAt: d?.lockedAt?.toISOString() ?? null, reopened: !!d?.reopenedAt,
    deadline: o.deadline, pastDeadline: o.pastDeadline, lateRule: o.lateRule, lockRule: o.rules.lock, rounding: o.rules.rounding,
    mayApprove: waiting && o.mayApprove, needsOther: waiting && o.mayApprove && d.submittedById === o.userId && !o.ownAllowed, mayReopen: d?.status === 'submitted' && o.mayApprove, showWage: o.showWage, correct: o.correct,
    statuses: statuses.map((s) => ({ id: s.id, code: s.code, name: s.name, nameUr: s.nameUr, meaning: s.meaning as StatusMeaning })), people: o.people,
  };
}
export const fits = (s: AttendanceStatus, category: EmployeeCategory) => s.isActive && (s.category === 'both' || s.category === category);

export async function getSheet(tx: Tx, ctx: AuthCtx, k: SheetKey) { return show(tx, await open(tx, ctx, k)); }

// ---- Entering ----

export const CLOSED: Record<SheetClosed, string> = {
  view: 'You can only look at attendance here. Ask your administrator to give you Add.',
  future: 'Attendance can be entered for today and earlier days only.',
  frozen: 'This sheet is locked. Ask HR to open it again.',
  siteOff: 'This site is switched off.',
  late: 'The time to submit this day has passed. Ask HR to enter it.',
  nobody: 'Nobody worked at this site on that date.',
};
const PROBLEMS: Record<EntryProblem, (l: EntryLimits) => string> = {
  noHalf: () => 'a half day is not allowed here.',
  notAtWork: () => 'someone who was not at work has no hours and no overtime.',
  noHours: () => 'enter the hours worked.',
  tooManyHours: (l) => `a full day is ${l.standard} hours. Enter more than that as overtime.`,
  noOvertime: () => 'overtime is not paid, so it cannot be entered.',
  tooMuchOvertime: (l) => `at most ${l.overtime} hours of overtime can be entered for one day.`,
  longDay: () => 'a day has only 24 hours.',
};

/** One save at a time on a sheet, so nobody overwrites what somebody else has just saved. */
export const lockSheet = (tx: Tx, ctx: AuthCtx, k: SheetKey) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`sheet ${ctx.tenantId} ${k.siteId} ${k.date} ${k.category}`}, 0))`;
/** What the log keeps of a sheet: one line per person. */
export const marks = (people: SheetPerson[], entries: Mark[]) => people.flatMap((p) => {
  const m = entries.find((e) => e.employeeId === p.id);
  return m ? [[p.number, p.name, m.status.code, Number(m.hours) ? `${Number(m.hours)} h` : '', Number(m.overtime) ? `overtime ${Number(m.overtime)} h` : '', m.remarks ?? ''].filter(Boolean).join(', ')] : [];
});
const forLog = (o: Open) => ({ site: o.site.name, date: o.k.date, category: o.k.category });

/** Is this mark allowed for this person on this date? Returns it with the usual hours filled in, or refuses it with their name. */
export function checkMark(o: Open, p: SheetPerson, statuses: Map<string, AttendanceStatus>, e: Omit<EntryInput, 'employeeId'>, before?: string | null) {
  const s = statuses.get(e.statusId ?? '');
  if (!s || (!fits(s, o.k.category) && before !== s.id)) throw badRequest(`${p.name}: pick a status from the list.`);
  const meaning = s.meaning as StatusMeaning;
  const hours = e.hours ?? usualHours(meaning, p.limits.standard), overtime = e.overtime ?? 0;
  const wrong = entryProblem(meaning, hours, overtime, p.limits);
  if (wrong) throw badRequest(`${p.name}: ${PROBLEMS[wrong](p.limits)}`);
  return { statusId: s.id, hours, overtime, remarks: e.remarks?.trim() || null };
}
const differs = (b: AttendanceEntry, w: { statusId: string; hours: number; overtime: number; remarks: string | null }) =>
  b.statusId !== w.statusId || Number(b.hours) !== w.hours || Number(b.overtime) !== w.overtime || b.remarks !== w.remarks;
/** Nobody has decided about the overtime. */
export const UNDECIDED = { overtimeStatus: 'none', overtimeBy: null, overtimeAt: null, overtimeNote: null, overtimeAskedById: null };

/** Saves marks as a draft, or submits the sheet. People left out of `entries` keep what they had. */
export async function saveSheet(tx: Tx, ctx: AuthCtx, i: SheetInput): Promise<Sheet> {
  const k: SheetKey = { siteId: i.siteId, date: i.date, category: i.category };
  await lockSheet(tx, ctx, k);
  // Held until this is saved: a transfer or a last day saved at the same moment waits, then sees these marks.
  const ids = [...new Set(i.entries.map((e) => e.employeeId))];
  if (ids.length !== i.entries.length) throw badRequest('Someone is on the sheet twice. Reload the page.');
  if (ids.length) await tx.$queryRaw`SELECT id FROM employees WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR SHARE`;
  const o = await open(tx, ctx, k);
  if (o.closed) throw o.closed === 'view' ? forbidden(CLOSED.view) : badRequest(CLOSED[o.closed]);
  if (i.version !== (o.day?.version ?? 0)) throw new AppError(409, 'changed', 'Someone else has changed this sheet. Reload the page, then enter your changes again.');
  const submit = i.submit || o.day?.status === 'submitted';

  const statuses = new Map((await tx.attendanceStatus.findMany()).map((s) => [s.id, s]));
  const old = new Map((o.day?.entries ?? []).map((e) => [e.employeeId, e]));
  const wanted = new Map<string, ReturnType<typeof checkMark> & { employeeId: string } & Partial<typeof UNDECIDED> & { leaveId?: null; medicalId?: null }>();
  const removed: string[] = [], shortened: Held[] = [];
  for (const e of i.entries) {
    const p = o.people.find((x) => x.id === e.employeeId), before = old.get(e.employeeId);
    if (!p) throw badRequest('Someone on this sheet did not work at this site on that date. Reload the page.');
    const leave = heldBy(before, k.date);
    if (!e.statusId) {
      if (leave && p.leave?.fixed) throw badRequest(ON_LEAVE(p.name, p.leave.medical));
      if (leave) shortened.push(leave);
      if (before) removed.push(before.id);
      old.delete(e.employeeId); continue;
    }
    const m = checkMark(o, p, statuses, e, before?.statusId);
    if (leave && differs(before!, m)) {
      if (p.leave?.fixed) throw badRequest(ON_LEAVE(p.name, p.leave.medical));
      shortened.push(leave);
    }
    // A decision about the overtime stands only for the hours it was made for.
    wanted.set(p.id, { employeeId: p.id, ...m, ...(m.overtime && before && Number(before.overtime) === m.overtime ? {} : UNDECIDED), ...(leave && differs(before!, m) ? NOT_HELD : {}) });
  }
  const missing = o.people.filter((p) => !wanted.has(p.id) && !old.has(p.id)).length;
  if (submit && missing) throw badRequest(missing === 1 ? '1 person is not marked yet.' : `${missing} people are not marked yet.`);
  if (!o.day && !wanted.size) return show(tx, o);

  const { day: d, now } = o, tenantId = ctx.tenantId!, date = toDate(k.date);
  const first = submit && d?.status !== 'submitted';
  const late = first ? d?.late || (o.pastDeadline && !d?.reopenedAt) : !!d?.late;
  const needs = first && (o.rules.lock.when === 'approval' || (late && !d?.reopenedAt && o.lateRule === 'hr'));
  // Whoever may approve it has done so by submitting it, unless the rule wants somebody else.
  const approved = needs && o.mayApprove && o.ownAllowed;
  const step = first ? {
    status: 'submitted', submittedBy: ctx.name, submittedById: ctx.userId, submittedAt: now, late,
    approval: !needs ? 'none' : approved ? 'approved' : 'waiting', ...(approved ? { approvedBy: ctx.name, approvedById: ctx.userId, approvedAt: now } : {}),
    lockedAt: needs && !approved ? null : lockTime(o.rules.lock, now, approved ? now : null),
  } : {};
  const day = d ? await tx.attendanceDay.update({ where: { id: d.id }, data: { ...step, version: { increment: 1 } } })
    : await tx.attendanceDay.create({ data: { tenantId, siteId: k.siteId, date, category: k.category, ...step } });

  if (removed.length) await tx.attendanceEntry.deleteMany({ where: { id: { in: removed } } });
  const fresh = [];
  for (const [id, w] of wanted) {
    const b = old.get(id);
    if (!b) fresh.push({ ...w, tenantId, dayId: day.id, date });
    else if (differs(b, w)) await tx.attendanceEntry.update({ where: { id: b.id }, data: w });
  }
  if (fresh.length) await tx.attendanceEntry.createMany({ data: fresh });
  if (shortened.length) await leaveShortened(tx, ctx, shortened, 'changed on the register');
  if (submit) {
    // Overtime without a decision now waits for HR, or counts at once where the rule asks for no approval.
    for (const e of await tx.attendanceEntry.findMany({ where: { dayId: day.id, overtime: { gt: 0 }, overtimeStatus: 'none' } })) {
      await tx.attendanceEntry.update({ where: { id: e.id }, data: { overtimeStatus: o.rules.approveOvertime(e.employeeId) ? 'pending' : 'approved' } });
    }
  }
  const after = await open(tx, ctx, k);
  // A draft from which the last mark was taken is no sheet at all.
  if (!submit && !after.day!.entries.length) { await tx.attendanceDay.delete({ where: { id: day.id } }); return show(tx, { ...after, day: null }); }
  if (submit) {
    await audit(tx, ctx, {
      action: first ? 'submit' : 'update', entity: 'attendance', recordId: day.id, siteId: k.siteId, ...(first ? {} : { before: { ...forLog(o), marks: marks(o.people, d!.entries) } }),
      after: { ...forLog(o), ...(first ? { late, approval: day.approval, ...(approved ? { ownRequest: true } : {}) } : {}), marks: marks(after.people, after.day!.entries) },
    });
    if (first) await sheetSubmitted(tx, ctx, k, o.site.name, { late, waiting: day.approval === 'waiting', how: o.c.settings.notifySubmitted });
  }
  return show(tx, after);
}

// ---- HR: approving a sheet, and opening it again ----

async function sheetFor(tx: Tx, ctx: AuthCtx, id: string) {
  const c = await context(tx, ctx);
  const d = await tx.attendanceDay.findUnique({ where: { id } });
  if (!d || !sees(c, d.siteId)) throw notFound('Sheet');
  if (!approves(c, d.siteId)) throw forbidden('You need the right Approve attendance at this site.');
  const k: SheetKey = { siteId: d.siteId, date: iso(d.date), category: d.category as EmployeeCategory };
  await lockSheet(tx, ctx, k);
  const o = await open(tx, ctx, k);
  if (!o.day) throw notFound('Sheet');
  return { k, o, day: o.day };
}

/** `version`: the sheet as the person approving has seen it. */
export async function approveSheet(tx: Tx, ctx: AuthCtx, id: string, version: number): Promise<Sheet> {
  const { k, o, day } = await sheetFor(tx, ctx, id);
  if (day.approval !== 'waiting') throw badRequest('This sheet does not wait for approval. Reload the page.');
  if (day.version !== version) throw new AppError(409, 'changed', 'Someone has changed this sheet since you opened it. Reload the page and look again.');
  const own = day.submittedById === ctx.userId;
  if (own && !o.ownAllowed) throw forbidden('You submitted this sheet yourself. Someone else must approve it.');
  await tx.attendanceDay.update({ where: { id }, data: { approval: 'approved', approvedBy: ctx.name, approvedById: ctx.userId, approvedAt: o.now, lockedAt: lockTime(o.rules.lock, day.submittedAt!, o.now), version: { increment: 1 } } });
  await audit(tx, ctx, { action: 'approve', entity: 'attendance', recordId: id, siteId: k.siteId, after: { ...forLog(o), submittedBy: day.submittedBy, late: day.late, ...(own ? { ownRequest: true } : {}) } });
  // Only a late sheet is news for the timekeeper: a sheet that waits because every sheet must be approved is the usual way.
  if (day.late) await sheetAccepted(tx, ctx, k, o.site.name, day.submittedById);
  return getSheet(tx, ctx, k);
}

/** Back to a draft, which the timekeeper can change and must submit again. */
export async function reopenSheet(tx: Tx, ctx: AuthCtx, id: string, reason: string): Promise<Sheet> {
  const { k, o, day } = await sheetFor(tx, ctx, id);
  if (day.status !== 'submitted') throw badRequest('This sheet is open already. Reload the page.');
  const used = await usedDay(tx, { from: k.date, to: k.date, siteId: k.siteId, category: k.category });
  if (used) throw inUse(`Payroll ${used.number} has paid this day. It cannot be opened again: ask for a correction of the person instead; the difference goes into the next payroll.`);
  await tx.attendanceDay.update({ where: { id }, data: {
    status: 'draft', submittedBy: null, submittedById: null, submittedAt: null, approval: 'none', approvedBy: null, approvedById: null, approvedAt: null, lockedAt: null, reopenedAt: o.now, version: { increment: 1 },
  } });
  // What was asked for can now be entered on the sheet itself.
  const asked = { siteId: k.siteId, date: toDate(k.date), category: k.category, status: 'pending' };
  const dropped = await tx.attendanceCorrection.findMany({ where: asked, include: { employee: true } });
  await tx.attendanceCorrection.updateMany({ where: asked, data: { status: 'cancelled', decidedBy: ctx.name, decidedById: ctx.userId, decidedAt: o.now, note: 'The sheet was opened again' } });
  await audit(tx, ctx, { action: 'reopen', entity: 'attendance', recordId: id, siteId: k.siteId, before: { ...forLog(o), submittedBy: day.submittedBy, marks: marks(o.people, day.entries) }, after: { ...forLog(o), reason, ...(dropped.length ? { requestsClosed: dropped.map((x) => `${x.employee.number}, ${x.employee.name}`) } : {}) } });
  await sheetReopened(tx, ctx, k, o.site.name, day.submittedById, reason, o.c.today);
  return getSheet(tx, ctx, k);
}

// ---- For the employees' pages ----

/**
 * After a change of where somebody worked and when (a transfer, its undoing, a last day, a corrected joining date): every day they are
 * marked must still belong to the site it was entered at. Otherwise the change is refused. Call it after saving the change.
 */
export async function keepAttendance(tx: Tx, employeeId: string, name: string, dateFormat: string) {
  const lost = await tx.$queryRaw<{ date: Date }[]>`
    SELECT t.date FROM attendance_entries t JOIN attendance_days d ON d.id = t.day_id
    WHERE t.employee_id = ${employeeId}::uuid AND NOT EXISTS (
      SELECT 1 FROM assignments a WHERE a.employee_id = t.employee_id AND a.site_id = d.site_id AND a.from_date <= t.date AND (a.to_date IS NULL OR a.to_date >= t.date)
    ) ORDER BY t.date`;
  if (!lost.length) return;
  const day = (d: Date) => formatDate(iso(d), dateFormat), first = day(lost[0]!.date), last = day(lost.at(-1)!.date);
  throw new AppError(409, 'attendance', `The attendance of ${name} is already entered for ${lost.length === 1 ? first : `${lost.length} days from ${first} to ${last}`}, and this change would leave it without a site. Pick another date, or take those marks off the register first.`);
}
