import { Prisma, type Assignment, type Employee, type EmployeeFile, type EmployeePay, type ListItem, type Site, type Transfer } from '@prisma/client';
import {
  addDays, can, CATEGORY_LABELS, formatDate, cnicDigits, employeeNumber, employeeStatus, hasRight, isIsoDate, PAY_LABELS, todayIn,
  type AccessInfo, type EmployeeCategory, type ExtraPermission, type ModuleKey, type PermissionAction,
} from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { assertCan, loadAccess } from '../../services/access';
import { audit } from '../../services/audit';
import { getSettings } from '../../services/settings';
import { AppError, badRequest, forbidden, inUse, notFound } from '../../utils/errors';
import { keepAttendance } from '../attendance/register.service';
import { dropPending } from './transfers.service';
import { paidThrough, refusePaidPeriod } from '../payroll/locks';

/**
 * Employees (labor and staff), their dated pay and the sites they work at.
 *  - A person belongs to the site they are at today (who left: the last one; who joins later: the first one). Every right is
 *    checked at that site, also when the site is switched off, so nobody disappears from HR.
 *  - Pay and bank details are sent only with the right "See wages" at that site. Hidden means not sent.
 *  - Documents are listed only with the right "See documents" (documents.service.ts).
 *  - Earlier sites the reader may not see are named "Another site".
 */
const MOD: ModuleKey = 'employees';
export const PAGE_SIZE = 50;
export const iso = (d: Date) => d.toISOString().slice(0, 10);
const isoOrNull = (d: Date | null) => (d ? iso(d) : null);
export const toDate = (s: string) => new Date(`${s}T00:00:00Z`);

export async function context(tx: Tx, ctx: AuthCtx) {
  const access = await loadAccess(tx, ctx, { switchedOff: true });
  const settings = await getSettings(tx, ctx.tenantId!);
  return { access, settings, today: todayIn(String(settings.timezone)) };
}
export type Context = Awaited<ReturnType<typeof context>>;

const maySee = (a: AccessInfo, siteId: string) => can(a, MOD, 'view', siteId);
const seesPay = (a: AccessInfo, siteId: string) => maySee(a, siteId) && hasRight(a, 'wages.view', siteId);

export function needRight(a: AccessInfo, key: ExtraPermission, siteId: string, message: string) {
  if (!hasRight(a, key, siteId)) throw forbidden(message);
}
/** Dates before today need the right "Back-dating" at the site. */
export function needBackdate(c: Context, date: string, siteId: string) {
  if (date < c.today) needRight(c.access, 'entry.backdate', siteId, 'You cannot enter a date before today. Ask your administrator to give you Back-dating.');
}
export function checkDate(date: string, what: string) {
  if (!isIsoDate(date) || date < '1950-01-01' || date > '2100-12-31') throw badRequest(`Pick a valid date for ${what}.`);
}

/** The assignment that says where someone belongs: the last one begun by today, else the first one to come. */
export function homeOf<T extends { fromDate: Date }>(assignments: T[], today: string): T {
  const sorted = [...assignments].sort((a, b) => a.fromDate.getTime() - b.fromDate.getTime());
  return sorted.filter((a) => iso(a.fromDate) <= today).at(-1) ?? sorted[0]!;
}
/** The same rule in SQL, for lists. */
const homeSql = (today: string) => Prisma.sql`
  JOIN LATERAL (
    SELECT a.site_id FROM assignments a WHERE a.tenant_id = e.tenant_id AND a.employee_id = e.id
    ORDER BY (a.from_date <= ${today}::date) DESC, CASE WHEN a.from_date <= ${today}::date THEN a.from_date END DESC, a.from_date
    LIMIT 1
  ) home ON true`;

// ---- Reading ----

export interface EmployeeQuery {
  category?: EmployeeCategory; q?: string; siteId?: string; projectId?: string; designationId?: string; departmentId?: string;
  status?: 'working' | 'left' | 'all'; page?: number; pageSize?: number;
}

const RELATIONS = { designation: true, department: true, paymentMethod: true, assignments: { include: { site: true } }, pay: true } as const;
type Full = Employee & {
  designation: ListItem; department: ListItem | null; paymentMethod: ListItem | null; pay: EmployeePay[]; assignments: (Assignment & { site: Site })[];
};
/** One person with everything on the profile; lists leave the files and transfers out. */
const WITH_FILES = {
  ...RELATIONS, files: { include: { type: true }, orderBy: { createdAt: 'desc' } },
  transfers: { where: { status: { in: ['pending', 'approved'] } }, include: { toSite: true }, orderBy: { startDate: 'desc' } },
  _count: { select: { attendance: true, corrections: true } },
} satisfies Prisma.EmployeeInclude;
type Person = Full & { files: (EmployeeFile & { type: ListItem | null })[]; transfers: (Transfer & { toSite: Site })[]; _count: { attendance: number; corrections: number } };
const entry = (l: ListItem | null) => (l ? { id: l.id, name: l.name } : null);
const byDate = (pay: EmployeePay[]) => [...pay].sort((a, b) => b.fromDate.getTime() - a.fromDate.getTime());
/** The pay in force on a day; before the first row, the first row. */
const payOn = (pay: EmployeePay[], day: string) => byDate(pay).find((p) => iso(p.fromDate) <= day) ?? byDate(pay).at(-1);
const payRow = (p: EmployeePay) => ({ id: p.id, fromDate: iso(p.fromDate), amount: Number(p.amount), reason: p.reason, setBy: p.setBy });

/** A line of the list, and the top of the profile. */
function row(e: Full, c: Context) {
  const home = homeOf(e.assignments, c.today);
  const leavingDate = isoOrNull(e.leavingDate);
  const sees = seesPay(c.access, home.siteId);
  const pay = sees ? payOn(e.pay, leavingDate && leavingDate < c.today ? leavingDate : c.today) : undefined;
  return {
    id: e.id, number: e.number, category: e.category as EmployeeCategory, name: e.name, fatherName: e.fatherName, cnic: e.cnic, phone: e.phone, address: e.address,
    designation: entry(e.designation)!, department: entry(e.department), joiningDate: iso(e.joiningDate), leavingDate, leavingReason: e.leavingReason, notes: e.notes,
    status: employeeStatus(iso(e.joiningDate), leavingDate, c.today),
    site: { id: home.site.id, code: home.site.code, name: home.site.name },
    seesPay: sees,
    ...(sees ? {
      pay: pay ? { amount: Number(pay.amount), fromDate: iso(pay.fromDate) } : null,
      paymentMethod: entry(e.paymentMethod), bankName: e.bankName, accountTitle: e.accountTitle, accountNumber: e.accountNumber,
    } : {}),
  };
}

/** A page of employees at the sites this person may see. */
export async function listEmployees(tx: Tx, ctx: AuthCtx, q: EmployeeQuery) {
  const c = await context(tx, ctx);
  assertCan(c.access, MOD, 'view');
  let siteIds = c.access.sites.filter((s) => maySee(c.access, s.id)).map((s) => s.id);
  if (q.siteId) siteIds = siteIds.filter((id) => id === q.siteId);
  if (q.projectId) {
    const own = new Set((await tx.site.findMany({ where: { projectId: q.projectId }, select: { id: true } })).map((s) => s.id));
    siteIds = siteIds.filter((id) => own.has(id));
  }
  const page = Math.max(1, q.page ?? 1), pageSize = q.pageSize ?? PAGE_SIZE;
  if (!siteIds.length) return { page, pageSize, total: 0, rows: [] };

  const where = [Prisma.sql`home.site_id IN (${Prisma.join(siteIds.map((id) => Prisma.sql`${id}::uuid`))})`];
  if (q.category) where.push(Prisma.sql`e.category = ${q.category}`);
  if (q.designationId) where.push(Prisma.sql`e.designation_id = ${q.designationId}::uuid`);
  if (q.departmentId) where.push(Prisma.sql`e.department_id = ${q.departmentId}::uuid`);
  if (q.status === 'left') where.push(Prisma.sql`e.leaving_date < ${c.today}::date`);
  else if (q.status !== 'all') where.push(Prisma.sql`(e.leaving_date IS NULL OR e.leaving_date >= ${c.today}::date)`);
  if (q.q) {
    const like = `%${q.q.replace(/[\\%_]/g, '\\$&')}%`;
    const digits = q.q.replace(/\D/g, '');
    // A CNIC or phone number is found however it is typed: with or without dashes and spaces.
    const numbers = digits.length >= 4 && /^[\d\s+-]+$/.test(q.q)
      ? Prisma.sql` OR e.cnic LIKE ${`%${digits}%`} OR regexp_replace(e.phone, '[^0-9]', '', 'g') LIKE ${`%${digits}%`}` : Prisma.empty;
    where.push(Prisma.sql`(e.name ILIKE ${like} OR e.number ILIKE ${like} OR e.father_name ILIKE ${like} OR e.phone ILIKE ${like}${numbers})`);
  }
  const from = Prisma.sql`FROM employees e ${homeSql(c.today)} WHERE e.tenant_id = ${ctx.tenantId!}::uuid AND ${Prisma.join(where, ' AND ')}`;
  const [count] = await tx.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n ${from}`;
  const ids = (await tx.$queryRaw<{ id: string }[]>`SELECT e.id ${from} ORDER BY e.number, e.id LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`).map((r) => r.id);
  const found = new Map((await tx.employee.findMany({ where: { id: { in: ids } }, include: RELATIONS })).map((e) => [e.id, e]));
  return { page, pageSize, total: count!.n, rows: ids.map((id) => row(found.get(id)!, c)) };
}

/** Sites to filter by and to add people to, with their project. */
export async function employeeSites(tx: Tx, ctx: AuthCtx) {
  const { access } = await context(tx, ctx);
  assertCan(access, MOD, 'view');
  const sites = await tx.site.findMany({ include: { project: true }, orderBy: [{ kind: 'asc' }, { code: 'asc' }] });
  return sites.filter((s) => maySee(access, s.id)).map((s) => ({
    id: s.id, code: s.code, name: s.name, isActive: s.isActive, project: s.project ? { id: s.project.id, name: s.project.name } : null,
    mayAdd: s.isActive && can(access, MOD, 'edit', s.id), mayMove: can(access, MOD, 'change', s.id), mayApprove: hasRight(access, 'transfer.approve', s.id), seesPay: seesPay(access, s.id), maySetPay: seesPay(access, s.id) && hasRight(access, 'wages.change', s.id),
  }));
}

/** Finds the record, or says "not found" when it belongs to a site this person cannot see. */
export async function employeeFor(tx: Tx, ctx: AuthCtx, id: string, action: PermissionAction) {
  const c = await context(tx, ctx);
  assertCan(c.access, MOD, action);
  const e = await tx.employee.findUnique({ where: { id }, include: WITH_FILES });
  const siteId = e && homeOf(e.assignments, c.today).siteId;
  if (!e || !siteId || !maySee(c.access, siteId)) throw notFound('Employee');
  assertCan(c.access, MOD, action, siteId);
  return { e, c, siteId };
}

/** Everything on the profile. */
function profile(e: Person, c: Context) {
  const line = row(e, c);
  const at = line.site.id;
  const sites = [...e.assignments].sort((a, b) => b.fromDate.getTime() - a.fromDate.getTime());
  const next = e.transfers.find((t) => t.status === 'pending' || iso(t.startDate) > c.today);
  return {
    ...line,
    /** A transfer that waits for approval, or is approved and still to come. */
    moving: next ? { status: next.status as 'pending' | 'approved', to: maySee(c.access, next.toSiteId) ? next.toSite.name : 'Another site', startDate: iso(next.startDate) } : null,
    sites: sites.map((a) => ({ id: a.id, site: maySee(c.access, a.siteId) ? a.site.name : 'Another site', fromDate: iso(a.fromDate), toDate: isoOrNull(a.toDate) })),
    ...(line.seesPay ? { payHistory: byDate(e.pay).map(payRow) } : {}),
    photo: e.files.find((f) => f.kind === 'photo')?.id ?? null,
    ...(hasRight(c.access, 'documents.view', at) ? {
      documents: e.files.filter((f) => f.kind === 'document').map((f) => ({
        id: f.id, type: entry(f.type)!, name: f.name, mime: f.mime, size: f.size, validUntil: isoOrNull(f.validUntil), note: f.note, addedBy: f.addedBy, addedAt: f.createdAt.toISOString(),
      })),
    } : {}),
    mayChange: can(c.access, MOD, 'change', at),
    mayDelete: can(c.access, MOD, 'delete', at) && !usage(e).length,
    maySetPay: line.seesPay && hasRight(c.access, 'wages.change', at),
  };
}

export async function getEmployee(tx: Tx, ctx: AuthCtx, id: string) {
  const { e, c } = await employeeFor(tx, ctx, id, 'view');
  return profile(e, c);
}
export const again = async (tx: Tx, c: Context, id: string) => profile(await tx.employee.findUniqueOrThrow({ where: { id }, include: WITH_FILES }), c);

// ---- Employee numbers ----

/**
 * One running number per category for the whole company. It sits in number_sequences under the Head Office (a person's number
 * does not follow the site or the year), and is raised by one statement, so two people saving together never get the same one.
 */
const series = (category: EmployeeCategory) => `EMP-${category}`;
const numberFrom = (c: Context, category: EmployeeCategory, seq: number) =>
  employeeNumber(String(c.settings[category === 'labor' ? 'employeePrefixLabor' : 'employeePrefixStaff'] ?? ''), seq, Number(c.settings.employeeNumberDigits) || 4);
const numberTaken = async (tx: Tx, number: string) => !!(await tx.employee.findFirst({ where: { number: { equals: number, mode: 'insensitive' } }, select: { id: true } }));

/** The next free number, only to show. Numbers typed by hand are stepped over. */
export async function suggestNumber(tx: Tx, ctx: AuthCtx, category: EmployeeCategory) {
  const c = await context(tx, ctx);
  assertCan(c.access, MOD, 'edit');
  const last = await tx.numberSequence.findFirst({ where: { series: series(category), fiscalYear: 0 } });
  let seq = (last?.lastNumber ?? 0) + 1;
  while (await numberTaken(tx, numberFrom(c, category, seq))) seq += 1;
  return { number: numberFrom(c, category, seq) };
}

async function nextNumber(tx: Tx, ctx: AuthCtx, c: Context, category: EmployeeCategory) {
  const office = (await tx.site.findFirstOrThrow({ where: { kind: 'head_office' } })).id;
  for (;;) {
    const [r] = await tx.$queryRaw<{ last_number: number }[]>`
      INSERT INTO number_sequences (tenant_id, series, site_id, fiscal_year, last_number) VALUES (${ctx.tenantId!}::uuid, ${series(category)}, ${office}::uuid, 0, 1)
      ON CONFLICT (tenant_id, series, site_id, fiscal_year) DO UPDATE SET last_number = number_sequences.last_number + 1 RETURNING last_number`;
    const number = numberFrom(c, category, r!.last_number);
    if (!(await numberTaken(tx, number))) return number;
  }
}

// ---- Checks ----

export interface EmployeeInput {
  number?: string | null; name: string; fatherName?: string | null; cnic?: string | null; phone?: string | null; address?: string | null;
  designationId: string; departmentId?: string | null; joiningDate: string; notes?: string | null;
  paymentMethodId?: string | null; bankName?: string | null; accountTitle?: string | null; accountNumber?: string | null;
}
export interface NewEmployee extends EmployeeInput { category: EmployeeCategory; siteId: string; pay?: number | null }

export async function pickFromList(tx: Tx, kind: string, id: string | null | undefined, current: string | null | undefined, what: string, fits: (l: ListItem) => boolean = () => true) {
  if (!id) return null;
  const l = await tx.listItem.findUnique({ where: { id } });
  if (!l || l.kind !== kind || ((!l.isActive || !fits(l)) && l.id !== current)) throw badRequest(`Pick a ${what} from the list.`);
  return l.id;
}

/** The 13 digits, checked and not in use by someone who works here at the same time. */
export async function checkCnic(tx: Tx, c: Context, category: EmployeeCategory, typed: string | null | undefined, joiningDate: string, self?: Employee) {
  if (!typed) {
    const rule = c.settings.cnicRequired;
    if (rule === 'everyone' || (rule === 'staff' && category === 'staff')) throw badRequest('Enter the CNIC number.');
    return null;
  }
  const cnic = cnicDigits(typed);
  if (!cnic) throw badRequest('A CNIC number has 13 digits, like 35202-1234567-1.');
  if (cnic === self?.cnic) return cnic;
  const [other] = await tx.employee.findMany({
    where: { cnic, id: { not: self?.id } }, include: { assignments: { include: { site: true } } }, orderBy: { joiningDate: 'desc' }, take: 1,
  });
  if (!other) return cnic;
  const home = homeOf(other.assignments, c.today);
  if (!maySee(c.access, home.siteId)) throw new AppError(409, 'cnic_used', 'This CNIC already has a record at a site you cannot see. Ask the Head Office.');
  const who = `${other.name} (${other.number}, ${CATEGORY_LABELS[other.category as EmployeeCategory]}, ${home.site.name})`;
  if (!other.leavingDate || iso(other.leavingDate) >= joiningDate) throw new AppError(409, 'cnic_used', `This CNIC belongs to ${who}, who still works here on that date.`);
  if (other.category === category) throw new AppError(409, 'cnic_left', `This CNIC belongs to ${who}, who left. Open that record and choose Came back.`);
  return cnic; // the other kind of work, after they left it: a second record
}

async function details(tx: Tx, c: Context, category: EmployeeCategory, i: EmployeeInput, siteId: string, old?: Employee) {
  checkDate(i.joiningDate, 'joining');
  const base = {
    name: i.name, fatherName: i.fatherName ?? null, phone: i.phone ?? null, address: i.address ?? null, notes: i.notes ?? null,
    cnic: await checkCnic(tx, c, category, i.cnic, i.joiningDate, old),
    designationId: (await pickFromList(tx, 'designation', i.designationId, old?.designationId, 'designation', (l) => {
      const usedFor = (l.extra as { category?: string } | null)?.category;
      return !usedFor || usedFor === 'both' || usedFor === category;
    }))!,
    departmentId: await pickFromList(tx, 'department', i.departmentId, old?.departmentId, 'department'),
    joiningDate: toDate(i.joiningDate),
  };
  // Someone who does not see pay cannot see bank details either, so what they send must not change them.
  if (!seesPay(c.access, siteId)) return base;
  return {
    ...base, paymentMethodId: await pickFromList(tx, 'payment_method', i.paymentMethodId, old?.paymentMethodId, 'payment method'),
    bankName: i.bankName ?? null, accountTitle: i.accountTitle ?? null, accountNumber: i.accountNumber ?? null,
  };
}

export async function openSite(tx: Tx, siteId: string) {
  const site = await tx.site.findUnique({ where: { id: siteId } });
  if (!site) throw badRequest('Pick a site from the list.');
  if (!site.isActive) throw badRequest(`${site.name} is switched off. Pick another site.`);
}

function checkAmount(amount: number, category: EmployeeCategory) {
  const d = Number.isFinite(amount) ? new Prisma.Decimal(amount).toDecimalPlaces(2) : null;
  if (!d || d.lte(0) || d.gte(1e9)) throw badRequest(`${PAY_LABELS[category]}: enter an amount above 0.`);
  return d;
}

// ---- Changing ----

/** Checks and adds one person, without the log. Also used by the Excel import. */
export async function insertEmployee(tx: Tx, ctx: AuthCtx, c: Context, i: NewEmployee) {
  if (!can(c.access, MOD, 'edit', i.siteId)) throw badRequest('Pick a site from the list.'); // also for a site they cannot see
  await openSite(tx, i.siteId);
  const data = await details(tx, c, i.category, i, i.siteId);
  if (i.number && (await numberTaken(tx, i.number))) throw badRequest(`Employee number ${i.number} is already used.`);
  if (i.pay != null) needRight(c.access, 'wages.change', i.siteId, 'You cannot set wages. Leave the wage empty and ask HR to fill it in.');
  const amount = i.pay == null ? null : checkAmount(i.pay, i.category);
  const number = i.number || (await nextNumber(tx, ctx, c, i.category));
  const tenantId = ctx.tenantId!;
  const e = await tx.employee.create({ data: { ...data, tenantId, number, category: i.category } });
  await tx.assignment.create({ data: { tenantId, employeeId: e.id, siteId: i.siteId, fromDate: e.joiningDate } });
  if (amount) await tx.employeePay.create({ data: { tenantId, employeeId: e.id, fromDate: e.joiningDate, amount, reason: 'Joining', setBy: ctx.name } });
  return e;
}

export async function createEmployee(tx: Tx, ctx: AuthCtx, i: NewEmployee) {
  const c = await context(tx, ctx);
  assertCan(c.access, MOD, 'edit');
  const e = await insertEmployee(tx, ctx, c, i);
  const after = await again(tx, c, e.id);
  await audit(tx, ctx, { action: 'create', entity: 'employee', recordId: e.id, siteId: i.siteId, after });
  return after;
}

export async function updateEmployee(tx: Tx, ctx: AuthCtx, id: string, i: EmployeeInput) {
  const { e, c, siteId } = await employeeFor(tx, ctx, id, 'change');
  const data = await details(tx, c, e.category as EmployeeCategory, i, siteId, e);
  const number = i.number || e.number;
  if (number.toLowerCase() !== e.number.toLowerCase() && (await numberTaken(tx, number))) throw badRequest(`Employee number ${number} is already used.`);
  if (e.leavingDate && i.joiningDate > iso(e.leavingDate)) throw badRequest('The joining date is after their last day.');
  if (i.joiningDate !== iso(e.joiningDate)) await moveJoining(tx, e, i.joiningDate);
  await tx.employee.update({ where: { id }, data: { ...data, number } });
  await keepAttendance(tx, id, e.name, String(c.settings.dateFormat));
  const after = await again(tx, c, id);
  await audit(tx, ctx, { action: 'update', entity: 'employee', recordId: id, siteId, before: profile(e, c), after });
  return after;
}

/** A corrected joining date moves the start of the first site, and of the first wage, with it. */
async function moveJoining(tx: Tx, e: Full, joining: string) {
  const first = [...e.assignments].sort((a, b) => a.fromDate.getTime() - b.fromDate.getTime())[0]!;
  if (first.toDate && iso(first.toDate) < joining) throw badRequest('The joining date is after their last day at the first site.');
  const pay = byDate(e.pay).reverse();
  const starting = pay[0] && iso(pay[0].fromDate) === iso(e.joiningDate) ? pay[0] : undefined;
  if (pay.some((p) => p !== starting && iso(p.fromDate) <= joining)) {
    throw badRequest(`Their ${PAY_LABELS[e.category as EmployeeCategory].toLowerCase()} changed before this joining date. Pick an earlier date.`);
  }
  await tx.assignment.update({ where: { id: first.id }, data: { fromDate: toDate(joining) } });
  if (starting) await tx.employeePay.update({ where: { id: starting.id }, data: { fromDate: toDate(joining) } });
}

/** Why a record cannot be deleted (empty = it can). LATER PHASES ADD THEIRS: leave, payroll, advances. */
function usage(e: Person): string[] {
  return [...(e.assignments.length > 1 ? ['they worked at more than one site or came back after leaving'] : []), ...(e._count.attendance || e._count.corrections ? ['their attendance is entered'] : [])];
}

export async function deleteEmployee(tx: Tx, ctx: AuthCtx, id: string) {
  const { e, c, siteId } = await employeeFor(tx, ctx, id, 'delete');
  const reasons = usage(e);
  if (reasons.length) throw inUse(`This record cannot be deleted because ${reasons.join(' and ')}. Choose Left work instead.`);
  await tx.employee.delete({ where: { id } });
  await audit(tx, ctx, { action: 'delete', entity: 'employee', recordId: id, siteId, before: profile(e, c) });
}

// ---- Pay ----

async function payFor(tx: Tx, ctx: AuthCtx, id: string) {
  const found = await employeeFor(tx, ctx, id, 'view');
  needRight(found.c.access, 'wages.view', found.siteId, 'You cannot see wages. Ask your administrator.');
  needRight(found.c.access, 'wages.change', found.siteId, 'You cannot change wages. Ask your administrator.');
  return found;
}

/** A new wage or salary from a date on. Earlier days keep the old one. */
export async function addPay(tx: Tx, ctx: AuthCtx, id: string, i: { fromDate: string; amount: number; reason?: string | null }) {
  const { e, c, siteId } = await payFor(tx, ctx, id);
  const label = PAY_LABELS[e.category as EmployeeCategory];
  checkDate(i.fromDate, 'the start');
  if (i.fromDate < iso(e.joiningDate)) throw badRequest('The start date is before they joined.');
  if (e.leavingDate && i.fromDate > iso(e.leavingDate)) throw badRequest('The start date is after their last day.');
  // The first wage may start on the joining date, whenever that was.
  if (e.pay.length) needBackdate(c, i.fromDate, siteId);
  if (e.pay.some((p) => iso(p.fromDate) === i.fromDate)) throw badRequest(`There is already a ${label.toLowerCase()} from this date. Remove it first, or pick another date.`);
  await refusePaidPeriod(tx, id, i.fromDate, (d) => formatDate(d, String(c.settings.dateFormat)), `A new ${label.toLowerCase()}`);
  const amount = checkAmount(i.amount, e.category as EmployeeCategory);
  if (e.pay.length && !i.reason) throw badRequest('Enter the reason for the change.');
  const before = payOn(e.pay, i.fromDate);
  await tx.employeePay.create({ data: { tenantId: ctx.tenantId!, employeeId: id, fromDate: toDate(i.fromDate), amount, reason: i.reason ?? null, setBy: ctx.name } });
  await audit(tx, ctx, {
    action: 'create', entity: 'employee_pay', recordId: id, siteId,
    before: before && { employee: e.number, fromDate: iso(before.fromDate), amount: Number(before.amount) },
    after: { employee: e.number, fromDate: i.fromDate, amount: Number(amount), reason: i.reason ?? null },
  });
  return again(tx, c, id);
}

/** Takes out a wage entered by mistake; refused when an approved payroll has used it. */
export async function removePay(tx: Tx, ctx: AuthCtx, id: string, payId: string) {
  const { e, c, siteId } = await payFor(tx, ctx, id);
  const p = e.pay.find((x) => x.id === payId);
  if (!p) throw notFound('Wage');
  needBackdate(c, iso(p.fromDate), siteId);
  const paid = await paidThrough(tx, id);
  if (paid && iso(p.fromDate) <= paid.to) throw inUse(`Payroll ${paid.number} has paid with this ${PAY_LABELS[e.category as EmployeeCategory].toLowerCase()}. It cannot be removed; give a new one from a later day instead.`);
  await tx.employeePay.delete({ where: { id: payId } });
  await audit(tx, ctx, { action: 'delete', entity: 'employee_pay', recordId: id, siteId, before: { employee: e.number, ...payRow(p) } });
  return again(tx, c, id);
}

// ---- Leaving and coming back ----

export async function leaveWork(tx: Tx, ctx: AuthCtx, id: string, i: { lastDay: string; reason?: string | null }) {
  const { e, c, siteId } = await employeeFor(tx, ctx, id, 'change');
  checkDate(i.lastDay, 'the last day');
  if (e.leavingDate) throw badRequest(`${e.name} already has a last day. Choose Came back first.`);
  if (i.lastDay < iso(e.joiningDate)) throw badRequest('The last day is before they joined.');
  needBackdate(c, i.lastDay, siteId);
  const open = e.assignments.find((a) => !a.toDate)!;
  if (iso(open.fromDate) > i.lastDay) {
    throw badRequest(e.assignments.length > 1 && iso(open.fromDate) > c.today
      ? 'They move to another site after that day. Cancel that transfer first.' : 'They started at their present site after that day. Pick a later last day.');
  }
  if (e.pay.some((p) => iso(p.fromDate) > i.lastDay)) throw badRequest('A new wage starts after that day. Pick a later last day, or ask HR to remove that wage.');
  await dropPending(tx, ctx, id);
  await tx.assignment.update({ where: { id: open.id }, data: { toDate: toDate(i.lastDay) } });
  await tx.employee.update({ where: { id }, data: { leavingDate: toDate(i.lastDay), leavingReason: i.reason ?? null } });
  await keepAttendance(tx, id, e.name, String(c.settings.dateFormat));
  await audit(tx, ctx, {
    action: 'update', entity: 'employee', recordId: id, siteId,
    before: { number: e.number, leavingDate: null }, after: { number: e.number, leavingDate: i.lastDay, leavingReason: i.reason ?? null },
  });
  return again(tx, c, id);
}

/** Works again, at the same site or another. The days between stay empty, so nothing is paid for them. */
export async function comeBack(tx: Tx, ctx: AuthCtx, id: string, i: { fromDate: string; siteId: string }) {
  const { e, c, siteId } = await employeeFor(tx, ctx, id, 'change');
  checkDate(i.fromDate, 'coming back');
  if (!e.leavingDate) throw badRequest(`${e.name} has not left.`);
  if (i.fromDate <= iso(e.leavingDate)) throw badRequest('They come back after their last day. Pick a later date.');
  if (i.siteId !== siteId && !can(c.access, MOD, 'edit', i.siteId)) throw badRequest('Pick a site from the list.');
  await openSite(tx, i.siteId);
  needBackdate(c, i.fromDate, i.siteId);
  if (e.cnic && (await tx.employee.findFirst({ where: { cnic: e.cnic, id: { not: id }, OR: [{ leavingDate: null }, { leavingDate: { gte: toDate(i.fromDate) } }] } }))) {
    throw new AppError(409, 'cnic_used', 'This person now works here under another record with the same CNIC.');
  }
  const last = [...e.assignments].sort((a, b) => b.fromDate.getTime() - a.fromDate.getTime())[0]!;
  // The day after, at the same site: they never really left.
  if (last.siteId === i.siteId && addDays(iso(last.toDate!), 1) === i.fromDate) await tx.assignment.update({ where: { id: last.id }, data: { toDate: null } });
  else await tx.assignment.create({ data: { tenantId: ctx.tenantId!, employeeId: id, siteId: i.siteId, fromDate: toDate(i.fromDate) } });
  await tx.employee.update({ where: { id }, data: { leavingDate: null, leavingReason: null } });
  await audit(tx, ctx, {
    action: 'update', entity: 'employee', recordId: id, siteId: i.siteId,
    before: { number: e.number, leavingDate: iso(e.leavingDate), leavingReason: e.leavingReason },
    after: { number: e.number, leavingDate: null, cameBack: i.fromDate, siteId: i.siteId },
  });
  return again(tx, c, id);
}
