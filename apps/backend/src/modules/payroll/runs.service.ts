import { createHash, randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import {
  addDays, advanceDue, atWork, BASIC_CODES, BLOCKING, can, DAY_KIND_KEYS, dayKind, daysFrom, hasRight, laborPay, payPeriod, presentAround, readingDay, ruleDef, ruleFor, staffPay,
  type DatedRule, type DayRules, type EmployeeCategory, type Holiday, type LaborPayIn, type LaborPayOut, type MedicalDate, type OvertimeStatus, type PayDayIn, type StaffDayIn, type StaffDayRules, type StaffPayIn,
  type PayrollDayRow, type PayrollItemDetail, type PayrollItemRow, type PayrollRunDetail, type PayrollRunPage, type PayrollRunRow,
  type RuleValue, type RuleWho, type RunProblem, type RunStep, type RunScope, type RunStatus, type StatusMeaning, type Stay,
} from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { assertCan } from '../../services/access';
import { audit } from '../../services/audit';
import { loadRules } from '../../services/rules';
import { nextDocNumber } from '../../services/sequence';
import { getPlatformSettings } from '../../services/settings';
import { AppError, badRequest, forbidden, inUse, notFound } from '../../utils/errors';
import { loadHolidays } from '../calendar/holidays.service';
import { checkDate, context, iso, toDate, type Context } from '../employees/employees.service';
import { itemKind } from './pay-items.service';
import { entriesOf, entryFor, followUpCorrections } from './follow-up';
import { insertRows, measure } from '../../db/bulk';
import { leaveAbove } from '../leave/leave.service';

/**
 * Payroll runs (Phase 7, labor). A run is for one pay period (labor.schedule) and a site, a project or the whole company. It holds
 * everybody whose site on their last day in the period is in it; each of their days, at whatever site, is copied with what it paid,
 * so cost goes to the site worked. The sums are laborPay (shared, pure); here only the facts are gathered and the result is stored.
 * See: "View" in Payroll at every site of the run. Make or calculate again: "Add". Delete before approval: "Delete".
 */
const PAGE_SIZE = 50;
/** Before approval a run may be calculated again or deleted. */
export const OPEN: RunStatus[] = ['calculated', 'review', 'pending'];

const d4 = (n: number) => new Prisma.Decimal(n);
/** From this many people a payroll measures its tables again after writing (see calculate). */
const BIG_RUN = 300;
const num = (d: Prisma.Decimal | null) => (d === null ? null : Number(d));

/** The sites a run covers: the site, the project's sites, or every site of the company. */
export async function placeSites(tx: Tx, scope: RunScope, siteId: string | null, projectId: string | null): Promise<string[]> {
  if (scope === 'site') return [siteId!];
  return (await tx.site.findMany({ where: scope === 'project' ? { projectId: projectId! } : {}, select: { id: true } })).map((s) => s.id);
}
export const mayAt = (c: Context, sites: string[], level: 'view' | 'edit' | 'delete') => sites.length > 0 && sites.every((id) => can(c.access, 'payroll', level, id));

export type RunRecord = Prisma.PayrollRunGetPayload<{ include: { site: true; project: true } }>;
export function runRow(r: RunRecord): PayrollRunRow {
  const problems = r.problems as unknown as RunProblem[];
  return {
    id: r.id, number: r.number, category: r.category as EmployeeCategory, from: iso(r.periodFrom), to: iso(r.periodTo), scope: r.scope as RunScope,
    place: r.site ? { id: r.site.id, name: r.site.name } : r.project ? { id: r.project.id, name: r.project.name } : null,
    status: r.status as RunStatus, blocking: problems.filter((p) => (BLOCKING as string[]).includes(p.kind)).length,
    people: r.people, gross: Number(r.gross), deductions: Number(r.deductions), advances: Number(r.advances), net: Number(r.net),
    calculatedAt: r.calculatedAt.toISOString(), calculatedBy: r.calculatedBy,
  };
}

/** The pay period that holds a date, from labor.schedule (or staff.schedule). */
export async function periodOf(tx: Tx, ctx: AuthCtx, category: EmployeeCategory, date: string) {
  const c = await context(tx, ctx);
  assertCan(c.access, 'payroll', 'view');
  checkDate(date, 'the day');
  const rules = await loadRules(tx, [`${category}.schedule`]);
  const p = payPeriod(ruleFor(rules, `${category}.schedule`, { category }, date).value, date);
  const before = payPeriod(ruleFor(rules, `${category}.schedule`, { category }, addDays(p.from, -1)).value, addDays(p.from, -1));
  return { ...p, previous: before, today: c.today };
}

/** done = finalized, paid or reversed (Payroll History). from/to: the period touches these days. siteId: the run pays at that site. */
export interface RunQuery { /** Leave out for both. */ category?: EmployeeCategory; status?: RunStatus | 'open' | 'done' | 'all'; q?: string; from?: string; to?: string; siteId?: string; projectId?: string; page?: number; pageSize?: number }

export async function listRuns(tx: Tx, ctx: AuthCtx, q: RunQuery): Promise<PayrollRunPage> {
  const c = await context(tx, ctx);
  assertCan(c.access, 'payroll', 'view');
  const status = q.status === 'open' ? { in: OPEN } : q.status === 'done' ? { in: ['finalized', 'paid', 'reversed'] } : q.status && q.status !== 'all' ? q.status : undefined;
  const runs = await tx.payrollRun.findMany({
    where: {
      ...(q.category ? { category: q.category } : {}), ...(status ? { status } : {}),
      ...(q.to ? { periodFrom: { lte: toDate(q.to) } } : {}), ...(q.from ? { periodTo: { gte: toDate(q.from) } } : {}),
      ...(q.q ? { OR: [{ number: { contains: q.q, mode: 'insensitive' as const } }, { site: { name: { contains: q.q, mode: 'insensitive' as const } } }, { project: { name: { contains: q.q, mode: 'insensitive' as const } } }] } : {}),
    },
    include: { site: true, project: true }, orderBy: [{ periodFrom: 'desc' }, { number: 'desc' }], take: 2000,
  });
  const all = await tx.site.findMany({ select: { id: true, projectId: true } });
  const sitesOf = (r: typeof runs[number]) => (r.scope === 'site' ? [r.siteId!] : all.filter((s) => r.scope === 'company' || s.projectId === r.projectId).map((s) => s.id));
  const ofProject = new Set(all.filter((s) => s.projectId === q.projectId).map((s) => s.id));
  const visible = runs.filter((r) => mayAt(c, sitesOf(r), 'view') && (!q.siteId || sitesOf(r).includes(q.siteId)) && (!q.projectId || sitesOf(r).some((id) => ofProject.has(id))));
  const pageSize = q.pageSize ?? PAGE_SIZE, page = q.page ?? 1;
  return { page, pageSize, total: visible.length, rows: visible.slice((page - 1) * pageSize, page * pageSize).map(runRow) };
}

export async function findRun(tx: Tx, c: Context, id: string, level: 'view' | 'edit' | 'delete') {
  const run = await tx.payrollRun.findUnique({ where: { id }, include: { site: true, project: true } });
  if (!run) throw notFound('Payroll');
  const sites = await placeSites(tx, run.scope as RunScope, run.siteId, run.projectId);
  if (!mayAt(c, sites, 'view')) throw notFound('Payroll');
  if (level !== 'view' && !mayAt(c, sites, level)) throw forbidden(level === 'delete' ? 'You may not delete this payroll.' : 'You may not change this payroll.');
  return { run, sites };
}

export interface NewRun { category: EmployeeCategory; date: string; scope: RunScope; siteId?: string | null; projectId?: string | null }

export async function createRun(tx: Tx, ctx: AuthCtx, i: NewRun): Promise<PayrollRunDetail> {
  const c = await context(tx, ctx);
  assertCan(c.access, 'payroll', 'edit');
  checkDate(i.date, 'the pay period');
  const siteId = i.scope === 'site' ? i.siteId ?? null : null, projectId = i.scope === 'project' ? i.projectId ?? null : null;
  if (i.scope === 'site' && !siteId) throw badRequest('Pick the site.');
  if (i.scope === 'project' && !projectId) throw badRequest('Pick the project.');
  const site = siteId ? await tx.site.findUnique({ where: { id: siteId } }) : null;
  const project = projectId ? await tx.project.findUnique({ where: { id: projectId } }) : null;
  if ((siteId && !site) || (projectId && !project)) throw notFound(siteId ? 'Site' : 'Project');
  const sites = await placeSites(tx, i.scope, siteId, projectId);
  if (i.scope === 'site' && !mayAt(c, sites, 'view')) throw notFound('Site');
  if (!mayAt(c, sites, 'edit')) throw forbidden(i.scope === 'company' ? 'A payroll for the whole company needs the right to make payroll at every site.' : i.scope === 'project' ? 'A payroll for a project needs the right to make payroll at every site of the project.' : 'You may not make payroll here.');

  const rules = await loadRules(tx, [`${i.category}.schedule`]);
  const { from, to } = payPeriod(ruleFor(rules, `${i.category}.schedule`, { category: i.category }, i.date).value, i.date);
  if (from > c.today) throw badRequest('This pay period has not started yet.');
  const same = await tx.payrollRun.findFirst({ where: { category: i.category, periodFrom: toDate(from), scope: i.scope, siteId, projectId, status: { not: 'reversed' } } });
  if (same) throw inUse(`There is already payroll ${same.number} for this ${i.scope === 'company' ? 'company' : i.scope} and period. Open it, or calculate it again.`);

  const place = site ? undefined : project ? { id: project.id, code: project.code } : { id: ctx.tenantId!, code: 'ALL' };
  const number = await nextDocNumber(tx, ctx.tenantId!, i.category === 'staff' ? 'SP' : 'LP', siteId, from, place);
  const now = new Date(), who = ctx.name;
  const run = await tx.payrollRun.create({ data: {
    tenantId: ctx.tenantId!, number, category: i.category, periodFrom: toDate(from), periodTo: toDate(to), scope: i.scope, siteId, projectId,
    calculatedAt: now, calculatedBy: who, calculatedById: ctx.userId!, createdBy: who, createdById: ctx.userId!,
  } });
  await calculate(tx, ctx, run.id);
  await audit(tx, ctx, { action: 'create', entity: 'payroll', recordId: run.id, siteId: siteId ?? undefined, after: { number, from, to, scope: i.scope, place: site?.name ?? project?.name ?? 'Company' } });
  return getRun(tx, ctx, run.id, true);
}

export async function recalculateRun(tx: Tx, ctx: AuthCtx, id: string): Promise<PayrollRunDetail> {
  const c = await context(tx, ctx);
  assertCan(c.access, 'payroll', 'edit');
  const { run } = await findRun(tx, c, id, 'edit');
  if (!OPEN.includes(run.status as RunStatus)) throw badRequest('This payroll is approved. It cannot be calculated again; a correction becomes an adjustment.');
  const before = { gross: Number(run.gross), net: Number(run.net), people: run.people };
  const after = await calculate(tx, ctx, id);
  await tx.payrollRun.update({ where: { id }, data: { status: 'calculated' } });
  await audit(tx, ctx, { action: 'calculate', entity: 'payroll', recordId: id, siteId: run.siteId ?? undefined, before, after });
  return getRun(tx, ctx, id, true);
}

export async function deleteRun(tx: Tx, ctx: AuthCtx, id: string) {
  const c = await context(tx, ctx);
  assertCan(c.access, 'payroll', 'delete');
  const { run } = await findRun(tx, c, id, 'delete');
  if (!OPEN.includes(run.status as RunStatus)) throw inUse('An approved payroll cannot be deleted. Reverse it instead.');
  await tx.payrollRun.delete({ where: { id } });
  await audit(tx, ctx, { action: 'delete', entity: 'payroll', recordId: id, siteId: run.siteId ?? undefined, before: { number: run.number, from: iso(run.periodFrom), to: iso(run.periodTo), net: Number(run.net) } });
  return { id };
}

/** From approval on, a run's figures are frozen (by the database too: database/policies/004_payroll_guard.sql). */
export const FROZEN: RunStatus[] = ['approved', 'finalized', 'paid', 'reversed'];
/** May approve, finalize and reverse: the right "Approve payroll" at every site of the run. */
export const approvesAt = (c: Context, sites: string[]) => sites.length > 0 && sites.every((id) => can(c.access, 'payroll', 'view', id) && hasRight(c.access, 'payroll.approve', id));
/**
 * A fenced demo company (made-up people): its payroll is never marked paid, so a demo can never pass for real pay.
 * The platform setting demoMark decides: fence (the default) refuses; strip and none let a demo show every step.
 */
export async function inDemo(tx: Tx, ctx: AuthCtx) {
  if (!ctx.tenantId || (await tx.company.findUnique({ where: { id: ctx.tenantId }, select: { isDemo: true } }))?.isDemo !== true) return false;
  return String((await getPlatformSettings(tx)).demoMark ?? 'fence') === 'fence';
}
export async function refuseInDemo(tx: Tx, ctx: AuthCtx) {
  if (await inDemo(tx, ctx)) throw new AppError(409, 'demo_company', 'This is a demo company with made-up people, so its payroll cannot be marked paid. Do real payroll in your own company.');
}

/** May mark it paid: the right "Mark payroll paid" at every site of the run. */
export const paysAt = (c: Context, sites: string[]) => sites.length > 0 && sites.every((id) => can(c.access, 'payroll', 'view', id) && hasRight(c.access, 'payroll.pay', id));

/** payroll.steps for the run's period, and own.payroll today. */
export async function stepRules(tx: Tx, c: Context, run: { category: string; periodFrom: Date }) {
  const rules = await loadRules(tx, ['payroll.steps', 'own.payroll']);
  const who = { category: run.category as EmployeeCategory };
  return {
    steps: (String(ruleFor(rules, 'payroll.steps', who, iso(run.periodFrom)).value.how ?? 'review') === 'approve' ? 'approve' : 'review') as 'review' | 'approve',
    ownOk: ruleFor(rules, 'own.payroll', who, c.today).value.yes !== false,
  };
}
/** Did this person prepare it (calculated it last, or sent it for approval)? */
export const prepared = (run: { calculatedById: string; submittedById: string | null }, userId: string | undefined) => !!userId && (run.calculatedById === userId || run.submittedById === userId);

async function whoMay(tx: Tx, ctx: AuthCtx, c: Context, run: RunRecord, sites: string[], anyPaid: boolean, fresh = false) {
  const { steps, ownOk } = await stepRules(tx, c, run);
  const status = run.status as RunStatus, approves = approvesAt(c, sites), pays = paysAt(c, sites);
  const demo = await inDemo(tx, ctx);
  const needsOther = approves && !ownOk && prepared(run, ctx.userId);
  const checked = status !== 'finalized' && status !== 'paid' && status !== 'reversed';
  return {
    steps: run.steps as unknown as RunStep[], stepRule: steps, reverseReason: run.reverseReason,
    outOfDate: checked && !fresh && !!run.inputHash && await outOfDate(tx, run.id, run.inputHash),
    needsOther,
    may: {
      submit: steps === 'review' && (status === 'calculated' || status === 'review') && mayAt(c, sites, 'edit'),
      sendBack: status === 'pending' && approves,
      approve: approves && !needsOther && (steps === 'review' ? status === 'pending' : OPEN.includes(status)),
      unapprove: status === 'approved' && approves,
      finalize: status === 'approved' && approves,
      pay: (status === 'finalized' || status === 'paid') && pays && !demo,
      reverse: (status === 'finalized' || status === 'paid') && approves && (!anyPaid || pays),
    },
  };
}

const sumCode = (lines: { code: string; kind: string; amount: Prisma.Decimal }[], codes: string[]) => lines.filter((l) => l.kind === 'earning' && codes.includes(l.code)).reduce((s, l) => s + Number(l.amount), 0);

type ItemWithLines = Omit<Prisma.PayrollItemGetPayload<{ include: { lines: { select: { code: true; kind: true; amount: true } } } }>, 'input'>;
/** One person's row of a payroll, as the payroll page and the prints show it. */
export const itemRow = (x: ItemWithLines): PayrollItemRow => ({
  id: x.id, employee: { id: x.employeeId, number: x.employeeNumber, name: x.employeeName }, designation: x.designation, site: x.siteName,
  daysPaid: Number(x.daysPaid), overtimeHours: Number(x.overtimeHours),
  basic: sumCode(x.lines, BASIC_CODES), overtime: sumCode(x.lines, ['overtime']), allowances: sumCode(x.lines, ['allowance', 'adjustment']),
  gross: Number(x.gross), deductions: Number(x.deductions), advances: Number(x.advances), rounding: Number(x.rounding), net: Number(x.net), short: Number(x.short),
  problems: (x.problems as unknown as RunProblem[]).length, paidOn: x.paidOn && iso(x.paidOn), paidBy: x.paidBy, slipNumber: x.slipNumber,
});

/** fresh: it was calculated just now in this transaction, so it cannot be out of date (that check reads everything again). */
export async function getRun(tx: Tx, ctx: AuthCtx, id: string, fresh = false): Promise<PayrollRunDetail> {
  const c = await context(tx, ctx);
  assertCan(c.access, 'payroll', 'view');
  const { run, sites } = await findRun(tx, c, id, 'view');
  // Without each person's input (a copy of every day with its rules): the page does not show it, and it is most of the bytes.
  const items = await tx.payrollItem.findMany({ where: { runId: id }, omit: { input: true }, include: { lines: { select: { code: true, kind: true, amount: true } } }, orderBy: [{ siteName: 'asc' }, { employeeNumber: 'asc' }] });
  const open = OPEN.includes(run.status as RunStatus);
  return {
    ...runRow(run), problems: run.problems as unknown as RunProblem[],
    items: items.map(itemRow),
    mayCalculate: open && mayAt(c, sites, 'edit'), mayDelete: open && mayAt(c, sites, 'delete'),
    ...await whoMay(tx, ctx, c, run, sites, items.some((x) => !!x.paidOn), fresh),
  };
}

export async function getItem(tx: Tx, ctx: AuthCtx, runId: string, itemId: string): Promise<PayrollItemDetail> {
  const c = await context(tx, ctx);
  assertCan(c.access, 'payroll', 'view');
  const { run } = await findRun(tx, c, runId, 'view');
  const x = await tx.payrollItem.findFirst({ where: { id: itemId, runId }, include: { lines: { orderBy: { sort: 'asc' } }, days: { orderBy: { date: 'asc' } } } });
  if (!x) throw notFound('Person in this payroll');
  const names = new Map((await tx.site.findMany({ where: { id: { in: [...new Set(x.days.map((d) => d.siteId))] } }, select: { id: true, name: true } })).map((s) => [s.id, s.name]));
  const earning = (codes: string[]) => x.lines.filter((l) => codes.includes(l.code) && l.kind === 'earning').reduce((s, l) => s + Number(l.amount), 0);
  return {
    id: x.id, employee: { id: x.employeeId, number: x.employeeNumber, name: x.employeeName }, designation: x.designation, site: x.siteName,
    daysPaid: Number(x.daysPaid), overtimeHours: Number(x.overtimeHours),
    basic: earning(BASIC_CODES), overtime: earning(['overtime']), allowances: earning(['allowance', 'adjustment']),
    gross: Number(x.gross), deductions: Number(x.deductions), advances: Number(x.advances), rounding: Number(x.rounding), net: Number(x.net), short: Number(x.short),
    problems: (x.problems as unknown as RunProblem[]).length, itemProblems: x.problems as unknown as RunProblem[], paidOn: x.paidOn && iso(x.paidOn), paidBy: x.paidBy, slipNumber: x.slipNumber,
    run: { id: run.id, number: run.number, from: iso(run.periodFrom), to: iso(run.periodTo) },
    lines: x.lines.map((l) => ({ kind: l.kind as 'earning', code: l.code, label: l.label, quantity: num(l.quantity), rate: num(l.rate), amount: Number(l.amount) })),
    days: x.days.map((d): PayrollDayRow => ({
      date: iso(d.date), site: names.get(d.siteId) ?? '', dayKind: d.dayKind as PayrollDayRow['dayKind'], holiday: d.holiday, state: d.state as PayrollDayRow['state'],
      code: d.statusCode, hours: Number(d.hours), overtime: Number(d.overtime), wage: num(d.wage), part: Number(d.part), pay: Number(d.pay), overtimePay: Number(d.overtimePay), note: d.note,
    })),
  };
}

// ---- The calculation ----

interface Copied { key: string; ruleId: string | null; category: EmployeeCategory; value: RuleValue; from: string | null; to: string | null; scope: string }

/** Reads rules for the run and remembers every value it used, for the snapshot. */
function reader(rules: DatedRule[]) {
  const used = new Map<string, Copied>();
  // The rules of each key apart: payroll reads some twenty rules for every person and day.
  const byKey = new Map<string, DatedRule[]>();
  for (const r of rules) (byKey.get(r.key) ?? byKey.set(r.key, []).get(r.key)!).push(r);
  const read = (key: string, who: RuleWho, date: string) => {
    const a = ruleFor(byKey.get(key) ?? [], key, who, date);
    const id = `${key}|${a.rule?.id ?? `start:${who.category}`}`;
    if (!used.has(id)) used.set(id, { key, ruleId: a.rule?.id ?? null, category: who.category, value: a.value, from: a.rule?.from ?? null, to: a.rule?.to ?? null,
      scope: a.rule ? (a.rule.employeeId ? 'employee' : a.rule.siteId ? 'site' : a.rule.projectId ? 'project' : 'company') : 'starting value' });
    return a.value;
  };
  return { read, used };
}

type Read = (k: string, w: RuleWho, d: string) => RuleValue;
function commonRules(read: Read, who: RuleWho, date: string): Omit<DayRules, 'holidayWork'> {
  const half = read('attendance.halfDay', who, date), medical = read('medical.pay', who, date);
  return {
    standardHours: Number(read('hours.standard', who, date).hours),
    halfPart: half.allowed ? Number(half.part) / 100 : 0,
    overtimePaid: read('overtime.paid', who, date).yes === true,
    overtimeRate: read('overtime.rate', who, date),
    multiplier: read('overtime.multiplier', who, date),
    overtimeApproval: read('overtime.approval', who, date).yes === true,
    overtimeRounding: read('overtime.rounding', who, date),
    drafts: String(read('payroll.drafts', who, date).how),
    medicalPart: medical.how === 'part' ? Number(medical.part) / 100 : 1,
  };
}
const dayRules = (read: Read, who: RuleWho, date: string): DayRules => ({ ...commonRules(read, who, date), holidayWork: read('labor.holidayWork', who, date) });
function staffRules(read: Read, who: RuleWho, date: string): StaffDayRules {
  const holidays = read('staff.holidays', who, date);
  return {
    ...commonRules(read, who, date), weeklyPaid: holidays.weekly !== false, publicPaid: holidays.public !== false,
    noSheet: String(read('staff.noSheet', who, date).how), betweenAbsences: read('staff.betweenAbsences', who, date).how === 'yes',
  };
}

/** One person as the run pays them: who, where on their last day, and exactly what laborPay or staffPay is given. */
export interface Gathered { employee: { id: string; number: string; name: string; designation: string }; siteId: string; siteName: string; input: LaborPayIn | StaffPayIn }
/** The sums of one person: labor by the day, staff by the month. */
export const sumsOf = (category: string, input: LaborPayIn | StaffPayIn): LaborPayOut => (category === 'staff' ? staffPay(input as StaffPayIn) : laborPay(input as LaborPayIn));

/**
 * Today's facts for a run, read without writing anything: the people it pays, and for each the days with their rules, wage and
 * entry, the allowances, the one-off amounts and the advances. The same read makes the payroll and tells whether it is out of date.
 */
export async function gather(tx: Tx, runId: string) {
  const run = await tx.payrollRun.findUniqueOrThrow({ where: { id: runId } });
  const category = run.category as EmployeeCategory, from = iso(run.periodFrom), to = iso(run.periodTo);
  const places = new Set(await placeSites(tx, run.scope as RunScope, run.siteId, run.projectId));
  const facts = await factsFor(tx);
  const { rules, holidays, siteOf, read, used } = facts;

  // Everybody of the category who worked here at some time in the period, and whose site on their last day in it is one of the run's.
  const people = await peopleIn(tx, category, from, to);
  const mine = people.filter((e) => { const s = homeOf(e, siteOf, to); return s && places.has(s.siteId); });

  // Somebody already in another payroll for these days is left out here.
  const elsewhere = await tx.payrollItem.findMany({
    where: { employeeId: { in: mine.map((e) => e.id) }, active: true, runId: { not: runId }, periodFrom: { lte: run.periodTo }, periodTo: { gte: run.periodFrom } },
    include: { run: { select: { number: true } } },
  });
  const taken = new Map(elsewhere.map((x) => [x.employeeId, x.run.number]));
  const problems: RunProblem[] = [];
  for (const e of mine) if (taken.has(e.id)) problems.push({ kind: 'elsewhere', employeeId: e.id, name: e.name, text: `Already in payroll ${taken.get(e.id)} for these days: left out here.` });
  const paid = mine.filter((e) => !taken.has(e.id));
  const out = await inputsFor(tx, category, from, to, paid, facts);
  const hash = createHash('sha256').update(JSON.stringify({ people: out.map((g) => [g.employee, g.siteId, g.input]), left: problems })).digest('hex');
  return { run, people: out, problems, used, holidays: holidays.filter((h) => h.to >= from && h.from <= to), hash };
}

/** Everything the sums read that is the same for everybody: rules, holidays, sites, and a rule reader that remembers what it used. */
export async function factsFor(tx: Tx) {
  const [rules, holidays, allSites] = [await loadRules(tx), await loadHolidays(tx) as Holiday[], await tx.site.findMany({ select: { id: true, name: true, projectId: true } })];
  return { rules, holidays, siteOf: new Map(allSites.map((s) => [s.id, s])) as SiteOf, ...reader(rules) };
}
export type Facts = Awaited<ReturnType<typeof factsFor>>;
type SiteOf = Map<string, { id: string; name: string; projectId: string | null }>;
type Person = Prisma.EmployeeGetPayload<{ include: { assignments: true; designation: true; pay: true } }>;

/** Everybody of the category employed and assigned somewhere at some time from `from` to `to`. */
export function peopleIn(tx: Tx, category: EmployeeCategory, from: string, to: string, ids?: string[]): Promise<Person[]> {
  return tx.employee.findMany({
    where: { category, ...(ids ? { id: { in: ids } } : {}), joiningDate: { lte: toDate(to) }, OR: [{ leavingDate: null }, { leavingDate: { gte: toDate(from) } }],
      assignments: { some: { fromDate: { lte: toDate(to) }, OR: [{ toDate: null }, { toDate: { gte: toDate(from) } }] } } },
    include: { assignments: true, designation: true, pay: { orderBy: { fromDate: 'asc' } } }, orderBy: [{ number: 'asc' }, { id: 'asc' }],
  });
}
const staysOf = (e: Person, siteOf: SiteOf): Stay[] => e.assignments.map((a) => ({ siteId: a.siteId, projectId: siteOf.get(a.siteId)?.projectId ?? null, from: iso(a.fromDate), to: a.toDate && iso(a.toDate) }))
  .sort((a, b) => (a.from < b.from ? -1 : 1));
const stayOn = (list: Stay[], d: string) => list.find((s) => s.from <= d && (!s.to || s.to >= d));
const lastDayOf = (e: Person, to: string) => (e.leavingDate && iso(e.leavingDate) < to ? iso(e.leavingDate) : to);
/** The site a person is paid from: where they are on their last day up to `to`. */
const homeOf = (e: Person, siteOf: SiteOf, to: string) => {
  const list = staysOf(e, siteOf), last = lastDayOf(e, to);
  return stayOn(list, last) ?? list.filter((s) => s.from <= last).at(-1);
};

/**
 * What laborPay or staffPay is given for each of these people from `from` to `to`: every day with its site, rules, wage and entry,
 * the allowances, the one-off amounts and the advances. Payroll runs and the daily cost estimate both use it.
 */
export async function inputsFor(tx: Tx, category: EmployeeCategory, from: string, to: string, paid: Person[], facts: Facts): Promise<Gathered[]> {
  const { rules, holidays, siteOf, read } = facts;
  // dayKind is asked for every person and day: give it only the rules it reads.
  const weekRules = rules.filter((r) => DAY_KIND_KEYS.includes(r.key));
  const ids = paid.map((e) => e.id);
  const stays = (e: Person) => staysOf(e, siteOf), lastDay = (e: Person) => lastDayOf(e, to), payOf = (e: Person) => homeOf(e, siteOf, to);

  // Entries a little before and after, for "present the working day before and after".
  const entryOf = await entriesOf(tx, ids, addDays(from, -14), addDays(to, 14));
  const components = await tx.payComponent.findMany({ where: { employeeId: { in: ids }, fromDate: { lte: toDate(to) }, OR: [{ toDate: null }, { toDate: { gte: toDate(from) } }] }, include: { item: true }, orderBy: [{ fromDate: 'asc' }, { id: 'asc' }] });
  const adjustments = await waitingAdjustments(tx, ids, from, to);
  const advances = await tx.advance.findMany({ where: { employeeId: { in: ids }, status: 'active', givenOn: { lte: toDate(to) }, startsOn: { lte: toDate(to) } }, include: { recoveries: true }, orderBy: [{ givenOn: 'asc' }, { number: 'asc' }] });

  const dates = Array.from({ length: daysFrom(from, to) + 1 }, (_, n) => addDays(from, n));
  const above = await leaveAbove(tx, paid.map((e) => ({ ...e, assignments: [...e.assignments].sort((a, b) => a.fromDate.getTime() - b.fromDate.getTime()).map((a) => ({ ...a, site: siteOf.get(a.siteId)! })) })), from, to, rules);
  const staff = category === 'staff';
  const out: Gathered[] = paid.map((e) => {
    const list = stays(e), joined = iso(e.joiningDate), left = e.leavingDate && iso(e.leavingDate), home = payOf(e)!;
    const person = { category, employeeId: e.id, stays: list };
    const whoOn = (d: string): RuleWho & { siteId: string } => { const s = stayOn(list, d) ?? home; return { category, employeeId: e.id, siteId: s.siteId, projectId: s.projectId }; };
    const pays = e.pay.map((x) => ({ from: iso(x.fromDate), amount: Number(x.amount) })); // oldest first (peopleIn)
    const wageOn = (d: string) => { let w: number | null = null; for (const p of pays) if (p.from <= d) w = p.amount; return w; };
    const atWorkOn = (d: string) => { const x = entryOf.get(`${e.id} ${d}`); return x ? atWork(x.meaning as StatusMeaning) : null; };
    const isWorkDay = (d: string) => dayKind(weekRules, holidays, whoOn(d), d).kind === 'work';
    const entryOn = (date: string) => {
      const x = entryFor(entryOf.get(`${e.id} ${date}`));
      return x && x.meaning === 'paid_leave' && above.has(`${e.id} ${date}`) ? { ...x, leaveOver: true } : x;
    };
    const days: (PayDayIn | StaffDayIn)[] = dates.map((date) => {
      const stay = stayOn(list, date), who = whoOn(date);
      const employed = !!stay && date >= joined && (!left || date <= left);
      const kind = dayKind(weekRules, holidays, who, date);
      for (const k of ['week.holidays', 'week.both', ...(staff ? [] : ['labor.weeklyHoliday', 'labor.publicHoliday'])]) read(k, who, date);
      const at = { date, siteId: who.siteId, projectId: who.projectId ?? null, employed, kind, entry: entryOn(date) };
      if (staff) return { ...at, salary: wageOn(date), rules: staffRules(read, who, date) };
      return {
        ...at, wage: wageOn(date),
        aroundOk: kind.kind !== 'work' && kind.paid === 'around' ? presentAround(date, isWorkDay, atWorkOn, addDays) : undefined,
        rules: dayRules(read, who, date),
      };
    });
    const reading = (key: string) => { const r = readingDay(rules, ruleDef(key)!, person, lastDay(e)) ?? { on: lastDay(e), who: whoOn(lastDay(e)) }; return read(key, r.who, r.on); };
    // A salary month's divisor and part-month rule are read like the other period rules: for the person's last day in it.
    const monthly = staff ? { divisor: reading('staff.divisor'), partMonth: String(reading('staff.partMonth').how) } : {};
    return {
      employee: { id: e.id, number: e.number, name: e.name, designation: e.designation.name }, siteId: home.siteId, siteName: siteOf.get(home.siteId)?.name ?? '',
      input: {
        days, ...monthly,
        components: components.filter((x) => x.employeeId === e.id).map((x) => ({ id: x.id, name: x.item.name, kind: itemKind(x.item), basis: x.basis as 'day', amount: Number(x.amount), from: iso(x.fromDate), to: x.toDate && iso(x.toDate) })),
        adjustments: adjustments.filter((x) => x.employeeId === e.id).map((x) => ({ id: x.id, label: x.item ? `${x.item.name}: ${x.reason}` : x.reason, kind: x.kind as 'earning', amount: Number(x.amount) })),
        advances: advances.filter((a) => a.employeeId === e.id).map((a) => ({
          id: a.id, number: a.number,
          due: advanceDue({ amount: Number(a.amount), how: a.how as 'amount', perPayroll: num(a.perPayroll), parts: a.parts }, a.recoveries.reduce((s, r) => s + Number(r.amount), 0)),
        })).filter((a) => a.due > 0),
        advancePercent: Number(reading('payroll.advances').percent),
        rounding: reading('payroll.rounding'),
      } as LaborPayIn | StaffPayIn,
    };
  });
  return out;
}


/**
 * One-off amounts a run of this period takes: not used yet, dated in the period, or dated earlier when no payroll still open
 * holds that day for the person (its own payroll was finalized, or never made). Corrections of finalized payrolls are such.
 */
async function waitingAdjustments(tx: Tx, ids: string[], from: string, to: string) {
  const all = await tx.payrollAdjustment.findMany({ where: { employeeId: { in: ids }, payrollItemId: null, forDate: { lte: toDate(to) } }, include: { item: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  const early = all.filter((a) => iso(a.forDate) < from);
  if (!early.length) return all;
  const open = await tx.payrollItem.findMany({
    where: { employeeId: { in: [...new Set(early.map((a) => a.employeeId))] }, active: true, run: { status: { in: [...OPEN, 'approved'] } }, periodTo: { lt: toDate(from) } },
    select: { employeeId: true, periodFrom: true, periodTo: true },
  });
  const held = (a: (typeof all)[number]) => open.some((x) => x.employeeId === a.employeeId && x.periodFrom <= a.forDate && x.periodTo >= a.forDate);
  return all.filter((a) => iso(a.forDate) >= from || !held(a));
}

/** Works the run out again from today's facts and replaces its items. Returns the new totals. */
async function calculate(tx: Tx, ctx: AuthCtx, runId: string) {
  // Corrections of days in earlier, finalized payrolls of these people become one-off amounts first, so this run takes them.
  const g0 = await gather(tx, runId);
  if (await followUpCorrections(tx, ctx, g0.people.map((p) => p.employee.id))) Object.assign(g0, await gather(tx, runId));
  const { run, people, used, holidays, hash } = g0;
  const problems = [...g0.problems];

  await tx.payrollItem.deleteMany({ where: { runId } });
  // Written with insertRows (src/db/bulk.ts): keys are the columns, dates "YYYY-MM-DD".
  const items: Record<string, unknown>[] = [], lines: Record<string, unknown>[] = [], days: Record<string, unknown>[] = [];
  const tenant = ctx.tenantId!, periodFrom = iso(run.periodFrom), periodTo = iso(run.periodTo);
  const totals = { people: 0, gross: 0, deductions: 0, advances: 0, net: 0 };
  for (const p of people) {
    const out: LaborPayOut = sumsOf(run.category, p.input);
    const itemId = randomUUID();
    const mineProblems: RunProblem[] = out.problems.map((x) => ({ ...x, employeeId: p.employee.id, name: p.employee.name }));
    problems.push(...mineProblems);
    items.push({
      id: itemId, tenant_id: tenant, run_id: runId, employee_id: p.employee.id, site_id: p.siteId, period_from: periodFrom, period_to: periodTo,
      employee_number: p.employee.number, employee_name: p.employee.name, designation: p.employee.designation, site_name: p.siteName,
      days_paid: out.daysPaid, overtime_hours: out.overtimeHours, gross: out.gross, deductions: out.deductions, advances: out.advances,
      rounding: out.rounding, net: out.net, short: out.short, problems: mineProblems, input: p.input,
    });
    out.lines.forEach((l, sort) => lines.push({ tenant_id: tenant, item_id: itemId, sort, kind: l.kind, code: l.code, label: l.label, quantity: l.quantity, rate: l.rate, amount: l.amount, ref_id: l.refId ?? null }));
    for (const d of out.days) {
      days.push({
        tenant_id: tenant, item_id: itemId, date: d.date, site_id: d.siteId, project_id: d.projectId ?? null, day_kind: d.dayKind, holiday: d.holiday ?? null, state: d.state,
        status_code: d.code ?? null, meaning: d.meaning ?? null, hours: d.hours, overtime: d.overtime, wage: d.wage, part: d.part, pay: d.pay, overtime_pay: d.overtimePay, note: d.note ?? null,
      });
    }
    totals.people += 1; totals.gross += out.gross; totals.deductions += out.deductions; totals.advances += out.advances; totals.net += out.net;
  }

  try {
    await insertRows(tx, 'payroll_items', items, 500);
  } catch (err) {
    if (String((err as Error)?.message ?? err).includes('payroll_items_once')) throw inUse('Somebody in this payroll was put in another payroll for the same days just now. Calculate it again.');
    throw err;
  }
  // A big payroll changes the size of these tables a lot: measure them again, or the planner, still thinking them small, reads
  // whole tables for each person when the days are written and when the payroll is calculated again (database/policies/005).
  const big = items.length >= BIG_RUN;
  if (big) await measure(tx, ['payroll_items']);
  await insertRows(tx, 'payroll_lines', lines);
  await insertRows(tx, 'payroll_item_days', days);
  if (big) await measure(tx, ['payroll_lines', 'payroll_item_days']);

  const statuses = await tx.attendanceStatus.findMany({ select: { code: true, name: true, meaning: true } });
  const copy = { rules: [...used.values()] as unknown as Prisma.InputJsonValue, holidays: holidays as unknown as Prisma.InputJsonValue, statuses };
  await tx.payrollSnapshot.upsert({ where: { tenantId_runId: { tenantId: ctx.tenantId!, runId } }, create: { tenantId: ctx.tenantId!, runId, ...copy }, update: { ...copy, createdAt: new Date() } });

  const round = (n: number) => Math.round(n * 100) / 100;
  const after = { people: totals.people, gross: round(totals.gross), deductions: round(totals.deductions), advances: round(totals.advances), net: round(totals.net) };
  await tx.payrollRun.update({ where: { id: runId }, data: {
    ...after, gross: d4(after.gross), deductions: d4(after.deductions), advances: d4(after.advances), net: d4(after.net), inputHash: hash,
    problems: problems as unknown as Prisma.InputJsonValue, calculatedAt: new Date(), calculatedBy: ctx.name, calculatedById: ctx.userId!,
  } });
  return after;
}

/** Do today's facts give other figures than the run holds? Only meaningful before it is finalized. */
export async function outOfDate(tx: Tx, runId: string, hash: string) {
  return (await gather(tx, runId)).hash !== hash;
}
