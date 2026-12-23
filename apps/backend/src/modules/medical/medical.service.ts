import type { AttendanceStatus, Employee, EmployeeFile, MedicalLeave, Prisma, Site } from '@prisma/client';
import {
  addDays, can, certificateNeeded, DOCUMENT_MAX_MB, countedDates, dayKind, daysFrom, formatDate, hasRight, medicalYearEnd, medicalYearStart, planMedicalPay, ruleFor, tooLong, usualHours,
  type EmployeeCategory, type MedicalDate, type MedicalPage, type MedicalPreview, type MedicalRegisterPage, type MedicalRegisterRow, type MedicalRow, type MedicalStatus, type RegisterQuery, type RuleWho, type StatusMeaning,
} from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { assertCan, inProject } from '../../services/access';
import { audit } from '../../services/audit';
import { fileType, saveFile } from '../../services/files';
import { members, notify, settle } from '../../services/notify';
import { AppError, badRequest, forbidden, inUse, notFound } from '../../utils/errors';
import { lockSheets, named } from '../attendance/corrections.service';
import { UNDECIDED, type SheetKey } from '../attendance/register.service';
import { checkDate, homeOf, iso, toDate } from '../employees/employees.service';
import { checkPeriod, fits, lockPerson, look, person, placeOn, whoOn, type Person, type View } from '../leave/leave.service';
import { followUpCorrections } from '../payroll/follow-up';

/**
 * Medical leave (REQUIREMENTS 9): its own workflow, apart from ordinary leave.
 *  - Reporting needs "Add" in Medical Leave at the person's site on the first day: the timekeeper does it from the phone, with a photo
 *    of the certificate, or HR records it. The people who may approve it there are told (medical.reported).
 *  - HR comments (the reporter is told), approves or refuses. Deciding needs "Approve medical leave"; a timekeeper never has it.
 *    medical.approval says whether somebody must approve; whoever may approve has done so by reporting, unless own.medical says no.
 *  - medical.certificate: when one is needed it must be added before approval. medical.longest: longer ones are refused.
 *  - Approved, it writes the medical leave mark for every day that counts (leave.holidays), on the sheet of that day's site, locked
 *    sheets too, replacing what was there (the old marks are kept, and come back when it is cancelled).
 *  - medical.pay (with medical.year) says which days are paid; medical.usesLeave whether a day also takes a day of ordinary paid
 *    leave, which the leave balance then counts.
 * Payroll reads the marks and dates[].paid (the part paid of a day, medical.pay "in part", comes from the rule); a day changed after a
 * finalized payroll paid it becomes a one-off amount in the next one.
 */
const PAGE_SIZE = 50;
const MAX_DAYS = 366;
const WITH = { employee: true, site: true, certificate: true } as const;
type Full = MedicalLeave & { employee: Employee; site: Site; certificate: EmployeeFile | null };
const CERT_MAX_MB = DOCUMENT_MAX_MB;

const sees = (c: View, siteId: string) => can(c.access, 'medical', 'view', siteId);
const reports = (c: View, siteId: string) => can(c.access, 'medical', 'edit', siteId);
const decides = (c: View, siteId: string) => sees(c, siteId) && hasRight(c.access, 'medical.approve', siteId);
const sayDate = (c: View, d: string) => formatDate(d, String(c.settings.dateFormat ?? 'DD/MM/YYYY'));
const dayWords = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

interface Planned {
  who: RuleWho & { siteId: string };
  days: { date: string; counted: boolean; holiday: string | null; siteId: string; paid: boolean; usesLeave: boolean }[];
  counted: string[];
  problem: string | null;
  certificateNeeded: boolean;
  marks: Map<string, { id: string; statusId: string; code: string; hours: number; overtime: number; remarks: string | null; leaveId: string | null; medicalId: string | null; dayId: string }>;
  status: AttendanceStatus | null;
}

/** Works out a medical leave. `ignore` = this one itself, when it is decided. Problems are said in plain words, never thrown. */
async function plan(tx: Tx, c: View, e: Person, from: string, to: string, ignore?: string): Promise<Planned> {
  const say = (d: string) => sayDate(c, d);
  const out: Planned = { who: whoOn(e, from) as Planned['who'], days: [], counted: [], problem: null, certificateNeeded: false, marks: new Map(), status: null };
  const no = (problem: string) => ({ ...out, problem });
  if (to < from) return no('The last day is before the first day.');
  if (daysFrom(from, to) >= MAX_DAYS) return no(`One medical leave can be at most ${MAX_DAYS} days. Report two.`);
  if (from < iso(e.joiningDate)) return no(`${e.name} joined on ${say(iso(e.joiningDate))}.`);
  if (e.leavingDate && to > iso(e.leavingDate)) return no(`The last day of work of ${e.name} is ${say(iso(e.leavingDate))}.`);
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const who = whoOn(e, d);
    if (!who) return no(`${e.name} does not work at any site on ${say(d)}.`);
    const k = dayKind(c.rules, c.holidays, who, d);
    out.days.push({ date: d, counted: false, holiday: k.kind === 'work' ? null : k.kind === 'public' ? k.holiday : 'Weekly holiday', siteId: who.siteId, paid: false, usesLeave: false });
  }
  const rule = (key: string, d: string) => ruleFor(c.rules, key, whoOn(e, d)!, d).value;
  const most = tooLong(rule('medical.longest', from), from, to);
  if (most !== null) return no(`One medical leave can be at most ${dayWords(most)} in a row. Report the rest separately when it is known.`);
  out.certificateNeeded = certificateNeeded(rule('medical.certificate', from), from, to);
  out.counted = countedDates(out.days.map((d) => ({ date: d.date, holiday: !!d.holiday, how: String(rule('leave.holidays', d.date).how) })));
  for (const d of out.days) d.counted = out.counted.includes(d.date);

  const span = { fromDate: { lte: toDate(to) }, toDate: { gte: toDate(from) } };
  const other = await tx.medicalLeave.findFirst({ where: { employeeId: e.id, status: { in: ['pending', 'approved'] }, ...span, ...(ignore ? { id: { not: ignore } } : {}) } });
  if (other) return no(`${e.name} already has medical leave ${other.status === 'pending' ? 'reported ' : ''}from ${say(iso(other.fromDate))} to ${say(iso(other.toDate))}.`);
  const leave = await tx.leaveRequest.findFirst({ where: { employeeId: e.id, status: { in: ['pending', 'approved'] }, ...span } });
  if (leave) return no(`${e.name} has leave ${leave.status === 'pending' ? 'asked for ' : ''}from ${say(iso(leave.fromDate))} to ${say(iso(leave.toDate))}. HR must cancel that leave first.`);
  if (!out.counted.length) return no('These are all holidays: there is no day of medical leave to count.');
  out.status = (await tx.attendanceStatus.findMany({ where: { meaning: 'medical' }, orderBy: [{ sort: 'asc' }, { code: 'asc' }] })).find((s) => fits(s, e.category)) ?? null;
  if (!out.status) return no('There is no attendance status for medical leave. Ask HR to add one under Attendance statuses.');

  const entries = await tx.attendanceEntry.findMany({ where: { employeeId: e.id, date: { in: out.counted.map(toDate) } }, include: { status: true } });
  for (const x of entries) out.marks.set(iso(x.date), { id: x.id, statusId: x.statusId, code: x.status.code, hours: Number(x.hours), overtime: Number(x.overtime), remarks: x.remarks, leaveId: x.leaveId, medicalId: x.medicalId, dayId: x.dayId });

  // Which days are paid: other approved medical leave of the person already took some of the days of the year or month.
  const fiscal = Number(c.settings.fiscalYearStartMonth) || 1, joining = iso(e.joiningDate);
  const year = (d: string) => { const how = String(rule('medical.year', d).how), start = medicalYearStart(how, d, fiscal, joining); return { from: start, to: medicalYearEnd(how, start, joining) }; };
  const ins = out.counted.map((d) => ({ date: d, pay: rule('medical.pay', d), usesLeave: String(rule('medical.usesLeave', d).how), year: year(d) }));
  const earliest = ins.reduce((m, d) => (d.year.from < m ? d.year.from : m), `${from.slice(0, 7)}-01`);
  const before = (await tx.medicalLeave.findMany({ where: { employeeId: e.id, status: 'approved', toDate: { gte: toDate(earliest) }, ...(ignore ? { id: { not: ignore } } : {}) }, select: { dates: true } }))
    .flatMap((m) => (m.dates as unknown as MedicalDate[]).filter((d) => d.paid).map((d) => d.date));
  const pay = planMedicalPay(ins, (a, b) => before.filter((d) => d >= a && d <= b).length);
  for (const p of pay) { const d = out.days.find((x) => x.date === p.date)!; d.paid = p.paid; d.usesLeave = p.usesLeave; }
  return out;
}

export interface MedicalInput { employeeId: string; from: string; to: string }

/** The person, checked: somebody the reader may not see is not found. */
async function asked(tx: Tx, c: View, i: MedicalInput) {
  const e = await person(tx, i.employeeId);
  const site = e && (placeOn(e, i.from) ?? (e.assignments.length ? homeOf(e.assignments, i.from) : null));
  if (!e || !site || !sees(c, site.siteId)) throw notFound('Employee');
  return { e, siteId: site.siteId };
}

/** What a medical leave would be, for the form. */
export async function previewMedical(tx: Tx, ctx: AuthCtx, i: MedicalInput): Promise<MedicalPreview> {
  const c = await look(tx, ctx);
  assertCan(c.access, 'medical', 'edit');
  checkDate(i.from, 'the first day'); checkDate(i.to, 'the last day');
  const { e } = await asked(tx, c, i);
  const p = await plan(tx, c, e, i.from, i.to);
  const counted = p.days.filter((d) => d.counted);
  return {
    days: p.days.map((d) => ({ date: d.date, counted: d.counted, holiday: d.holiday, paid: d.paid, usesLeave: d.usesLeave, mark: p.marks.get(d.date)?.code ?? null })),
    counted: counted.length, paid: counted.filter((d) => d.paid).length, usesLeave: counted.filter((d) => d.usesLeave).length,
    certificateNeeded: p.certificateNeeded, problem: p.problem, replaces: p.problem ? 0 : [...p.marks.values()].filter((m) => m.statusId !== p.status?.id).length,
  };
}

// ---- Rows ----

const placeOf = (t: Pick<MedicalLeave, 'category'> & { site: Pick<Site, 'id' | 'projectId'> }): RuleWho => ({ category: t.category as EmployeeCategory, siteId: t.site.id, projectId: t.site.projectId });
const ownAllowed = (c: View, t: Pick<MedicalLeave, 'category'> & { site: Pick<Site, 'id' | 'projectId'> }) => ruleFor(c.rules, 'own.medical', placeOf(t), c.today).value.yes === true;
const needsCertificate = (c: View, t: Full) => certificateNeeded(ruleFor(c.rules, 'medical.certificate', { ...placeOf(t), employeeId: t.employeeId }, iso(t.fromDate)).value, iso(t.fromDate), iso(t.toDate));

function row(t: Full, c: View, ctx: AuthCtx): MedicalRow {
  const waits = t.status === 'pending', mayDecide = waits && decides(c, t.siteId);
  return {
    id: t.id, category: t.category as EmployeeCategory, employee: { id: t.employeeId, number: t.employee.number, name: t.employee.name }, site: { id: t.siteId, name: t.site.name },
    from: iso(t.fromDate), to: iso(t.toDate), days: Number(t.days), paidDays: Number(t.paidDays), dates: t.dates as unknown as MedicalDate[], note: t.note, state: t.status as MedicalStatus,
    reportedBy: t.reportedBy, reportedAt: t.reportedAt.toISOString(), fromPhone: t.fromPhone,
    certificate: t.certificate ? { name: t.certificate.name, mime: t.certificate.mime, size: t.certificate.size, addedBy: t.certificate.addedBy, addedAt: t.certificate.createdAt.toISOString() } : null,
    certificateNeeded: needsCertificate(c, t),
    comment: t.comment, commentBy: t.commentBy, decidedBy: t.decidedBy, decidedAt: t.decidedAt?.toISOString() ?? null,
    own: t.status === 'approved' && t.decidedById === t.reportedById,
    mayDecide, needsOther: mayDecide && t.reportedById === ctx.userId && !ownAllowed(c, t),
    mayCancel: (waits && reports(c, t.siteId)) || (t.status === 'approved' && decides(c, t.siteId)),
    mayComment: decides(c, t.siteId) && (waits || t.status === 'approved'),
    mayAttach: reports(c, t.siteId) && (waits || t.status === 'approved'),
  };
}
const forLog = (t: Full) => ({ employee: t.employee.number, name: t.employee.name, site: t.site.name, from: iso(t.fromDate), to: iso(t.toDate), days: Number(t.days), note: t.note });

export interface MedicalQuery { siteId?: string; q?: string; status?: MedicalStatus | 'all'; category?: EmployeeCategory; employeeId?: string; from?: string; to?: string; mine?: boolean; page?: number; pageSize?: number }
export async function listMedical(tx: Tx, ctx: AuthCtx, q: MedicalQuery): Promise<MedicalPage> {
  const c = await look(tx, ctx);
  assertCan(c.access, 'medical', 'view');
  const page = Math.max(1, q.page ?? 1), pageSize = q.pageSize ?? PAGE_SIZE;
  if (q.from) checkDate(q.from, 'the first day');
  if (q.to) checkDate(q.to, 'the last day');
  const siteIds = c.access.sites.map((s) => s.id).filter((id) => sees(c, id) && (!q.siteId || id === q.siteId));
  const where: Prisma.MedicalLeaveWhereInput = { AND: [
    { siteId: { in: siteIds } }, ...(q.status && q.status !== 'all' ? [{ status: q.status }] : []), ...(q.category ? [{ category: q.category }] : []),
    ...(q.employeeId ? [{ employeeId: q.employeeId }] : []), ...(q.mine ? [{ reportedById: ctx.userId! }] : []),
    ...(q.from ? [{ toDate: { gte: toDate(q.from) } }] : []), ...(q.to ? [{ fromDate: { lte: toDate(q.to) } }] : []), ...named(q.q),
  ] };
  const total = await tx.medicalLeave.count({ where });
  const rows = await tx.medicalLeave.findMany({ where, include: WITH, orderBy: [{ fromDate: 'desc' }, { reportedAt: 'desc' }, { id: 'asc' }], skip: (page - 1) * pageSize, take: pageSize });
  return { page, pageSize, total, rows: rows.map((t) => row(t, c, ctx)) };
}

async function medicalFor(tx: Tx, c: View, id: string): Promise<Full> {
  await tx.$queryRaw`SELECT id FROM medical_leaves WHERE id = ${id}::uuid FOR UPDATE`;
  const t = await tx.medicalLeave.findUnique({ where: { id }, include: WITH });
  if (!t || !sees(c, t.siteId)) throw notFound('Medical leave');
  return t;
}
const again = async (tx: Tx, c: View, ctx: AuthCtx, id: string) => row((await tx.medicalLeave.findUnique({ where: { id }, include: WITH }))!, c, ctx);
const CLOSED = (t: Full) => inUse(`The medical leave of ${t.employee.name} was already decided. Reload the page.`);
const LINK = (t: Pick<MedicalLeave, 'id' | 'status'>) => `/medical-leave?status=${t.status}&open=${t.id}`;
const about = (t: Full) => ({ employee: t.employee.name, site: t.site.name, date: iso(t.fromDate), to: iso(t.toDate), category: t.category as EmployeeCategory });

// ---- Writing it on the register ----

const keysOf = (e: Person, p: Planned): SheetKey[] => p.counted.map((d) => ({ siteId: p.days.find((x) => x.date === d)!.siteId, date: d, category: e.category as EmployeeCategory }));

/** Writes the medical leave on the register. Returns the days written, with what they replaced. */
async function write(tx: Tx, ctx: AuthCtx, c: View, t: Full): Promise<MedicalDate[]> {
  const e = (await person(tx, t.employeeId))!;
  const p = await plan(tx, c, e, iso(t.fromDate), iso(t.toDate), t.id);
  if (p.problem) throw new AppError(409, 'changed', p.problem);
  await lockSheets(tx, ctx, keysOf(e, p));
  const s = p.status!, out: MedicalDate[] = [];
  const standard = (d: string, who: RuleWho) => Number(ruleFor(c.rules, 'hours.standard', who, d).value.hours);
  for (const d of p.counted) {
    const m = p.marks.get(d), x = p.days.find((y) => y.date === d)!, who = whoOn(e, d)!;
    const data = { statusId: s.id, hours: usualHours(s.meaning as StatusMeaning, standard(d, who)), overtime: 0, remarks: null, ...UNDECIDED, leaveId: null, medicalId: t.id };
    if (m) {
      await tx.attendanceEntry.update({ where: { id: m.id }, data });
      await tx.attendanceDay.update({ where: { id: m.dayId }, data: { version: { increment: 1 } } });
    } else {
      const date = toDate(d);
      const day = await tx.attendanceDay.findFirst({ where: { siteId: x.siteId, date, category: e.category } })
        ?? await tx.attendanceDay.create({ data: { tenantId: ctx.tenantId!, siteId: x.siteId, date, category: e.category } });
      await tx.attendanceEntry.create({ data: { ...data, tenantId: ctx.tenantId!, dayId: day.id, date, employeeId: e.id } });
      await tx.attendanceDay.update({ where: { id: day.id }, data: { version: { increment: 1 } } });
    }
    out.push({ date: d, code: s.code, paid: x.paid, usesLeave: x.usesLeave, was: m && m.statusId !== s.id ? { statusId: m.statusId, code: m.code, hours: m.hours, overtime: m.overtime, remarks: m.remarks } : null });
  }
  await tx.medicalLeave.update({ where: { id: t.id }, data: { dates: out as never, days: out.length, paidDays: out.filter((d) => d.paid).length } });
  await followUpCorrections(tx, ctx, [t.employeeId]);
  return out;
}
const replaced = (dates: MedicalDate[]) => dates.filter((d) => d.was).map((d) => `${d.date}: ${[d.was!.code, d.was!.hours ? `${d.was!.hours} h` : '', d.was!.overtime ? `overtime ${d.was!.overtime} h` : ''].filter(Boolean).join(', ')}`);
const CERT_FIRST = (t: Full) => badRequest(`A medical certificate is needed for the medical leave of ${t.employee.name}. Add it first, or refuse the medical leave.`);

/** Approves it where nobody else has to: no approval needed, or the reporter may approve and approve their own, and the certificate is there when needed. */
async function settleAtOnce(tx: Tx, ctx: AuthCtx, c: View, t: Full, how: 'report' | 'certificate') {
  if (t.status !== 'pending' || (needsCertificate(c, t) && !t.certificateId)) return false;
  const needs = ruleFor(c.rules, 'medical.approval', { ...placeOf(t), employeeId: t.employeeId }, iso(t.fromDate)).value.yes === true;
  const may = decides(c, t.siteId) && (t.reportedById !== ctx.userId || ownAllowed(c, t));
  if (needs && !may) return false;
  const dates = await write(tx, ctx, c, t);
  await tx.medicalLeave.update({ where: { id: t.id }, data: { status: 'approved', decidedBy: ctx.name, decidedById: ctx.userId, decidedAt: new Date() } });
  await audit(tx, ctx, {
    action: 'approve', entity: 'medical', recordId: t.id, siteId: t.siteId,
    after: { ...forLog(t), ...(needs ? { ownRequest: true } : { approval: 'not needed' }), ...(how === 'certificate' ? { when: 'certificate added' } : {}), ...(replaced(dates).length ? { replaced: replaced(dates) } : {}) },
  });
  return true;
}

// ---- Reporting, commenting, deciding, cancelling ----

export interface NewMedical extends MedicalInput { note: string; fromPhone?: boolean }
/** Reports medical leave. HR is told; it is approved at once where the rules and the reporter's rights allow it. */
export async function reportMedical(tx: Tx, ctx: AuthCtx, i: NewMedical): Promise<MedicalRow> {
  const c = await look(tx, ctx);
  assertCan(c.access, 'medical', 'view');
  checkDate(i.from, 'the first day'); checkDate(i.to, 'the last day');
  await lockPerson(tx, i.employeeId);
  const { e, siteId } = await asked(tx, c, i);
  if (!reports(c, siteId)) throw forbidden('You can only look at medical leave here. Ask your administrator to give you Add in Medical Leave.');
  const p = await plan(tx, c, e, i.from, i.to);
  if (p.problem) throw badRequest(p.problem);
  const counted = p.days.filter((d) => d.counted);
  const t = await tx.medicalLeave.create({ data: {
    tenantId: ctx.tenantId!, employeeId: e.id, siteId, category: e.category, fromDate: toDate(i.from), toDate: toDate(i.to),
    days: counted.length, paidDays: counted.filter((d) => d.paid).length, note: i.note, status: 'pending', fromPhone: !!i.fromPhone,
    reportedBy: ctx.name, reportedById: ctx.userId!,
  }, include: WITH });
  await audit(tx, ctx, { action: 'create', entity: 'medical', recordId: t.id, siteId, after: { ...forLog(t), ...(i.fromPhone ? { fromPhone: true } : {}) } });
  const now = await settleAtOnce(tx, ctx, c, t, 'report');
  const saved = await again(tx, c, ctx, t.id);
  // HR hears of every report, also of one that needed no approval.
  const all = await members(tx, ctx.tenantId!);
  const hr = all.filter((m) => can(m.access, 'medical', 'view', siteId) && hasRight(m.access, 'medical.approve', siteId));
  await notify(tx, ctx.tenantId!, hr, { kind: 'medical.reported', siteId, link: LINK({ id: t.id, status: now ? 'approved' : 'pending' }), key: `medical:${t.id}`, data: { ...about(t), by: ctx.name, waiting: !now, note: i.note } }, ctx.userId);
  return saved;
}

async function tellReporter(tx: Tx, ctx: AuthCtx, t: Full, data: { approved?: boolean; comment?: boolean; note: string | null }) {
  const all = await members(tx, ctx.tenantId!);
  await notify(tx, ctx.tenantId!, all.filter((m) => m.id === t.reportedById), { kind: 'medical.decided', siteId: t.siteId, link: LINK(t), data: { ...about(t), by: ctx.name, ...data } }, ctx.userId);
}

/** HR's comment: the reporter sees it on their list and is told. */
export async function commentMedical(tx: Tx, ctx: AuthCtx, id: string, comment: string): Promise<MedicalRow> {
  const c = await look(tx, ctx);
  assertCan(c.access, 'medical', 'view');
  const t = await medicalFor(tx, c, id);
  if (!decides(c, t.siteId)) throw forbidden('You need the right Approve medical leave at this site.');
  if (t.status !== 'pending' && t.status !== 'approved') throw CLOSED(t);
  await tx.medicalLeave.update({ where: { id }, data: { comment, commentBy: ctx.name } });
  await audit(tx, ctx, { action: 'update', entity: 'medical', recordId: id, siteId: t.siteId, before: { comment: t.comment }, after: { ...forLog(t), comment } });
  await tellReporter(tx, ctx, t, { comment: true, note: comment });
  return again(tx, c, ctx, id);
}

/** Approves or refuses, all or none. A comment given is kept on each. */
export async function decideMedical(tx: Tx, ctx: AuthCtx, i: { ids: string[]; approve: boolean; comment?: string | null }): Promise<MedicalRow[]> {
  const c = await look(tx, ctx);
  assertCan(c.access, 'medical', 'view');
  const ids = [...new Set(i.ids)].sort(), out: MedicalRow[] = [];
  const people = [...new Set((await tx.medicalLeave.findMany({ where: { id: { in: ids } }, select: { employeeId: true } })).map((x) => x.employeeId))].sort();
  for (const id of people) await lockPerson(tx, id);
  for (const id of ids) {
    const t = await medicalFor(tx, c, id);
    if (!decides(c, t.siteId)) throw forbidden('You need the right Approve medical leave at this site.');
    if (t.status !== 'pending') throw CLOSED(t);
    const own = t.reportedById === ctx.userId;
    let dates: MedicalDate[] = [];
    if (i.approve) {
      if (own && !ownAllowed(c, t)) throw forbidden(`You reported the medical leave of ${t.employee.name} yourself. Someone else must approve it.`);
      if (needsCertificate(c, t) && !t.certificateId) throw CERT_FIRST(t);
      dates = await write(tx, ctx, c, t);
    }
    const saved = await tx.medicalLeave.update({
      where: { id }, data: { status: i.approve ? 'approved' : 'refused', decidedBy: ctx.name, decidedById: ctx.userId, decidedAt: new Date(), ...(i.comment ? { comment: i.comment, commentBy: ctx.name } : {}) }, include: WITH,
    });
    await audit(tx, ctx, {
      action: i.approve ? 'approve' : 'refuse', entity: 'medical', recordId: id, siteId: t.siteId,
      after: { ...forLog(saved), ...(i.comment ? { comment: i.comment } : {}), ...(own && i.approve ? { ownRequest: true } : {}), ...(replaced(dates).length ? { replaced: replaced(dates) } : {}) },
    });
    await settle(tx, `medical:${id}`);
    await tellReporter(tx, ctx, saved, { approved: i.approve, note: i.comment ?? null });
    out.push(row(saved, c, ctx));
  }
  return out;
}

/** Withdraws a report nobody has decided, or cancels approved medical leave: its marks come off the register and what they replaced comes back. */
export async function cancelMedical(tx: Tx, ctx: AuthCtx, id: string, reason?: string | null): Promise<MedicalRow> {
  const c = await look(tx, ctx);
  assertCan(c.access, 'medical', 'view');
  const t = await medicalFor(tx, c, id);
  if (t.status === 'pending') { if (!reports(c, t.siteId)) throw forbidden('You need Add in Medical Leave at this site.'); }
  else if (t.status === 'approved') { if (!decides(c, t.siteId)) throw forbidden('You need the right Approve medical leave at this site.'); }
  else throw CLOSED(t);
  const dates = t.dates as unknown as MedicalDate[];
  const restored: string[] = [], removed: string[] = [];
  if (t.status === 'approved') {
    const entries = await tx.attendanceEntry.findMany({ where: { medicalId: t.id }, include: { day: true } });
    await lockSheets(tx, ctx, entries.map((x) => ({ siteId: x.day.siteId, date: iso(x.date), category: x.day.category as EmployeeCategory })));
    for (const x of entries) {
      const was = dates.find((d) => d.date === iso(x.date))?.was;
      if (was) {
        await tx.attendanceEntry.update({ where: { id: x.id }, data: { statusId: was.statusId, hours: was.hours, overtime: was.overtime, remarks: was.remarks, medicalId: null, ...UNDECIDED, ...(was.overtime && x.day.status === 'submitted' ? { overtimeStatus: 'pending' } : {}) } });
        restored.push(`${iso(x.date)}: ${was.code}`);
      } else {
        await tx.attendanceEntry.delete({ where: { id: x.id } });
        removed.push(iso(x.date));
      }
      if (x.day.status === 'draft' && !(await tx.attendanceEntry.count({ where: { dayId: x.dayId } }))) await tx.attendanceDay.delete({ where: { id: x.dayId } });
      else await tx.attendanceDay.update({ where: { id: x.dayId }, data: { version: { increment: 1 } } });
    }
  }
  await followUpCorrections(tx, ctx, [t.employeeId]);
  await tx.medicalLeave.update({ where: { id }, data: { status: 'cancelled', decidedBy: ctx.name, decidedById: ctx.userId, decidedAt: new Date(), ...(reason ? { comment: reason, commentBy: ctx.name } : {}) } });
  await audit(tx, ctx, {
    action: 'cancel', entity: 'medical', recordId: id, siteId: t.siteId, before: { status: t.status },
    after: { ...forLog(t), status: 'cancelled', ...(reason ? { reason } : {}), ...(restored.length ? { restored } : {}), ...(removed.length ? { removed } : {}) },
  });
  await settle(tx, `medical:${id}`);
  return again(tx, c, ctx, id);
}

// ---- The certificate ----

/** Adds or replaces the certificate (a photo or a PDF). Where nobody else has to approve, the medical leave is then approved. */
export async function attachCertificate(tx: Tx, ctx: AuthCtx, id: string, bytes: Buffer, name: string): Promise<MedicalRow> {
  const c = await look(tx, ctx);
  assertCan(c.access, 'medical', 'view');
  const t = await medicalFor(tx, c, id);
  if (!reports(c, t.siteId)) throw forbidden('You need Add in Medical Leave at this site.');
  if (t.status !== 'pending' && t.status !== 'approved') throw CLOSED(t);
  const mime = fileType(bytes);
  if (!mime) throw badRequest('The certificate must be a photo (JPG, PNG or WebP) or a PDF.');
  if (bytes.length > CERT_MAX_MB * 1024 * 1024) throw badRequest(`The certificate is too big. At most ${CERT_MAX_MB} MB: take the photo again with a smaller size.`);
  const file = await tx.employeeFile.create({ data: {
    tenantId: ctx.tenantId!, employeeId: t.employeeId, kind: 'certificate', name: (name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim() || 'certificate').slice(0, 120), mime, addedBy: ctx.name,
    ...(await saveFile(ctx.tenantId!, bytes)),
  } });
  await tx.medicalLeave.update({ where: { id }, data: { certificateId: file.id } });
  if (t.certificateId) await tx.employeeFile.delete({ where: { id: t.certificateId } });
  await audit(tx, ctx, { action: 'update', entity: 'medical', recordId: id, siteId: t.siteId, before: { certificate: t.certificateId ? 'set' : 'none' }, after: { ...forLog(t), certificate: t.certificateId ? 'changed' : 'added' } });
  await settleAtOnce(tx, ctx, c, { ...t, certificateId: file.id }, 'certificate');
  return again(tx, c, ctx, id);
}

/** The certificate, for whoever may see the medical leave. */
export async function certificateFile(tx: Tx, ctx: AuthCtx, id: string) {
  const c = await look(tx, ctx);
  assertCan(c.access, 'medical', 'view');
  const t = await tx.medicalLeave.findUnique({ where: { id }, include: { certificate: true } });
  if (!t || !sees(c, t.siteId)) throw notFound('Medical leave');
  if (!t.certificate) throw notFound('Certificate');
  return t.certificate;
}

// ---- The medical leave register ----

/**
 * Per person: approved medical leave days between `from` and `to` (paid, unpaid, using ordinary leave), and what still waits or lacks
 * its certificate, for medical leave of the sites the reader may see (the site of its first day).
 */
export async function medicalRegister(tx: Tx, ctx: AuthCtx, q: RegisterQuery): Promise<MedicalRegisterPage> {
  const c = await look(tx, ctx);
  assertCan(c.access, 'medical', 'view');
  checkPeriod(q.from, q.to);
  const siteIds = await inProject(tx, c.access.sites.map((s) => s.id).filter((id) => sees(c, id) && (!q.siteId || id === q.siteId)), q.projectId);
  const all = await tx.medicalLeave.findMany({
    where: { AND: [{ siteId: { in: siteIds } }, { status: { in: ['approved', 'pending'] } }, { fromDate: { lte: toDate(q.to) } }, { toDate: { gte: toDate(q.from) } },
      ...(q.category ? [{ category: q.category }] : []), ...(q.employeeId ? [{ employeeId: q.employeeId }] : []), ...named(q.q)] },
    include: WITH, orderBy: [{ fromDate: 'asc' }, { id: 'asc' }],
  });
  const byPerson = new Map<string, Full[]>();
  for (const t of all) byPerson.set(t.employeeId, [...(byPerson.get(t.employeeId) ?? []), t]);
  const rows: MedicalRegisterRow[] = [...byPerson.values()].map((list) => {
    const e = list[0]!.employee, last = list.at(-1)!;
    const approved = list.filter((t) => t.status === 'approved');
    const dates = approved.flatMap((t) => (t.dates as unknown as MedicalDate[]).filter((d) => d.date >= q.from && d.date <= q.to));
    const paid = dates.filter((d) => d.paid).length;
    return {
      id: e.id, employee: { id: e.id, number: e.number, name: e.name, category: e.category as EmployeeCategory }, site: { id: last.siteId, name: last.site.name },
      leaves: approved.filter((t) => (t.dates as unknown as MedicalDate[]).some((d) => d.date >= q.from && d.date <= q.to)).length,
      days: dates.length, paid, unpaid: dates.length - paid, usesLeave: dates.filter((d) => d.usesLeave).length,
      waiting: list.filter((t) => t.status === 'pending').length, noCertificate: list.filter((t) => !t.certificateId && needsCertificate(c, t)).length,
    };
  }).filter((r) => r.leaves || r.waiting).sort((a, b) => a.employee.number.localeCompare(b.employee.number));
  const totals = { leaves: 0, days: 0, paid: 0, unpaid: 0, usesLeave: 0, waiting: 0, noCertificate: 0 };
  for (const r of rows) for (const k of Object.keys(totals) as (keyof typeof totals)[]) totals[k] += r[k];
  return { from: q.from, to: q.to, rows, totals };
}
