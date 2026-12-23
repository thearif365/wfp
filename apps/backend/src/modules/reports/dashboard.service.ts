import {
  addDays, can, fromCents, monthStart, toCents,
  type DashboardPayroll, type DashboardSheet, type DashboardSite, type EmployeeCategory, type HrDashboard, type PendingRow, type RunScope,
} from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { assertCan } from '../../services/access';
import { badRequest } from '../../utils/errors';
import { findPending } from '../attendance/history.service';
import { context, toDate } from '../employees/employees.service';
import { periodOf, placeSites } from '../payroll/runs.service';
import { dailyCost } from './cost.service';

const CATEGORIES: EmployeeCategory[] = ['labor', 'staff'];

/**
 * The HR dashboard (Phase 9): one day at the switched-on sites the reader may see in Reports. People and attendance from the register,
 * today's cost from the daily cost ESTIMATE, payroll only from payroll runs (at sites where the reader may see Payroll), and what waits.
 */
export async function hrDashboard(tx: Tx, ctx: AuthCtx, q: { date?: string }): Promise<HrDashboard> {
  const c = await context(tx, ctx);
  assertCan(c.access, 'reports', 'view');
  const date = q.date ?? c.today;
  if (date > c.today) throw badRequest('Pick today or a day before.');
  const day = toDate(date);
  const sites = (await tx.site.findMany({
    where: { isActive: true }, include: { project: true, people: { where: { role: 'timekeeper', OR: [{ toDate: null }, { toDate: { gte: day } }] } } }, orderBy: { code: 'asc' },
  })).filter((s) => can(c.access, 'reports', 'view', s.id));
  const ids = sites.map((s) => s.id), at = { in: ids };

  // People on the register that day, and their marks.
  const stays = await tx.assignment.findMany({
    where: { siteId: at, fromDate: { lte: day }, OR: [{ toDate: null }, { toDate: { gte: day } }],
      employee: { joiningDate: { lte: day }, OR: [{ leavingDate: null }, { leavingDate: { gte: day } }] } },
    select: { siteId: true, employee: { select: { category: true } } },
  });
  const entries = await tx.attendanceEntry.findMany({ where: { date: day, day: { siteId: at } }, select: { day: { select: { siteId: true, category: true } }, status: { select: { meaning: true } } } });

  // Sheets: today's state, and overdue days of the last week.
  const pending = await findPending(tx, { siteIds: ids, from: addDays(date, -6), to: date, today: c.today, timezone: String(c.settings.timezone), phone: () => false });
  const sheetOf = (siteId: string, category: EmployeeCategory, people: number): DashboardSheet => {
    const p = pending.find((r) => r.site.id === siteId && r.category === category && r.date === date);
    if (p) return { state: p.state, overdue: p.due === 'overdue' };
    return { state: people ? 'done' : 'none', overdue: false };
  };
  const overdue = (siteId: string) => pending.filter((r: PendingRow) => r.site.id === siteId && r.due === 'overdue').length;

  // What waits for a decision.
  const group = (rows: { siteId: string }[]) => rows.reduce((m, r) => m.set(r.siteId, (m.get(r.siteId) ?? 0) + 1), new Map<string, number>());
  const corrections = group(await tx.attendanceCorrection.findMany({ where: { siteId: at, status: 'pending' }, select: { siteId: true } }));
  const medical = group(await tx.medicalLeave.findMany({ where: { siteId: at, status: 'pending' }, select: { siteId: true } }));
  const overtime = group((await tx.attendanceEntry.findMany({ where: { overtimeStatus: 'pending', day: { siteId: at } }, select: { day: { select: { siteId: true } } } })).map((e) => ({ siteId: e.day.siteId })));

  // The estimate: the month up to the day, and the day out of it (a day costs the same whichever days are asked with it).
  const month = await dailyCost(tx, ctx, { from: monthStart(date), to: date });
  const today = { ...month, from: date, rows: month.rows.filter((r) => r.date === date) };
  const costAt = (siteId: string) => fromCents(today.rows.filter((r) => r.site.id === siteId).reduce((s, r) => s + toCents(r.cost), 0));
  const cents = (rows: { cost: number; basic: number; overtime: number; category: string }[], k: 'cost' | 'basic' | 'overtime', cat?: string) => fromCents(rows.filter((r) => !cat || r.category === cat).reduce((s, r) => s + toCents(r[k]), 0));

  const list = sites.map((s): DashboardSite => {
    const team = stays.filter((a) => a.siteId === s.id), marks = entries.filter((e) => e.day.siteId === s.id);
    const count = (cat: EmployeeCategory) => team.filter((a) => a.employee.category === cat).length;
    const present = (cat: EmployeeCategory) => marks.filter((e) => e.day.category === cat && (e.status.meaning === 'present' || e.status.meaning === 'half')).length;
    return {
      id: s.id, code: s.code, name: s.name, kind: s.kind as DashboardSite['kind'], project: s.project && { id: s.project.id, name: s.project.name },
      timekeepers: s.people.map((p) => p.name), manpower: { labor: count('labor'), staff: count('staff') },
      present: { labor: present('labor'), staff: present('staff') },
      absent: marks.filter((e) => e.status.meaning === 'absent').length,
      leave: marks.filter((e) => ['paid_leave', 'unpaid_leave', 'medical'].includes(e.status.meaning)).length,
      sheets: { labor: sheetOf(s.id, 'labor', count('labor')), staff: sheetOf(s.id, 'staff', count('staff')) },
      cost: costAt(s.id),
      issues: { corrections: corrections.get(s.id) ?? 0, overtime: overtime.get(s.id) ?? 0, medical: medical.get(s.id) ?? 0, overdue: overdue(s.id) },
    };
  });
  const sum = (f: (s: DashboardSite) => number) => list.reduce((t, s) => t + f(s), 0);
  const sheets = list.flatMap((s) => CATEGORIES.map((k) => s.sheets[k]));

  return {
    date,
    counts: {
      projects: new Set(sites.map((s) => s.projectId).filter(Boolean)).size, sites: sites.length,
      labor: sum((s) => s.manpower.labor), staff: sum((s) => s.manpower.staff),
      present: sum((s) => s.present.labor + s.present.staff), absent: sum((s) => s.absent), leave: sum((s) => s.leave),
      sheetsDue: sheets.filter((x) => x.state !== 'done' && x.state !== 'none' && x.state !== 'waiting').length,
      sheetsOverdue: sheets.filter((x) => x.overdue).length,
      corrections: sum((s) => s.issues.corrections), overtime: sum((s) => s.issues.overtime), medical: sum((s) => s.issues.medical),
      payrollWaiting: await payrollWaiting(tx, c),
    },
    cost: {
      labor: cents(today.rows, 'basic', 'labor'), staff: cents(today.rows, 'basic', 'staff'), overtime: cents(today.rows, 'overtime'), total: cents(today.rows, 'cost'),
      monthOvertime: cents(month.rows, 'overtime'), monthTotal: cents(month.rows, 'cost'),
    },
    payroll: await payrollFigures(tx, ctx, c, date),
    sites: list,
  };
}

type Ctx = Awaited<ReturnType<typeof context>>;
const paySites = (c: Ctx, ids: string[]) => ids.length > 0 && ids.every((id) => can(c.access, 'payroll', 'view', id));

/** Payrolls sent for approval that the reader may see. */
async function payrollWaiting(tx: Tx, c: Ctx) {
  const runs = await tx.payrollRun.findMany({ where: { status: 'pending' }, select: { scope: true, siteId: true, projectId: true } });
  let n = 0;
  for (const r of runs) if (paySites(c, await placeSites(tx, r.scope as RunScope, r.siteId, r.projectId))) n += 1;
  return n;
}

/**
 * Payroll, only from payroll runs: the last pay period of labor and the last salary month of staff, what finalized payroll still has to
 * pay, and what was marked paid this month. People are counted at the site that pays them, where the reader may see Payroll.
 */
async function payrollFigures(tx: Tx, ctx: AuthCtx, c: Ctx, date: string): Promise<HrDashboard['payroll']> {
  const mine = (await tx.site.findMany({ select: { id: true } })).map((s) => s.id).filter((id) => can(c.access, 'payroll', 'view', id));
  if (!mine.length) return null;
  const items = { active: true, siteId: { in: mine } };
  const last = async (category: EmployeeCategory): Promise<DashboardPayroll | null> => {
    const p = (await periodOf(tx, ctx, category, date)).previous;
    const rows = await tx.payrollItem.findMany({ where: { ...items, run: { category, periodFrom: toDate(p.from), status: { not: 'reversed' } } }, select: { net: true, runId: true, run: { select: { status: true } } } });
    if (!rows.length) return { from: p.from, to: p.to, runs: 0, done: 0, people: 0, net: 0 };
    const runs = new Map(rows.map((r) => [r.runId, r.run.status]));
    return {
      from: p.from, to: p.to, runs: runs.size, done: [...runs.values()].filter((s) => s === 'finalized' || s === 'paid').length,
      people: rows.length, net: fromCents(rows.reduce((s, r) => s + toCents(Number(r.net)), 0)),
    };
  };
  const payable = await tx.payrollItem.findMany({ where: { ...items, paidOn: null, run: { status: 'finalized' } }, select: { net: true } });
  const paid = await tx.payrollItem.findMany({ where: { ...items, paidOn: { gte: toDate(monthStart(date)), lte: toDate(date) }, run: { status: { not: 'reversed' } } }, select: { net: true } });
  const total = (rows: { net: unknown }[]) => fromCents(rows.reduce((s, r) => s + toCents(Number(r.net)), 0));
  return { labor: await last('labor'), staff: await last('staff'), payable: total(payable), paidThisMonth: total(paid) };
}
