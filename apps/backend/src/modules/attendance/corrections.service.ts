import type { AttendanceCorrection, AttendanceStatus, Employee, Prisma, Site } from '@prisma/client';
import { can, ruleFor, type CorrectionRow, type CorrectionStatus, type DatedRule, type EmployeeCategory, type MarkShown } from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { assertCan } from '../../services/access';
import { audit } from '../../services/audit';
import { loadRules } from '../../services/rules';
import { AppError, badRequest, forbidden, inUse, notFound } from '../../utils/errors';
import { context, iso, toDate, type Context } from '../employees/employees.service';
import { heldBy, leaveShortened, NOT_HELD, ON_LEAVE } from './leave-lines';
import { correctionAsked, correctionDecided } from './notices';
import { approves, checkMark, enters, lockSheet, open, sees, UNDECIDED, type EntryInput, type SheetKey } from './register.service';
import { followUpCorrections } from '../payroll/follow-up';

/**
 * Corrections: a change of ONE person's line on a locked sheet. The sheet stays locked, and the old and new values are both kept.
 *  - Marks a phone made without internet also become one when somebody else changed that line meanwhile (`fromPhone`); then the sheet
 *    may still be open, and HR always decides.
 *  - Asking needs "Add" in Attendance at the site, approving "Approve attendance" there.
 *  - The rule attendance.correctionApproval (as on the day itself) says whether somebody must approve it. Whoever may approve it has done
 *    so by asking, unless own.corrections says no.
 *  - Approving a correction that changes the overtime also approves that overtime: the hours were in front of whoever approved.
 * For a day a finalized payroll paid, the difference becomes a one-off amount in the next one (payroll/follow-up.ts).
 */
const PAGE_SIZE = 50;
const WITH = { employee: true, site: true, oldStatus: true, newStatus: true } as const;
type Full = AttendanceCorrection & { employee: Employee; site: Site; oldStatus: AttendanceStatus | null; newStatus: AttendanceStatus };

type Values = { hours: unknown; overtime: unknown; remarks: string | null };
export const shown = (s: AttendanceStatus, v: Values): MarkShown => ({ code: s.code, name: s.name, nameUr: s.nameUr, hours: Number(v.hours), overtime: Number(v.overtime), remarks: v.remarks });
/** A mark in one line, for the log. */
const words = (m: MarkShown | null) => (m ? [m.code, m.hours ? `${m.hours} h` : '', m.overtime ? `overtime ${m.overtime} h` : '', m.remarks ?? ''].filter(Boolean).join(', ') : 'not marked');
/** What a notice about it needs. */
const noticeOf = (t: Full) => ({ id: t.id, siteId: t.siteId, date: iso(t.date), category: t.category as EmployeeCategory, site: t.site.name, employee: t.employee, requestedById: t.requestedById });
const oldOf = (t: Full) => (t.oldStatus ? shown(t.oldStatus, { hours: t.oldHours, overtime: t.oldOvertime, remarks: t.oldRemarks }) : null);
const newOf = (t: Full) => shown(t.newStatus, { hours: t.newHours, overtime: t.newOvertime, remarks: t.newRemarks });

interface View extends Context { rules: DatedRule[] }
const look = async (tx: Tx, ctx: AuthCtx): Promise<View> => ({ ...await context(tx, ctx), rules: await loadRules(tx, ['own.corrections', 'own.overtime']) });
/** "Approving your own work" at a site, read for today. */
export const ownAllowed = (c: View, key: 'own.corrections' | 'own.overtime', category: string, site: Pick<Site, 'id' | 'projectId'>) =>
  ruleFor(c.rules, key, { category: category as EmployeeCategory, siteId: site.id, projectId: site.projectId }, c.today).value.yes === true;
export const lookAtAttendance = look;

function row(t: Full, c: View, ctx: AuthCtx): CorrectionRow {
  const waits = t.status === 'pending', mayDecide = waits && approves(c, t.siteId);
  return {
    id: t.id, date: iso(t.date), category: t.category as EmployeeCategory, site: { id: t.siteId, name: t.site.name }, employee: { id: t.employeeId, number: t.employee.number, name: t.employee.name },
    old: oldOf(t), wanted: newOf(t), reason: t.reason, status: t.status as CorrectionStatus, fromPhone: t.fromPhone,
    requestedBy: t.requestedBy, requestedAt: t.requestedAt.toISOString(), decidedBy: t.decidedBy, decidedAt: t.decidedAt?.toISOString() ?? null, note: t.note,
    own: t.status === 'approved' && t.decidedById === t.requestedById,
    mayDecide, needsOther: mayDecide && t.requestedById === ctx.userId && !ownAllowed(c, 'own.corrections', t.category, t.site), mayCancel: waits && enters(c, t.siteId),
  };
}

export interface AttendanceQuery { siteId?: string; q?: string; page?: number; pageSize?: number }
/** The sites of a list: those the person may look at, or only the one asked for. A site they may not see finds nothing. */
export const sitesOf = (c: Context, right: (c: Context, siteId: string) => boolean, siteId?: string) => c.access.sites.map((s) => s.id).filter((id) => right(c, id) && (!siteId || id === siteId));
export const named = (q?: string) => (q ? [{ employee: { OR: [{ name: { contains: q, mode: 'insensitive' as const } }, { number: { contains: q, mode: 'insensitive' as const } }] } }] : []);

export async function listCorrections(tx: Tx, ctx: AuthCtx, q: AttendanceQuery & { status?: CorrectionStatus | 'all' }) {
  const c = await look(tx, ctx);
  assertCan(c.access, 'attendance', 'view');
  const page = Math.max(1, q.page ?? 1), pageSize = q.pageSize ?? PAGE_SIZE;
  const where: Prisma.AttendanceCorrectionWhereInput = { AND: [{ siteId: { in: sitesOf(c, sees, q.siteId) } }, ...(q.status && q.status !== 'all' ? [{ status: q.status }] : []), ...named(q.q)] };
  const total = await tx.attendanceCorrection.count({ where });
  const rows = await tx.attendanceCorrection.findMany({ where, include: WITH, orderBy: [{ requestedAt: 'desc' }, { id: 'asc' }], skip: (page - 1) * pageSize, take: pageSize });
  return { page, pageSize, total, rows: rows.map((t) => row(t, c, ctx)) };
}

const forLog = (t: Full) => ({ employee: t.employee.number, name: t.employee.name, site: t.site.name, date: iso(t.date), reason: t.reason, requestedBy: t.requestedBy });

/** The sheet of a correction, held until this is saved. The person too: a transfer or a last day saved at the same moment waits.
 * `fromPhone`: the sheet may still be open. */
async function lockedSheet(tx: Tx, ctx: AuthCtx, k: SheetKey, employeeId: string, fromPhone = false) {
  await lockSheet(tx, ctx, k);
  await tx.$queryRaw`SELECT id FROM employees WHERE id = ${employeeId}::uuid FOR SHARE`;
  const o = await open(tx, ctx, k);
  if (!o.day || (!fromPhone && (o.day.status !== 'submitted' || !o.frozen))) throw badRequest('This sheet is not locked. Change it on the register itself.');
  const p = o.people.find((x) => x.id === employeeId);
  if (!p) throw badRequest('This person did not work at this site on that date. Reload the page.');
  return { o, p, day: o.day, entry: o.day.entries.find((e) => e.employeeId === employeeId) };
}
type Locked = Awaited<ReturnType<typeof lockedSheet>>;

/** Writes the new values on the sheet. `approved`: somebody with the right looked at them. */
async function write(tx: Tx, ctx: AuthCtx, l: Locked, t: Full, approved: boolean) {
  const { o, day, entry } = l, overtime = Number(t.newOvertime);
  const sameHours = !!entry && Number(entry.overtime) === overtime && overtime > 0;
  const own = t.requestedById === ctx.userId;
  const yes = !o.rules.approveOvertime(t.employeeId) || (approved && (!own || o.rule('own.overtime', undefined, o.c.today).yes === true));
  const decision = sameHours ? {} : !overtime ? UNDECIDED
    : { ...UNDECIDED, overtimeAskedById: t.requestedById, overtimeStatus: yes ? 'approved' : 'pending', ...(yes && approved ? { overtimeBy: ctx.name, overtimeAt: o.now } : {}) };
  const data = { statusId: t.newStatusId, hours: t.newHours, overtime: t.newOvertime, remarks: t.newRemarks, ...decision, ...(heldBy(entry, o.k.date) ? NOT_HELD : {}) };
  if (entry) await tx.attendanceEntry.update({ where: { id: entry.id }, data });
  else await tx.attendanceEntry.create({ data: { ...data, tenantId: ctx.tenantId!, dayId: day.id, date: day.date, employeeId: t.employeeId } });
  const held = heldBy(entry, o.k.date);
  if (held) await leaveShortened(tx, ctx, [held], 'corrected');
  await tx.attendanceDay.update({ where: { id: day.id }, data: { version: { increment: 1 } } });
  // A day a finalized payroll paid: the difference goes into the next payroll.
  await followUpCorrections(tx, ctx, [t.employeeId]);
}

export interface NewCorrection extends SheetKey, EntryInput { statusId: string; reason: string; /** Made from marks a phone sent (offline.service.ts). */ fromPhone?: boolean }

/** Asks for a correction, or makes it at once where the rules and the person's rights allow that. */
export async function askCorrection(tx: Tx, ctx: AuthCtx, i: NewCorrection): Promise<CorrectionRow> {
  const c = await look(tx, ctx);
  if (!sees(c, i.siteId)) throw notFound('Site');
  if (!can(c.access, 'attendance', 'edit', i.siteId)) throw forbidden('You can only look at attendance here. Ask your administrator to give you Add.');
  const k: SheetKey = { siteId: i.siteId, date: i.date, category: i.category };
  const l = await lockedSheet(tx, ctx, k, i.employeeId, i.fromPhone), { o, p, entry } = l;
  if (p.correction === 'pending') throw inUse(`A correction for ${p.name} on this day already waits for HR.`);
  if (p.leave?.fixed) throw badRequest(ON_LEAVE(p.name, p.leave.medical));
  const m = checkMark(o, p, new Map((await tx.attendanceStatus.findMany()).map((s) => [s.id, s])), i, entry?.statusId);
  if (entry && entry.statusId === m.statusId && Number(entry.hours) === m.hours && Number(entry.overtime) === m.overtime && entry.remarks === m.remarks) throw badRequest('Nothing is different from what is on the sheet.');
  // On a sheet that is still open, the phone's marks clashed with somebody else's: HR decides.
  const needs = o.rule('attendance.correctionApproval').yes === true, now = o.frozen && o.correct === 'now';
  const t = await tx.attendanceCorrection.create({ data: {
    tenantId: ctx.tenantId!, siteId: k.siteId, employeeId: p.id, date: toDate(k.date), category: k.category,
    ...(entry ? { oldStatusId: entry.statusId, oldHours: entry.hours, oldOvertime: entry.overtime, oldRemarks: entry.remarks } : {}),
    newStatusId: m.statusId, newHours: m.hours, newOvertime: m.overtime, newRemarks: m.remarks, reason: i.reason,
    status: now ? 'approved' : 'pending', fromPhone: !!i.fromPhone, requestedBy: ctx.name, requestedById: ctx.userId, ...(now && needs ? { decidedBy: ctx.name, decidedById: ctx.userId, decidedAt: o.now } : {}),
  }, include: WITH });
  if (now) await write(tx, ctx, l, t, o.mayApprove);
  await audit(tx, ctx, {
    action: now ? 'approve' : 'create', entity: 'correction', recordId: t.id, siteId: k.siteId, before: { mark: words(oldOf(t)) },
    after: { ...forLog(t), mark: words(newOf(t)), ...(!now ? {} : needs ? { ownRequest: true } : { approval: 'not needed' }) },
  });
  if (!now) await correctionAsked(tx, ctx, noticeOf(t));
  return row(t, c, ctx);
}

/** The request, held until this is saved: a second person pressing at the same time waits, then reads the decision. */
async function correctionFor(tx: Tx, c: Context, id: string): Promise<Full> {
  await tx.$queryRaw`SELECT id FROM attendance_corrections WHERE id = ${id}::uuid FOR UPDATE`;
  const t = await tx.attendanceCorrection.findUnique({ where: { id }, include: WITH });
  if (!t || !sees(c, t.siteId)) throw notFound('Correction');
  return t;
}
const keyOf = (t: AttendanceCorrection): SheetKey => ({ siteId: t.siteId, date: iso(t.date), category: t.category as EmployeeCategory });
const CLOSED = (t: Full) => inUse(`The correction for ${t.employee.name} was already decided. Reload the page.`);

/** Holds the sheets of several records, always in the same order, so two people deciding at once cannot block each other. */
export async function lockSheets(tx: Tx, ctx: AuthCtx, keys: SheetKey[]) {
  const name = (k: SheetKey) => `${k.siteId} ${k.date} ${k.category}`;
  for (const k of [...new Map(keys.map((x) => [name(x), x])).values()].sort((a, b) => name(a).localeCompare(name(b)))) await lockSheet(tx, ctx, k);
}

/** Approves or refuses requests, all or none. */
export async function decideCorrections(tx: Tx, ctx: AuthCtx, i: { ids: string[]; approve: boolean; note?: string | null }): Promise<CorrectionRow[]> {
  const c = await look(tx, ctx);
  assertCan(c.access, 'attendance', 'view');
  const ids = [...new Set(i.ids)].sort(), out: CorrectionRow[] = [];
  await lockSheets(tx, ctx, (await tx.attendanceCorrection.findMany({ where: { id: { in: ids } } })).map(keyOf));
  for (const id of ids) {
    const t = await correctionFor(tx, c, id);
    if (!approves(c, t.siteId)) throw forbidden('You need the right Approve attendance at this site.');
    if (t.status !== 'pending') throw CLOSED(t);
    const own = t.requestedById === ctx.userId;
    if (i.approve) {
      if (own && !ownAllowed(c, 'own.corrections', t.category, t.site)) throw forbidden(`You asked for the correction of ${t.employee.name} yourself. Someone else must approve it.`);
      const l = await lockedSheet(tx, ctx, keyOf(t), t.employeeId, t.fromPhone), e = l.entry;
      if ((e?.statusId ?? null) !== t.oldStatusId || (e && (Number(e.hours) !== Number(t.oldHours) || Number(e.overtime) !== Number(t.oldOvertime) || e.remarks !== t.oldRemarks))) {
        throw new AppError(409, 'changed', `The register shows something else for ${t.employee.name} now. Refuse this request and ask for a new one.`);
      }
      // The rules or the statuses may have changed since it was asked.
      checkMark(l.o, l.p, new Map((await tx.attendanceStatus.findMany()).map((s) => [s.id, s])), { statusId: t.newStatusId, hours: Number(t.newHours), overtime: Number(t.newOvertime) }, t.newStatusId);
      await write(tx, ctx, l, t, true);
    }
    const saved = await tx.attendanceCorrection.update({ where: { id }, data: { status: i.approve ? 'approved' : 'refused', decidedBy: ctx.name, decidedById: ctx.userId, decidedAt: new Date(), note: i.note ?? null }, include: WITH });
    await audit(tx, ctx, {
      action: i.approve ? 'approve' : 'refuse', entity: 'correction', recordId: id, siteId: t.siteId, before: { mark: words(oldOf(t)) },
      after: { ...forLog(t), mark: words(newOf(t)), note: saved.note, ...(own && i.approve ? { ownRequest: true } : {}) },
    });
    await correctionDecided(tx, ctx, noticeOf(saved), i.approve, saved.note);
    out.push(row(saved, c, ctx));
  }
  return out;
}

/** Withdraws a request that nobody has decided yet. */
export async function cancelCorrection(tx: Tx, ctx: AuthCtx, id: string): Promise<CorrectionRow> {
  const c = await look(tx, ctx);
  assertCan(c.access, 'attendance', 'view');
  const t = await correctionFor(tx, c, id);
  assertCan(c.access, 'attendance', 'edit', t.siteId);
  if (t.status !== 'pending') throw CLOSED(t);
  const saved = await tx.attendanceCorrection.update({ where: { id }, data: { status: 'cancelled', decidedBy: ctx.name, decidedById: ctx.userId, decidedAt: new Date() }, include: WITH });
  await audit(tx, ctx, { action: 'cancel', entity: 'correction', recordId: id, siteId: t.siteId, before: { status: 'pending' }, after: { ...forLog(t), mark: words(newOf(t)), status: 'cancelled' } });
  return row(saved, c, ctx);
}
