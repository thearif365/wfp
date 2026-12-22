import {
  addDays, can, COST_MAX_DAYS, daysFrom, fromCents, laborPay, staffPay, toCents,
  type CostRow, type DailyCost, type EmployeeCategory, type LaborPayIn, type PayDayOut, type StaffPayIn,
} from '@wfp/shared';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { assertCan } from '../../services/access';
import { badRequest, notFound } from '../../utils/errors';
import { context } from '../employees/employees.service';
import { factsFor, inputsFor, peopleIn, periodOf, type Facts } from '../payroll/runs.service';

/**
 * The daily workforce cost (Phase 9): an ESTIMATE from attendance, never added to payroll. Each day costs what the payroll sums
 * (laborPay, staffPay) give it, with that day's wage, salary and rules, counted at the site worked that day:
 *  - cost.days: what payroll would pay (present, paid leave, paid holidays, paid medical leave), or only days at work;
 *  - cost.overtime: approved overtime only, or waiting overtime too (refused never).
 * Staff are worked out a whole salary month at a time, because the salary of one day depends on the month (staff.divisor).
 * Allowances, one-off amounts and advances are left out: they belong to the payroll, not to a day.
 * Seeing it needs Reports "View" at the site; only sites the reader may see are counted.
 */
export interface CostQuery { from: string; to: string; siteId?: string; projectId?: string }

export async function dailyCost(tx: Tx, ctx: AuthCtx, q: CostQuery): Promise<DailyCost> {
  const c = await context(tx, ctx);
  assertCan(c.access, 'reports', 'view');
  if (q.from > q.to) throw badRequest('The first day must not be after the last day.');
  if (daysFrom(q.from, q.to) + 1 > COST_MAX_DAYS) throw badRequest(`Pick at most ${COST_MAX_DAYS} days at a time.`);
  const sites = await tx.site.findMany({ include: { project: true } });
  const visible = sites.filter((s) => can(c.access, 'reports', 'view', s.id));
  if (q.siteId && !visible.some((s) => s.id === q.siteId)) throw notFound('That site was not found.');
  if (q.projectId && !visible.some((s) => s.projectId === q.projectId)) throw notFound('That project was not found.');
  const counted = new Map(visible.filter((s) => (!q.siteId || s.id === q.siteId) && (!q.projectId || s.projectId === q.projectId)).map((s) => [s.id, s]));
  const rows = new Map<string, Sum>();
  if (!counted.size) return { from: q.from, to: q.to, rows: [] };

  const facts = await factsFor(tx);
  const add = (category: EmployeeCategory, days: PayDayOut[], employeeId: string) => {
    for (const d of days) {
      if (d.date < q.from || d.date > q.to || !counted.has(d.siteId) || d.state === 'none') continue;
      if (d.state === 'missing' && !d.pay) continue; // nothing entered, and nothing counted for it
      const who = { category, employeeId, siteId: d.siteId, projectId: d.projectId };
      const onlyWork = facts.read('cost.days', who, d.date).how === 'present';
      const working = d.meaning === 'present' || d.meaning === 'half';
      const k = `${d.date} ${d.siteId} ${category}`;
      const s = rows.get(k) ?? rows.set(k, zero(d.date, d.siteId, category)).get(k)!;
      if (d.meaning === 'present') s.present += 1;
      else if (d.meaning === 'half') s.half += 1;
      else if (d.meaning === 'absent') s.absent += 1;
      else if (d.meaning === 'paid_leave' || d.meaning === 'unpaid_leave' || d.meaning === 'medical') s.leave += 1;
      if (!onlyWork || working) s.basic += toCents(d.pay);
      s.overtimeHours += d.overtimePay > 0 ? d.overtime : 0;
      s.overtime += toCents(d.overtimePay);
    }
  };

  // Labor: the days asked for.
  const labor = await within(tx, 'labor', q.from, q.to, counted);
  for (const g of await inputsFor(tx, 'labor', q.from, q.to, labor, facts)) {
    const input = waiting(g.input as LaborPayIn, 'labor', g.employee.id, facts);
    add('labor', laborPay({ ...input, components: [], adjustments: [], advances: [] }).days, g.employee.id);
  }
  // Staff: each salary month that touches the days, whole.
  for (let day = q.from; day <= q.to;) {
    const month = await periodOf(tx, ctx, 'staff', day);
    const staff = await within(tx, 'staff', month.from, month.to, counted);
    for (const g of await inputsFor(tx, 'staff', month.from, month.to, staff, facts)) {
      const input = waiting(g.input as StaffPayIn, 'staff', g.employee.id, facts);
      add('staff', staffPay({ ...input, components: [], adjustments: [], advances: [] }).days, g.employee.id);
    }
    day = addDays(month.to, 1);
  }

  const out = [...rows.values()].map((s): CostRow => {
    const site = counted.get(s.siteId)!;
    return {
      date: s.date, site: { id: site.id, code: site.code, name: site.name }, project: site.project && { id: site.project.id, code: site.project.code, name: site.project.name },
      category: s.category, present: s.present, half: s.half, absent: s.absent, leave: s.leave, overtimeHours: Math.round(s.overtimeHours * 100) / 100,
      basic: fromCents(s.basic), overtime: fromCents(s.overtime), cost: fromCents(s.basic + s.overtime),
    };
  }).sort((a, b) => a.date.localeCompare(b.date) || (a.project?.code ?? '').localeCompare(b.project?.code ?? '') || a.site.code.localeCompare(b.site.code) || a.category.localeCompare(b.category));
  return { from: q.from, to: q.to, rows: out };
}

interface Sum { date: string; siteId: string; category: EmployeeCategory; present: number; half: number; absent: number; leave: number; overtimeHours: number; basic: number; overtime: number }
const zero = (date: string, siteId: string, category: EmployeeCategory): Sum => ({ date, siteId, category, present: 0, half: 0, absent: 0, leave: 0, overtimeHours: 0, basic: 0, overtime: 0 });

/** The people of a category who were at one of the counted sites at some time in these days. */
async function within(tx: Tx, category: EmployeeCategory, from: string, to: string, counted: Map<string, unknown>) {
  return (await peopleIn(tx, category, from, to)).filter((e) => e.assignments.some((a) => counted.has(a.siteId)
    && a.fromDate.toISOString().slice(0, 10) <= to && (!a.toDate || a.toDate.toISOString().slice(0, 10) >= from)));
}

/** Under cost.overtime = waiting, overtime that still waits for approval counts as approved. */
function waiting<T extends LaborPayIn | StaffPayIn>(input: T, category: EmployeeCategory, employeeId: string, facts: Facts): T {
  return { ...input, days: input.days.map((d) => {
    if (!d.entry || d.entry.overtimeStatus !== 'pending') return d;
    const who = { category, employeeId, siteId: d.siteId, projectId: d.projectId };
    return facts.read('cost.overtime', who, d.date).how === 'waiting' ? { ...d, entry: { ...d.entry, overtimeStatus: 'approved' as const } } : d;
  }) } as T;
}
